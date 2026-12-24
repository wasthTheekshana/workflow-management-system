const db = require('../config/db');
const AppError = require('../utils/AppError');
const { listActiveDelegates } = require('./actingIdentityService');

// Sweden writes dates as 2030-01-31 09:00, which nobody can misread.
function formatPeriod(startsAt, endsAt, timeZone) {
  const format = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeStyle: 'short', timeZone });
  return `from ${format.format(startsAt)} to ${format.format(endsAt)} (${timeZone})`;
}

const TEMPLATES = {
  assigned: ({ documentTypeName, stageName }) => ({
    subject: `New task: ${documentTypeName} — ${stageName}`,
    body: `A new "${documentTypeName}" document has been assigned to you at the "${stageName}" stage.`,
  }),
  forwarded: ({ documentTypeName, stageName }) => ({
    subject: `Task forwarded to you: ${documentTypeName} — ${stageName}`,
    body: `"${documentTypeName}" has been forwarded to you at the "${stageName}" stage.`,
  }),
  sent_back: ({ documentTypeName, stageName }) => ({
    subject: `Task sent back: ${documentTypeName} — ${stageName}`,
    body: `"${documentTypeName}" has been sent back to you at the "${stageName}" stage.`,
  }),
  rejected: ({ documentTypeName, comment }) => ({
    subject: `Document rejected: ${documentTypeName}`,
    body: `Your "${documentTypeName}" submission was rejected.${comment ? ` Reason: ${comment}` : ''}`,
  }),
  completed: ({ documentTypeName }) => ({
    subject: `Workflow completed: ${documentTypeName}`,
    body: `Your "${documentTypeName}" submission has completed its workflow.`,
  }),
  reassigned: ({ documentTypeName, stageName }) => ({
    subject: `You've been assigned: ${documentTypeName} — ${stageName}`,
    body: `An admin has assigned you to act on "${documentTypeName}" at the "${stageName}" stage.`,
  }),
  leave_cover: ({ awayName, startsAt, endsAt, timeZone }) => ({
    subject: `You are covering for ${awayName}`,
    body: `${awayName} is on leave ${formatPeriod(startsAt, endsAt, timeZone)}. During that time their work appears in your My Tasks and you can act on it for them.`,
  }),
  late_edit_refused: ({ documentTypeName }) => ({
    subject: `Your last edits were not saved: ${documentTypeName}`,
    body: `Your latest online edits to "${documentTypeName}" arrived after the document had moved on, so they were not added to it.`,
  }),
  commented: ({ documentTypeName, authorName }) => ({
    subject: `New comment: ${documentTypeName}`,
    body: `${authorName} commented on "${documentTypeName}".`,
  }),
  cancelled: ({ documentTypeName, comment }) => ({
    subject: `Workflow cancelled: ${documentTypeName}`,
    body: `The "${documentTypeName}" workflow has been cancelled.${comment ? ` Reason: ${comment}` : ''}`,
  }),
};

// `conn` lets a workflow action queue its notifications inside its own
// transaction, so they are sent if and only if the action is saved.
async function resolveStageAssignees(tenantId, stage, conn) {
  if (stage.assignee_type === 'user') {
    const user = await conn('users').where({ tenant_id: tenantId, id: stage.assignee_user_id, is_active: true }).first();
    return user ? [{ email: user.email, userId: user.id }] : [];
  }

  if (stage.assignee_type === 'group') {
    const query = conn('user_groups')
      .join('users', 'users.id', 'user_groups.user_id')
      .where({ 'user_groups.tenant_id': tenantId, 'user_groups.group_id': stage.assignee_group_id, 'users.is_active': true });
    if (stage.assignee_group_level) {
      query.andWhere('user_groups.level', stage.assignee_group_level);
    }
    const members = await query.select('users.email', 'users.id as userId');
    return members.map((row) => ({ email: row.email, userId: row.userId }));
  }

  if (stage.assignee_type === 'role') {
    const roleHolders = await conn('user_roles')
      .join('users', 'users.id', 'user_roles.user_id')
      .where({ 'user_roles.tenant_id': tenantId, 'user_roles.role_id': stage.assignee_role_id, 'users.is_active': true })
      .select('users.email', 'users.id as userId');
    return roleHolders.map((row) => ({ email: row.email, userId: row.userId }));
  }

  return [];
}

// The people a stage is assigned to, plus whoever covers for those on leave.
async function resolveStageRecipientEmails(tenantId, stage, conn = db) {
  const assignees = await resolveStageAssignees(tenantId, stage, conn);
  const known = new Set(assignees.map((assignee) => assignee.userId));
  const delegates = await listActiveDelegates(tenantId, [...known], conn);
  return [...assignees, ...delegates.filter((delegate) => !known.has(delegate.userId))];
}

const withCoverNote = (body, { awayName }) => (awayName ? `${body} You are covering for ${awayName}.` : body);

async function enqueueNotification(tenantId, workflowInstanceId, recipientEmail, subject, body, recipientUserId = null, conn = db) {
  await conn('notifications').insert({
    tenant_id: tenantId,
    workflow_instance_id: workflowInstanceId,
    recipient_email: recipientEmail,
    recipient_user_id: recipientUserId || null,
    subject,
    body,
    status: 'pending',
    is_read: false,
  });
}

