const db = require('../config/db');
const { getInstanceDetail } = require('./workflowInstanceService');
const { listActiveDelegates } = require('./actingIdentityService');
const { formatTicket } = require('../utils/ticket');
const { getWorkingHours } = require('./workingHoursService');
const { notifyWaiting, notifyUser, formatMoment } = require('./notificationService');

const BATCH_SIZE = 100;

// Each notice is sent once per deadline.
const NEEDS_REMINDER =
  'stage_due_at > now() AND stage_remind_at <= now() AND reminder_sent_for IS DISTINCT FROM stage_due_at';
const NEEDS_OVERDUE_NOTICE = 'stage_due_at <= now() AND overdue_sent_for IS DISTINCT FROM stage_due_at';

function needingNotice(conn) {
  return conn('workflow_instances')
    .where({ status: 'in_progress' })
    .whereRaw(`((${NEEDS_REMINDER}) OR (${NEEDS_OVERDUE_NOTICE}))`);
}

function inHours(milliseconds) {
  const hours = Math.max(1, Math.round(milliseconds / (3600 * 1000)));
  return hours === 1 ? '1 hour' : `${hours} hours`;
}

// The person chosen on the stage, unless they are away or are themselves the
// one who is late; then the administrators.
async function listEscalationContacts(tenantId, stage, lateUserIds, trx) {
  const isLate = (id) => lateUserIds.includes(id);
  if (stage.escalation_user_id && !isLate(stage.escalation_user_id)) {
    const chosen = await trx('users').where({ tenant_id: tenantId, id: stage.escalation_user_id, is_active: true }).first('id');
    const isAway = (await listActiveDelegates(tenantId, [stage.escalation_user_id], trx)).length > 0;
    if (chosen && !isAway) return [chosen.id];
  }
  const admins = await trx('users').where({ tenant_id: tenantId, is_admin: true, is_active: true }).select('id');
  return admins.map((admin) => admin.id).filter((id) => !isLate(id));
}

function sendNotice({ id, tenant_id: tenantId }) {
  return db.transaction(async (trx) => {
    // Skipped when another check, or someone acting on the document, has it.
    const due = await needingNotice(trx).where({ id, tenant_id: tenantId }).forUpdate().skipLocked().first('stage_due_at');
    if (!due) return;

    const { instance, documentType, stage } = await getInstanceDetail(tenantId, id, trx);
    const { enabled: hasWorkingHours, timeZone } = await getWorkingHours(tenantId, trx);
    const timeLeft = due.stage_due_at.getTime() - Date.now();
    const context = {
      documentTypeName: documentType.name,
      stageName: stage.name,
      ticket: formatTicket(instance),
      // Hours left would include nights and days off, so companies with
      // working hours are given the date.
      due: hasWorkingHours ? `on ${formatMoment(due.stage_due_at, timeZone)} (${timeZone})` : `in about ${inHours(timeLeft)}`,
    };
    const markSent = (column) =>
      trx('workflow_instances').where({ tenant_id: tenantId, id }).update({ [column]: trx.ref('stage_due_at') });

    if (timeLeft > 0) {
      await notifyWaiting(instance, stage, 'due_soon', context, trx);
      await markSent('reminder_sent_for');
      return;
    }

    const lateUserIds = await notifyWaiting(instance, stage, 'overdue', context, trx);
    for (const contactId of await listEscalationContacts(tenantId, stage, lateUserIds, trx)) {
      await notifyUser(tenantId, id, 'escalated', contactId, { ...context, isAnyoneTold: lateUserIds.length > 0 }, trx);
    }
    await markSent('overdue_sent_for');
  });
}

async function processDeadlines() {
  // Each run goes past every document once, in batches. Those that cannot be
  // checked stay due, and must never keep the others from their turn.
  let batch;
  let lastId = null;
  do {
    const next = needingNotice(db).orderBy('id').limit(BATCH_SIZE).select('id', 'tenant_id');
    batch = await (lastId ? next.where('id', '>', lastId) : next);
    for (const candidate of batch) {
      lastId = candidate.id;
      try {
        await sendNotice(candidate);
      } catch (err) {
        console.error(`Deadline check failed for document ${candidate.id}:`, err.message);
      }
    }
  } while (batch.length === BATCH_SIZE);
}

module.exports = { processDeadlines };
