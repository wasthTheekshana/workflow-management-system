const db = require('../config/db');
const AppError = require('../utils/AppError');
const { listActiveDelegates } = require('./actingIdentityService');

// Sweden writes dates as 2030-01-31 09:00, which nobody can misread.
function formatMoment(moment, timeZone) {
  return new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeStyle: 'short', timeZone }).format(moment);
}

function formatPeriod(startsAt, endsAt, timeZone) {
  return `from ${formatMoment(startsAt, timeZone)} to ${formatMoment(endsAt, timeZone)} (${timeZone})`;
}

const MAX_SUBJECT_LENGTH = 255;
const shorten = (text) => (text.length > MAX_SUBJECT_LENGTH ? `${text.slice(0, MAX_SUBJECT_LENGTH - 1)}…` : text);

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
  due_soon: ({ ticket, documentTypeName, stageName, due }) => ({
    subject: `Due soon: ${documentTypeName} — ${stageName}`,
    body: `"${documentTypeName}" (${ticket}) is waiting for you at the "${stageName}" stage and is due ${due}.`,
  }),
  overdue: ({ ticket, documentTypeName, stageName }) => ({
    subject: `Overdue: ${documentTypeName} — ${stageName}`,
    body: `"${documentTypeName}" (${ticket}) is still waiting for you at the "${stageName}" stage. Its deadline has passed.`,
  }),
  escalated: ({ ticket, documentTypeName, stageName, isAnyoneTold }) => ({
    subject: `Needs attention: ${documentTypeName} — ${stageName}`,
    body: `"${documentTypeName}" (${ticket}) is overdue at the "${stageName}" stage. ${
      isAnyoneTold ? 'The people it is waiting for have been told too.' : 'Nobody active is assigned to it.'
    } An administrator can give it to someone else under All Instances.`,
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
  return withDelegates(tenantId, assignees, conn);
}

async function withDelegates(tenantId, assignees, conn) {
  const recipients = new Map(assignees.map((assignee) => [assignee.userId, assignee]));
  for (const delegate of await listActiveDelegates(tenantId, [...recipients.keys()], conn)) {
    if (!recipients.has(delegate.userId)) recipients.set(delegate.userId, delegate);
  }
  return [...recipients.values()];
}

// The people a running document is waiting for right now: whoever holds it,
// or everyone who could take it, or, where several people decide, those who
// have not yet had their say.
async function resolveWaitingRecipients(instance, stage, conn) {
  const isParallel = stage.consensus_type === 'all' || stage.consensus_type === 'any';
  const isHeld = instance.claimed_by && !isParallel;
  const target = isHeld ? { assignee_type: 'user', assignee_user_id: instance.claimed_by } : stage;

  const approvals = isParallel
    ? await conn('instance_stage_approvals').where({
        tenant_id: instance.tenant_id,
        workflow_instance_id: instance.id,
        stage_order: instance.current_stage_order,
        decision: 'approved',
      })
    : [];
  const isDone = new Set(approvals.flatMap((approval) => [approval.user_id, approval.acted_by_id]));

  const assignees = (await resolveStageAssignees(instance.tenant_id, target, conn)).filter(({ userId }) => !isDone.has(userId));
  return (await withDelegates(instance.tenant_id, assignees, conn)).filter(
    ({ userId, awayName }) => !isDone.has(userId) && canCover(instance, userId, awayName),
  );
}

// A submitter cannot decide their own document as someone's cover.
const canCover = (instance, userId, awayName) => !(awayName && userId === instance?.created_by);

const withCoverNote = (body, { awayName }) => (awayName ? `${body} You are covering for ${awayName}.` : body);

async function enqueueNotification(tenantId, workflowInstanceId, recipientEmail, subject, body, recipientUserId = null, conn = db) {
  await conn('notifications').insert({
    tenant_id: tenantId,
    workflow_instance_id: workflowInstanceId,
    recipient_email: recipientEmail,
    recipient_user_id: recipientUserId || null,
    subject: shorten(subject),
    body,
    status: 'pending',
    is_read: false,
  });
}

async function notifyStage(tenantId, workflowInstanceId, templateName, stage, context, conn = db) {
  const instance = await conn('workflow_instances').where({ tenant_id: tenantId, id: workflowInstanceId }).first('created_by');
  const recipients = (await resolveStageRecipientEmails(tenantId, stage, conn)).filter((recipient) =>
    canCover(instance, recipient.userId, recipient.awayName),
  );
  await notifyRecipients(tenantId, workflowInstanceId, templateName, recipients, context, conn);
}

// Returns the ids of the people told.
async function notifyWaiting(instance, stage, templateName, context, conn) {
  const recipients = await resolveWaitingRecipients(instance, stage, conn);
  await notifyRecipients(instance.tenant_id, instance.id, templateName, recipients, context, conn);
  return recipients.map((recipient) => recipient.userId);
}

async function notifyRecipients(tenantId, workflowInstanceId, templateName, recipients, context, conn) {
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
  notifyWaiting,
  notifyUser,
  notifyAssignee,
  notifyEmails,
  resolveStageRecipientEmails,
  listNotificationsForUser,
  getUnreadCountForUser,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  formatMoment,
  TEMPLATES,
};