async function notifyStage(tenantId, workflowInstanceId, templateName, stage, context, conn = db) {
  const instance = await conn('workflow_instances').where({ tenant_id: tenantId, id: workflowInstanceId }).first('created_by');
  // A submitter cannot decide their own document as someone's cover.
  const recipients = (await resolveStageRecipientEmails(tenantId, stage, conn)).filter(
    (recipient) => !(recipient.awayName && recipient.userId === instance?.created_by),
  );
  const { subject, body } = TEMPLATES[templateName](context);
  // One at a time: a transaction has a single connection, which cannot run
  // overlapping queries.
  for (const r of recipients) {
    await enqueueNotification(tenantId, workflowInstanceId, r.email, subject, withCoverNote(body, r), r.userId, conn);
  }
}

async function notifyUser(tenantId, workflowInstanceId, templateName, userId, context, conn = db) {
  const user = await conn('users').where({ tenant_id: tenantId, id: userId }).first();
  if (!user) {
    return;
  }
  const { subject, body } = TEMPLATES[templateName](context);
  await enqueueNotification(tenantId, workflowInstanceId, user.email, subject, body, user.id, conn);
}

// For work given to one person by name: whoever covers for them hears too.
async function notifyAssignee(tenantId, instance, templateName, userId, context, conn = db) {
  await notifyUser(tenantId, instance.id, templateName, userId, context, conn);
  const { subject, body } = TEMPLATES[templateName](context);
  for (const delegate of await listActiveDelegates(tenantId, [userId], conn)) {
    if (delegate.userId !== instance.created_by) {
      await enqueueNotification(tenantId, instance.id, delegate.email, subject, withCoverNote(body, delegate), delegate.userId, conn);
    }
  }
}

async function notifyEmails(tenantId, workflowInstanceId, templateName, emails, context) {
  const { subject, body } = TEMPLATES[templateName](context);
  await Promise.all(
    emails.map((email) => enqueueNotification(tenantId, workflowInstanceId, email, subject, body, null))
  );
}

/**
 * List in-app notifications for the logged-in user.
 */
async function listNotificationsForUser(tenantId, userId, options = {}) {
  const user = await db('users').where({ tenant_id: tenantId, id: userId }).first();
  if (!user) {
    return [];
  }

  const query = db('notifications')
    .leftJoin('workflow_instances', 'workflow_instances.id', 'notifications.workflow_instance_id')
    .leftJoin('document_types', 'document_types.id', 'workflow_instances.document_type_id')
    .where('notifications.tenant_id', tenantId)
    .where((builder) => {
      builder
        .where('notifications.recipient_user_id', userId)
        .orWhere('notifications.recipient_email', user.email);
    })
    .select(
      'notifications.id',
      'notifications.tenant_id',
      'notifications.workflow_instance_id',
      'notifications.recipient_email',
      'notifications.subject',
      'notifications.body',
      'notifications.is_read',
      'notifications.read_at',
      'notifications.created_at',
      'workflow_instances.ticket_number',
      'document_types.name as document_type_name'
    )
    .orderBy('notifications.created_at', 'desc')
    .limit(options.limit || 50);

  if (options.unreadOnly) {
    query.where('notifications.is_read', false);
  }

  return query;
}

/**
 * Get count of unread notifications for the user.
 */
async function getUnreadCountForUser(tenantId, userId) {
  const user = await db('users').where({ tenant_id: tenantId, id: userId }).first();
  if (!user) {
    return 0;
  }

  const [row] = await db('notifications')
    .where('tenant_id', tenantId)
    .where('is_read', false)
    .where((builder) => {
      builder
        .where('recipient_user_id', userId)
        .orWhere('recipient_email', user.email);
    })
    .count('id as count');

  return Number(row?.count || 0);
}

/**
 * Mark a single notification as read.
 */
async function markNotificationAsRead(tenantId, userId, notificationId) {
  const user = await db('users').where({ tenant_id: tenantId, id: userId }).first();
  if (!user) {
    throw new AppError(404, 'User not found');
  }

  const notification = await db('notifications')
    .where({ tenant_id: tenantId, id: notificationId })
    .where((builder) => {
      builder
        .where('recipient_user_id', userId)
        .orWhere('recipient_email', user.email);
    })
    .first();

  if (!notification) {
    throw new AppError(404, 'Notification not found');
  }

  const [updated] = await db('notifications')
    .where({ tenant_id: tenantId, id: notificationId })
    .update({
      is_read: true,
      read_at: db.fn.now(),
    })
    .returning('*');

  return updated;
}

/**
 * Mark all notifications for the user as read.
 */
async function markAllNotificationsAsRead(tenantId, userId) {
  const user = await db('users').where({ tenant_id: tenantId, id: userId }).first();
  if (!user) {
    return { count: 0 };
  }

  const count = await db('notifications')
    .where('tenant_id', tenantId)
    .where('is_read', false)
    .where((builder) => {
      builder
        .where('recipient_user_id', userId)
        .orWhere('recipient_email', user.email);
    })
    .update({
      is_read: true,
      read_at: db.fn.now(),
    });

  return { count };
}

module.exports = {
  notifyStage,
  notifyUser,
  notifyAssignee,
  notifyEmails,
  resolveStageRecipientEmails,
  listNotificationsForUser,
  getUnreadCountForUser,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  TEMPLATES,
};
