const db = require('../config/db');
const { keepsPlace } = require('../utils/workflowAuthorization');

// The active members of the role or group a stage is assigned to, or the one
// person it names.
async function listStageMembers(tenantId, stage, conn) {
  const users = conn('users').where({ 'users.tenant_id': tenantId, 'users.is_active': true }).orderBy('users.email');
  if (stage.assignee_type === 'user') {
    return users.where('users.id', stage.assignee_user_id).select('users.id', 'users.email');
  }
  if (stage.assignee_type === 'role') {
    return users
      .join('user_roles', 'user_roles.user_id', 'users.id')
      .where('user_roles.role_id', stage.assignee_role_id)
      .select('users.id', 'users.email');
  }
  users.join('user_groups', 'user_groups.user_id', 'users.id').where('user_groups.group_id', stage.assignee_group_id);
  if (stage.assignee_group_level) users.where('user_groups.level', stage.assignee_group_level);
  return users.select('users.id', 'users.email', 'user_groups.level');
}

// Everyone who may decide `stage`. With an instance that is at that stage,
// this counts the approvers an administrator has changed for it.
async function getEligibleApprovers(tenantId, stage, conn = db, instance = null) {
  if (!stage) return [];
  const members = await listStageMembers(tenantId, stage, conn);
  const handovers = instance?.stage_handovers ?? [];
  const known = new Set(members.map((member) => member.id));
  const newcomers = [...new Set(handovers.map((handover) => handover.to))].filter((id) => !known.has(id));
  const added = newcomers.length
    ? await conn('users').where({ tenant_id: tenantId, is_active: true }).whereIn('id', newcomers).orderBy('email').select('id', 'email')
    : [];
  return [...members, ...added].filter(({ id }) => keepsPlace(handovers, id, known.has(id)));
}

async function isStageMember(tenantId, stage, userId, conn) {
  if (stage.assignee_type === 'user') return stage.assignee_user_id === userId;
  if (stage.assignee_type === 'role') {
    const holder = { tenant_id: tenantId, user_id: userId, role_id: stage.assignee_role_id };
    return Boolean(await conn('user_roles').where(holder).first());
  }
  const member = { tenant_id: tenantId, user_id: userId, group_id: stage.assignee_group_id };
  if (stage.assignee_group_level) member.level = stage.assignee_group_level;
  return Boolean(await conn('user_groups').where(member).first());
}

async function isUserEligibleApprover(instance, stage, userId, conn = db) {
  if (!stage) return false;
  return keepsPlace(instance.stage_handovers, userId, await isStageMember(instance.tenant_id, stage, userId, conn));
}

module.exports = { getEligibleApprovers, isUserEligibleApprover };
