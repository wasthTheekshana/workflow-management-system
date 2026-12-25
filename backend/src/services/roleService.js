const db = require('../config/db');
const AppError = require('../utils/AppError');
const { assertUuid, assertRequiredString } = require('../utils/validation');
const { settleAfterMembershipChange } = require('./workflowInstanceService');

async function listRoles(tenantId) {
  const roles = await db('roles').where({ tenant_id: tenantId }).select('id', 'name').orderBy('name');
  const counts = await db('user_roles')
    .where({ tenant_id: tenantId })
    .groupBy('role_id')
    .select('role_id')
    .count('* as count');
  const countByRoleId = new Map(counts.map((row) => [row.role_id, Number(row.count)]));
  return roles.map((role) => ({ ...role, memberCount: countByRoleId.get(role.id) || 0 }));
}

async function requireRole(tenantId, roleId) {
  assertUuid(roleId, 'roleId');
  const role = await db('roles').where({ tenant_id: tenantId, id: roleId }).first('id', 'name');
  if (!role) {
    throw new AppError(404, 'Role not found');
  }
  return role;
}

async function rejectDuplicateName(write) {
  try {
    const [role] = await write;
    return role;
  } catch (err) {
    if (err.code === '23505') {
      throw new AppError(400, 'A role with that name already exists');
    }
    throw err;
  }
}

async function createRole(tenantId, name) {
  assertRequiredString(name, 'name');
  return rejectDuplicateName(db('roles').insert({ tenant_id: tenantId, name: name.trim() }).returning(['id', 'name']));
}

async function renameRole(tenantId, roleId, name) {
  await requireRole(tenantId, roleId);
  assertRequiredString(name, 'name');
  return rejectDuplicateName(
    db('roles').where({ tenant_id: tenantId, id: roleId }).update({ name: name.trim() }).returning(['id', 'name']),
  );
}

async function getRoleWithMembers(tenantId, roleId) {
  const role = await requireRole(tenantId, roleId);
  const members = await db('user_roles')
    .join('users', 'users.id', 'user_roles.user_id')
    .where({ 'user_roles.tenant_id': tenantId, 'user_roles.role_id': roleId })
    .select('users.id', 'users.email', 'users.full_name', 'users.is_active')
    .orderBy('users.email');
  return { ...role, members };
}

async function deleteRole(tenantId, roleId) {
  await requireRole(tenantId, roleId);
  // Includes frozen copies: a finished document's history still names the role.
  const stageUsingRole = await db('workflow_stages').where({ tenant_id: tenantId, assignee_role_id: roleId }).first();
  if (stageUsingRole) {
    throw new AppError(409, 'Role is assigned to one or more workflow stages and cannot be deleted');
  }
  await db('roles').where({ tenant_id: tenantId, id: roleId }).del();
}

async function addMember(tenantId, roleId, userId) {
  await requireRole(tenantId, roleId);
  assertUuid(userId, 'userId');
  const user = await db('users').where({ tenant_id: tenantId, id: userId }).first();
  if (!user) {
    throw new AppError(400, 'userId does not belong to this tenant');
  }
  await db('user_roles')
    .insert({ tenant_id: tenantId, user_id: userId, role_id: roleId })
    .onConflict(['user_id', 'role_id'])
    .ignore();
}

async function removeMember(tenantId, roleId, userId, adminId) {
  await requireRole(tenantId, roleId);
  assertUuid(userId, 'userId');
  await db('user_roles').where({ tenant_id: tenantId, role_id: roleId, user_id: userId }).del();
  await settleAfterMembershipChange(tenantId, userId, { assignee_role_id: roleId }, adminId);
}

module.exports = { listRoles, createRole, renameRole, getRoleWithMembers, deleteRole, addMember, removeMember };
