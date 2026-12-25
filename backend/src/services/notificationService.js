const db = require('../config/db');
const AppError = require('../utils/AppError');
const { translator } = require('../i18n');
const { isParallel } = require('../utils/workflowAuthorization');
const { listActiveDelegates } = require('./actingIdentityService');
const { getEligibleApprovers } = require('./stageApproverService');

// Sweden writes dates as 2030-01-31 09:00, which nobody can misread.
function formatMoment(moment, timeZone) {
  return new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeStyle: 'short', timeZone }).format(moment);
}

const MAX_SUBJECT_LENGTH = 255;
const shorten = (text) => (text.length > MAX_SUBJECT_LENGTH ? `${text.slice(0, MAX_SUBJECT_LENGTH - 1)}…` : text);

const inEnglish = translator('en');
const join = (...sentences) => sentences.filter(Boolean).join(' ');

function describeDue({ due, hoursLeft }, t) {
  if (due) return t('It is due on {date}.', { date: due });
  return hoursLeft === 1 ? t('It is due in about 1 hour.') : t('It is due in about {hours} hours.', { hours: hoursLeft });
}

// What each message says, in the language of `t`.
const TEMPLATES = {
  assigned: (context, t = inEnglish) => ({
    subject: t('New task: {documentTypeName} — {stageName}', context),
    body: t('A new "{documentTypeName}" document has been assigned to you at the "{stageName}" stage.', context),
  }),
  forwarded: (context, t = inEnglish) => ({
    subject: t('Task forwarded to you: {documentTypeName} — {stageName}', context),
    body: t('"{documentTypeName}" has been forwarded to you at the "{stageName}" stage.', context),
  }),
  sent_back: (context, t = inEnglish) => ({
    subject: t('Task sent back: {documentTypeName} — {stageName}', context),
    body: t('"{documentTypeName}" has been sent back to you at the "{stageName}" stage.', context),
  }),
  rejected: (context, t = inEnglish) => ({
    subject: t('Document rejected: {documentTypeName}', context),
    body: join(t('Your "{documentTypeName}" submission was rejected.', context), context.comment && t('Reason: {comment}', context)),
  }),
  completed: (context, t = inEnglish) => ({
    subject: t('Workflow completed: {documentTypeName}', context),
    body: t('Your "{documentTypeName}" submission has completed its workflow.', context),
  }),
  reassigned: (context, t = inEnglish) => ({
    subject: t("You've been assigned: {documentTypeName} — {stageName}", context),
    body: t('An admin has assigned you to act on "{documentTypeName}" at the "{stageName}" stage.', context),
  }),
  due_soon: (context, t = inEnglish) => ({
    subject: t('Due soon: {documentTypeName} — {stageName}', context),
    body: join(t('"{documentTypeName}" ({ticket}) is waiting for you at the "{stageName}" stage.', context), describeDue(context, t)),
  }),
  overdue: (context, t = inEnglish) => ({
    subject: t('Overdue: {documentTypeName} — {stageName}', context),
    body: t('"{documentTypeName}" ({ticket}) is still waiting for you at the "{stageName}" stage. Its deadline has passed.', context),
  }),
  escalated: (context, t = inEnglish) => ({
    subject: t('Needs attention: {documentTypeName} — {stageName}', context),
    body: join(
      t('"{documentTypeName}" ({ticket}) is overdue at the "{stageName}" stage.', context),
      context.isAnyoneTold ? t('The people it is waiting for have been told too.') : t('Nobody active is assigned to it.'),
      t('An administrator can give it to someone else under All requests.'),
    ),
  }),
  leave_cover: ({ awayName, startsAt, endsAt, timeZone }, t = inEnglish) => ({
    subject: t('You are covering for {name}', { name: awayName }),
    body: t(
      '{name} is on leave from {start} to {end} ({timeZone}). During that time their work appears in your My Tasks and you can act on it for them.',
      { name: awayName, start: formatMoment(startsAt, timeZone), end: formatMoment(endsAt, timeZone), timeZone },
    ),
  }),
  late_edit_refused: (context, t = inEnglish) => ({
    subject: t('Your last edits were not saved: {documentTypeName}', context),
    body: t('Your latest online edits to "{documentTypeName}" arrived after the document had moved on, so they were not added to it.', context),
  }),
  commented: (context, t = inEnglish) => ({
    subject: t('New comment: {documentTypeName}', context),
    body: t('{authorName} commented on "{documentTypeName}".', context),
  }),
  cancelled: (context, t = inEnglish) => ({
    subject: t('Workflow cancelled: {documentTypeName}', context),
    body: join(t('The "{documentTypeName}" workflow has been cancelled.', context), context.comment && t('Reason: {comment}', context)),
  }),
};

