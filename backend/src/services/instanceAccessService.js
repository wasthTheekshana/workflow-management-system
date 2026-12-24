const db = require('../config/db');
const AppError = require('../utils/AppError');
const { listIdentities } = require('./actingIdentityService');
const { getInstanceDetail, isUserEligibleApprover } = require('./workflowInstanceService');

// Who may open an instance: admins, its submitter, anyone who has acted on
// it, whoever it is claimed by or reassigned to, and the people the current
// (or, once closed, the final) stage is assigned to. Pool members keep read
// access after a colleague claims it: they could already read it before.
async function isInvolvedInInstance(tenantId, instance, stage, userId, isAdmin) {
  if (isAdmin || instance.created_by === userId || instance.claimed_by === userId) {
    return true;
  }

  const hasActed = await db('stage_actions')
    .where({ tenant_id: tenantId, workflow_instance_id: instance.id, actor_id: userId })
    .first();
  if (hasActed) {
    return true;
  }

  if (await isUserEligibleApprover(tenantId, stage, userId)) {
    return true;
  }

  // The rest is about waiting work only, and ends when the document is closed.
  if (instance.status !== 'in_progress') return false;

  // Whoever is told about a late document may look at it while it is late.
  const isToldLate = instance.overdue_sent_for && instance.overdue_sent_for.getTime() === instance.stage_due_at?.getTime();
  if (isToldLate && stage?.escalation_user_id === userId) {
    return true;
  }

  // Covering for someone on leave opens the work waiting for them.
  for (const coveredId of (await listIdentities(instance, userId)).slice(1)) {
    if (instance.claimed_by === coveredId || (await isUserEligibleApprover(tenantId, stage, coveredId))) return true;
  }
  return false;
}

async function assertCanAccessInstance(tenantId, userId, isAdmin, instanceId) {
  const { instance, stage } = await getInstanceDetail(tenantId, instanceId);
  if (!(await isInvolvedInInstance(tenantId, instance, stage, userId, isAdmin))) {
    throw new AppError(403, 'You are not involved in this workflow instance');
  }
}

module.exports = { isInvolvedInInstance, assertCanAccessInstance };
