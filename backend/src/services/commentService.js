const db = require('../config/db');
const AppError = require('../utils/AppError');
const { assertRequiredString } = require('../utils/validation');
const { getInstanceDetail } = require('./workflowInstanceService');
const { isInvolvedInInstance } = require('./instanceAccessService');
const { notifyEmails, resolveStageRecipientEmails } = require('./notificationService');

function toCommentDto(row) {
  return {
    id: row.id,
    author_id: row.author_id,
    author_name: row.author_name,
    body: row.body,
    created_at: row.created_at,
  };
}

async function listComments(tenantId, userId, isAdmin, instanceId) {
  const { instance, stage } = await getInstanceDetail(tenantId, instanceId);
  if (!(await isInvolvedInInstance(tenantId, instance, stage, userId, isAdmin))) {
    throw new AppError(403, 'You are not involved in this workflow instance');
  }

  const rows = await db('comments')
    .join('users', 'users.id', 'comments.author_id')
    .where({ 'comments.tenant_id': tenantId, 'comments.workflow_instance_id': instanceId })
    .orderBy('comments.created_at', 'asc')
    .select(
      'comments.id',
      'comments.author_id',
      db.raw('COALESCE(users.full_name, users.email) as author_name'),
      'comments.body',
      'comments.created_at',
    );

  return rows.map(toCommentDto);
}

async function addComment(tenantId, userId, isAdmin, instanceId, body) {
  const { instance, stage, documentType } = await getInstanceDetail(tenantId, instanceId);
  if (!(await isInvolvedInInstance(tenantId, instance, stage, userId, isAdmin))) {
    throw new AppError(403, 'You are not involved in this workflow instance');
  }
  assertRequiredString(body, 'body');

  const author = await db('users').where({ tenant_id: tenantId, id: userId }).first();
  if (!author) {
    throw new AppError(404, 'Commenting user not found');
  }

  const [inserted] = await db('comments')
    .insert({ tenant_id: tenantId, workflow_instance_id: instanceId, author_id: userId, body: body.trim() })
    .returning('*');

  try {
    const recipientEmails = new Set();

    const creator = await db('users').where({ tenant_id: tenantId, id: instance.created_by }).first();
    if (creator) {
      recipientEmails.add(creator.email);
    }

    const actorRows = await db('stage_actions')
      .join('users', 'users.id', 'stage_actions.actor_id')
      .where({ 'stage_actions.tenant_id': tenantId, 'stage_actions.workflow_instance_id': instanceId })
      .distinct('users.email')
      .select('users.email');
    actorRows.forEach((row) => recipientEmails.add(row.email));

    if (instance.status === 'in_progress') {
      if (instance.claimed_by) {
        const claimant = await db('users').where({ tenant_id: tenantId, id: instance.claimed_by }).first();
        if (claimant) {
          recipientEmails.add(claimant.email);
        }
      } else {
        const stageRecipients = await resolveStageRecipientEmails(tenantId, stage, db, instance);
        stageRecipients.forEach((recipient) => recipientEmails.add(recipient.email));
      }
    }

    recipientEmails.delete(author.email);

    await notifyEmails(tenantId, instanceId, 'commented', Array.from(recipientEmails), {
      documentTypeName: documentType.name,
      authorName: author.full_name || author.email,
    });
  } catch (err) {
    // The comment is already saved and permanent; a notification failure
    // must not be reported back as if the comment itself failed to post.
    // eslint-disable-next-line no-console
    console.error('Failed to send comment notifications:', err);
  }

  return toCommentDto({
    id: inserted.id,
    author_id: inserted.author_id,
    author_name: author.full_name || author.email,
    body: inserted.body,
    created_at: inserted.created_at,
  });
}

module.exports = { listComments, addComment };