// `conn` lets a workflow action queue its notifications inside its own
// transaction, so they are sent if and only if the action is saved. With an
// instance that is at that stage, changed approvers count.
async function resolveStageAssignees(tenantId, stage, conn, instance) {
  const approvers = await getEligibleApprovers(tenantId, stage, conn, instance);
  return approvers.map(({ id, email }) => ({ userId: id, email }));
}

// The people a stage is assigned to, plus whoever covers for those on leave.
async function resolveStageRecipientEmails(tenantId, stage, conn = db, instance = null) {
  const assignees = await resolveStageAssignees(tenantId, stage, conn, instance);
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
  const isHeld = instance.claimed_by && !isParallel(stage);
  const target = isHeld ? { assignee_type: 'user', assignee_user_id: instance.claimed_by } : stage;

  const approvals = isParallel(stage)
    ? await conn('instance_stage_approvals').where({
        tenant_id: instance.tenant_id,
        workflow_instance_id: instance.id,
        stage_order: instance.current_stage_order,
        decision: 'approved',
      })
    : [];
  const isDone = new Set(approvals.flatMap((approval) => [approval.user_id, approval.acted_by_id]));

  const assignees = (await resolveStageAssignees(instance.tenant_id, target, conn, isHeld ? null : instance)).filter(({ userId }) => !isDone.has(userId));
  return (await withDelegates(instance.tenant_id, assignees, conn)).filter(
    ({ userId, awayName }) => !isDone.has(userId) && canCover(instance, userId, awayName),
  );
}

// A submitter cannot decide their own document as someone's cover.
const canCover = (instance, userId, awayName) => !(awayName && userId === instance?.created_by);

// Writes one message in the language of whoever gets it. `awayName` is the
// colleague they cover for, if any.
async function enqueueNotification(tenantId, workflowInstanceId, templateName, { email, userId = null, awayName }, context, conn = db) {
  const recipient = await conn('users').where({ tenant_id: tenantId, email }).first('language');
  const t = translator(recipient?.language);
  const { subject, body } = TEMPLATES[templateName](context, t);
  await conn('notifications').insert({
    tenant_id: tenantId,
    workflow_instance_id: workflowInstanceId,
    recipient_email: email,
    recipient_user_id: userId,
    subject: shorten(subject),
    body: join(body, awayName && t('You are covering for {name}.', { name: awayName })),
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
  // One at a time: a transaction has a single connection, which cannot run
  // overlapping queries.
  for (const recipient of recipients) {
    await enqueueNotification(tenantId, workflowInstanceId, templateName, recipient, context, conn);
  }
}

async function notifyUser(tenantId, workflowInstanceId, templateName, userId, context, conn = db) {
  const user = await conn('users').where({ tenant_id: tenantId, id: userId }).first('email');
  if (user) await enqueueNotification(tenantId, workflowInstanceId, templateName, { email: user.email, userId }, context, conn);
}

// For work given to one person by name: whoever covers for them hears too.
async function notifyAssignee(tenantId, instance, templateName, userId, context, conn = db) {
  await notifyUser(tenantId, instance.id, templateName, userId, context, conn);
  const delegates = await listActiveDelegates(tenantId, [userId], conn);
  const others = delegates.filter((delegate) => delegate.userId !== instance.created_by);
  await notifyRecipients(tenantId, instance.id, templateName, others, context, conn);
}

async function notifyEmails(tenantId, workflowInstanceId, templateName, emails, context) {
  await Promise.all(emails.map((email) => enqueueNotification(tenantId, workflowInstanceId, templateName, { email }, context)));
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
