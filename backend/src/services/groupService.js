const db = require('../config/db');
const AppError = require('../utils/AppError');
const { assertUuid, assertRequiredString } = require('../utils/validation');
const { settleAfterMembershipChange } = require('./workflowInstanceService');

async function listGroups(tenantId) {
  const groups = await db('groups').where({ tenant_id: tenantId }).select('id', 'name').orderBy('name');
  const counts = await db('user_groups')
    .where({ tenant_id: tenantId })
    .groupBy('group_id')
    .select('group_id')
    .count('* as count');
  const countByGroupId = new Map(counts.map((row) => [row.group_id, Number(row.count)]));
  return groups.map((group) => ({ ...group, memberCount: countByGroupId.get(group.id) || 0 }));
}

async function createGroup(tenantId, name) {
  assertRequiredString(name, 'name');
  try {
    const [group] = await db('groups').insert({ tenant_id: tenantId, name }).returning(['id', 'name']);
    return group;
  } catch (err) {
    if (err.code === '23505') {
      throw new AppError(400, 'A group with that name already exists');
    }
    throw err;
  }
}

async function requireGroup(tenantId, groupId) {
  assertUuid(groupId, 'groupId');
  const group = await db('groups').where({ tenant_id: tenantId, id: groupId }).first();
  if (!group) {
    throw new AppError(404, 'Group not found');
  }
  return group;
}

async function getGroupWithMembers(tenantId, groupId) {
  const group = await requireGroup(tenantId, groupId);
  const members = await db('user_groups')
    .join('users', 'users.id', 'user_groups.user_id')
    .where({ 'user_groups.tenant_id': tenantId, 'user_groups.group_id': groupId })
    .select('users.id', 'users.email', 'users.full_name', 'users.is_active', 'user_groups.level')
    .orderBy(['user_groups.level', 'users.email']);
  return { ...group, members };
}

async function renameGroup(tenantId, groupId, name) {
  await requireGroup(tenantId, groupId);
  assertRequiredString(name, 'name');
  try {
    const [updated] = await db('groups')
      .where({ tenant_id: tenantId, id: groupId })
      .update({ name })
      .returning(['id', 'name']);
    return updated;
  } catch (err) {
    if (err.code === '23505') {
      throw new AppError(400, 'A group with that name already exists');
    }
    throw err;
  }
}

async function deleteGroup(tenantId, groupId) {
  await requireGroup(tenantId, groupId);

  await db.transaction(async (trx) => {
    const stageUsingGroup = await trx('workflow_stages')
      .join('workflow_templates', function joinTemplate() {
        this.on('workflow_templates.tenant_id', '=', 'workflow_stages.tenant_id').andOn(
          'workflow_templates.id',
          '=',
          'workflow_stages.workflow_template_id',
        );
      })
      .where({
        'workflow_stages.tenant_id': tenantId,
        'workflow_stages.assignee_group_id': groupId,
        'workflow_templates.is_adhoc': false,
        'workflow_templates.source_template_id': null,
      })
      .first();
    if (stageUsingGroup) {
      throw new AppError(409, 'Group is assigned to one or more workflow stages and cannot be deleted');
    }

    // Any remaining stage rows referencing this group belong to ad-hoc or
    // frozen (edited since) templates, but an instance using one could still be
    // in_progress — deleting the group would silently strand it (the
    // stage becomes unclaimable once its assignee_group_id is nulled
    // below). Block that case the same way as a non-ad-hoc reference.
    const liveInstanceUsingGroup = await trx('workflow_stages')
      .join('workflow_instances', function joinInstance() {
        this.on('workflow_instances.tenant_id', '=', 'workflow_stages.tenant_id').andOn(
          'workflow_instances.workflow_template_id',
          '=',
          'workflow_stages.workflow_template_id',
        );
      })
      .where({
        'workflow_stages.tenant_id': tenantId,
        'workflow_stages.assignee_group_id': groupId,
        'workflow_instances.status': 'in_progress',
      })
      .first();
    if (liveInstanceUsingGroup) {
      throw new AppError(
        409,
        'Group is assigned to a stage of an in-progress workflow instance and cannot be deleted',
      );
    }

    // Any remaining stage rows referencing this group must belong to ad-hoc
    // or frozen templates that no running document uses — null
    // out the reference so the FK doesn't block deletion; the historical
    // stage record itself is untouched otherwise.
    await trx('workflow_stages')
      .where({ tenant_id: tenantId, assignee_group_id: groupId })
      .update({ assignee_group_id: null });

    await trx('groups').where({ tenant_id: tenantId, id: groupId }).del();
  });
}

async function addMember(tenantId, groupId, userId, level = 1, adminId) {
  await requireGroup(tenantId, groupId);
  assertUuid(userId, 'userId');
  const memberLevel = level !== undefined && level !== null ? Number(level) : 1;
  if (!Number.isInteger(memberLevel) || memberLevel < 1) {
    throw new AppError(400, 'level must be a positive integer');
  }
  const user = await db('users').where({ tenant_id: tenantId, id: userId }).first();
  if (!user) {
    throw new AppError(400, 'userId does not belong to this tenant');
  }
  await db('user_groups')
    .insert({ tenant_id: tenantId, user_id: userId, group_id: groupId, level: memberLevel })
    .onConflict(['user_id', 'group_id'])
    .merge(['level']);
  // Adding an existing member again changes their level.
  await settleAfterMembershipChange(tenantId, userId, { assignee_group_id: groupId }, adminId);
}

async function updateMemberLevel(tenantId, groupId, userId, level, adminId) {
  await requireGroup(tenantId, groupId);
  assertUuid(userId, 'userId');
  const memberLevel = Number(level);
  if (!Number.isInteger(memberLevel) || memberLevel < 1) {
    throw new AppError(400, 'level must be a positive integer');
  }
  const updated = await db('user_groups')
    .where({ tenant_id: tenantId, group_id: groupId, user_id: userId })
    .update({ level: memberLevel });
  if (!updated) {
    throw new AppError(404, 'User is not a member of this group');
  }
  await settleAfterMembershipChange(tenantId, userId, { assignee_group_id: groupId }, adminId);
}

async function removeMember(tenantId, groupId, userId, adminId) {
  await requireGroup(tenantId, groupId);
  assertUuid(userId, 'userId');
  await db('user_groups').where({ tenant_id: tenantId, group_id: groupId, user_id: userId }).del();
  await settleAfterMembershipChange(tenantId, userId, { assignee_group_id: groupId }, adminId);
}

module.exports = {
  listGroups,
  createGroup,
  getGroupWithMembers,
  renameGroup,
  deleteGroup,
  addMember,
  updateMemberLevel,
  removeMember,
};
