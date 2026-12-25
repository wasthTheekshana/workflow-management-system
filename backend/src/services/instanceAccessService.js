const db = require('../config/db');
const AppError = require('../utils/AppError');
const { listIdentities } = require('./actingIdentityService');
const { isUserEligibleApprover } = require('./stageApproverService');
const { getInstanceDetail } = require('./workflowInstanceService');

// Who takes part in an instance: admins, its submitter, anyone who has acted on
// it, whoever it is claimed by or reassigned to, and the people the current
// (or, once closed, the final) stage is assigned to. Pool members keep read
// access after a colleague claims it: they could already read it before.
async function isParticipant(tenantId, instance, stage, userId, isAdmin) {
  if (isAdmin || instance.created_by === userId || instance.claimed_by === userId) {
    return true;
  }

  const hasActed = await db('stage_actions')
    .where({ tenant_id: tenantId, workflow_instance_id: instance.id, actor_id: userId })
    .first();
  if (hasActed) {
    return true;
  }

  if (await isUserEligibleApprover(instance, stage, userId)) {
    return true;
  }

  // Covering for someone on leave opens their waiting work, not their archive.
  if (instance.status !== 'in_progress') return false;
  for (const coveredId of (await listIdentities(instance, userId)).slice(1)) {
    if (instance.claimed_by === coveredId || (await isUserEligibleApprover(instance, stage, coveredId))) return true;
  }
  return false;
}

// Whoever is told about a late document may read it and comment while it is
// late. They do not take part: that would give them access for good.
function isToldItIsLate(instance, stage, userId) {
  return (
    instance.status === 'in_progress' &&
    stage?.escalation_user_id === userId &&
    Boolean(instance.overdue_sent_for) &&
    instance.overdue_sent_for.getTime() === instance.stage_due_at?.getTime()
  );
}

// Who may open an instance.
async function isInvolvedInInstance(tenantId, instance, stage, userId, isAdmin) {
  return isToldItIsLate(instance, stage, userId) || isParticipant(tenantId, instance, stage, userId, isAdmin);
}

async function assertCanAddFiles(tenantId, userId, isAdmin, instanceId) {
  const { instance, stage } = await getInstanceDetail(tenantId, instanceId);
  if (!(await isParticipant(tenantId, instance, stage, userId, isAdmin))) {
    throw new AppError(403, 'You can read this document and comment on it, but not add files');
  }
}

async function assertCanAccessInstance(tenantId, userId, isAdmin, instanceId) {
  const { instance, stage } = await getInstanceDetail(tenantId, instanceId);
  if (!(await isInvolvedInInstance(tenantId, instance, stage, userId, isAdmin))) {
    throw new AppError(403, 'You are not involved in this workflow instance');
  }
}

module.exports = { isParticipant, isInvolvedInInstance, assertCanAccessInstance, assertCanAddFiles };
