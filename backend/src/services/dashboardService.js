const db = require('../config/db');
const { canAct, isParallel, keepsPlace } = require('../utils/workflowAuthorization');
const { listCoveredUsers } = require('./actingIdentityService');
const { getInstanceDetail } = require('./workflowInstanceService');

async function loadMemberships(tenantId, userId) {
  const roles = await db('user_roles').where({ tenant_id: tenantId, user_id: userId }).select('role_id');
  const groups = await db('user_groups').where({ tenant_id: tenantId, user_id: userId }).select('group_id', 'level');
  return {
    roleIds: new Set(roles.map((row) => row.role_id)),
    groupLevels: new Map(groups.map((row) => [row.group_id, row.level])),
  };
}

// Whether the stage waits for this person: by name, by claim, or as a member
// of the role or group it is open to.
function isAssigned(stage, instance, person) {
  if (!isParallel(stage)) {
    if (canAct(stage, instance, person.id)) return true;
    if (instance.claimed_by) return false;
  }
  return keepsPlace(instance.stage_handovers, person.id, isStageMember(stage, person));
}

function isStageMember(stage, person) {
  if (stage.assignee_type === 'user') return stage.assignee_user_id === person.id;
  if (stage.assignee_type === 'role') return person.roleIds.has(stage.assignee_role_id);
  const level = person.groupLevels.get(stage.assignee_group_id);
  return level !== undefined && (!stage.assignee_group_level || level === stage.assignee_group_level);
}

// Running documents that can concern `userId`: their own, those they approved
// at the current stage, and those waiting for any of `people`.
function findRunningDocuments(tenantId, userId, people) {
  const ids = people.map((person) => person.id);
  return db('workflow_instances')
    .join('document_types', 'document_types.id', 'workflow_instances.document_type_id')
    .join('workflow_stages', function joinCurrentStage() {
      this.on('workflow_stages.workflow_template_id', '=', 'workflow_instances.workflow_template_id')
        .andOn('workflow_stages.stage_order', '=', 'workflow_instances.current_stage_order');
    })
    .where({ 'workflow_instances.tenant_id': tenantId, 'workflow_instances.status': 'in_progress' })
    .where((concerns) => {
      concerns
        .where('workflow_instances.created_by', userId)
        .orWhereIn('workflow_instances.claimed_by', ids)
        .orWhereIn('workflow_stages.assignee_user_id', ids)
        .orWhereIn('workflow_stages.assignee_role_id', people.flatMap((person) => [...person.roleIds]))
        .orWhereIn('workflow_stages.assignee_group_id', people.flatMap((person) => [...person.groupLevels.keys()]))
        .orWhereExists((approved) =>
          approved
            .from('instance_stage_approvals')
            .whereRaw('instance_stage_approvals.workflow_instance_id = workflow_instances.id')
            .whereRaw('instance_stage_approvals.stage_order = workflow_instances.current_stage_order')
            .where((by) => by.where('user_id', userId).orWhere('acted_by_id', userId))
            .select(db.raw('1')),
        );
      for (const id of ids) {
        concerns.orWhereRaw('workflow_instances.stage_handovers @> ?::jsonb', [JSON.stringify([{ to: id }])]);
      }
    })
    .orderByRaw('workflow_instances.stage_due_at ASC NULLS LAST, workflow_instances.created_at')
    .select(
      'workflow_instances.*',
      'document_types.name as document_type_name',
      db.raw('to_jsonb(workflow_stages) as "currentStage"'),
    );
}

async function listMyTasks(tenantId, userId) {
  const me = { id: userId, ...(await loadMemberships(tenantId, userId)) };
  const covered = [];
  for (const user of await listCoveredUsers(tenantId, userId)) {
    covered.push({ ...user, ...(await loadMemberships(tenantId, user.id)) });
  }

  const running = await findRunningDocuments(tenantId, userId, [me, ...covered]);
  const allApprovals = await db('instance_stage_approvals')
    .where({ tenant_id: tenantId, decision: 'approved' })
    .whereIn('workflow_instance_id', running.map((instance) => instance.id));

  const assignedToMe = [];
  const waitingOnOthers = [];

  for (const instance of running) {
    const stage = instance.currentStage;
    const approvals = allApprovals.filter(
      (approval) => approval.workflow_instance_id === instance.id && approval.stage_order === instance.current_stage_order,
    );
    const hasApproved = approvals.some((approval) => (approval.acted_by_id || approval.user_id) === userId || approval.user_id === userId);
    const isDone = hasApproved && stage.consensus_type === 'all';
    // Someone's cover never decides a document they submitted themselves.
    const coveringFor =
      isAssigned(stage, instance, me) || isDone || instance.created_by === userId
        ? null
        : covered.find(
            (person) =>
              isAssigned(stage, instance, person) &&
              !(stage.consensus_type === 'all' && approvals.some((approval) => approval.user_id === person.id)),
          );
    const isMine = isAssigned(stage, instance, me) || Boolean(coveringFor);

    const now = new Date();
    const isOverdue = Boolean(
      instance.stage_due_at &&
      new Date(instance.stage_due_at) < now &&
      instance.status === 'in_progress'
    );
    const enriched = {
      ...instance,
      is_overdue: isOverdue,
      has_approved: hasApproved,
      covering_for: coveringFor ? { id: coveringFor.id, email: coveringFor.email, full_name: coveringFor.full_name } : null,
    };

    if (isMine && !isDone) {
      assignedToMe.push(enriched);
    } else if (instance.created_by === userId || hasApproved) {
      waitingOnOthers.push(enriched);
    }
  }

  const completed = await db('workflow_instances')
    .join('document_types', 'document_types.id', 'workflow_instances.document_type_id')
    .where({ 'workflow_instances.tenant_id': tenantId, 'workflow_instances.created_by': userId })
    .whereIn('workflow_instances.status', ['completed', 'rejected', 'cancelled'])
    .select('workflow_instances.*', 'document_types.name as document_type_name')
    .orderBy('workflow_instances.finished_at', 'desc');

  return { assignedToMe, waitingOnOthers, completed };
}

async function getInstanceHistory(tenantId, instanceId) {
  const { instance, documentType, stage } = await getInstanceDetail(tenantId, instanceId);

  const versions = await db('instance_versions')
    .where({ tenant_id: tenantId, workflow_instance_id: instanceId })
    .orderBy('version_number', 'asc');

  const auditLog = await db('stage_actions')
    .leftJoin('users as actor', 'actor.id', 'stage_actions.actor_id')
    .leftJoin('users as principal', 'principal.id', 'stage_actions.on_behalf_of_id')
    .where({ 'stage_actions.tenant_id': tenantId, 'stage_actions.workflow_instance_id': instanceId })
    .orderBy('stage_actions.created_at', 'asc')
    .select(
      'stage_actions.*',
      db.raw('COALESCE(actor.full_name, actor.email) as actor_name'),
      db.raw('COALESCE(principal.full_name, principal.email) as on_behalf_of_name'),
    );

  const workflowStages = await db('workflow_stages')
    .where({ tenant_id: tenantId, workflow_template_id: instance.workflow_template_id })
    .orderBy('stage_order', 'asc');

  const now = new Date();
  const isOverdue = Boolean(
    instance.stage_due_at &&
    new Date(instance.stage_due_at) < now &&
    instance.status === 'in_progress'
  );

  return {
    instance: {
      ...instance,
      is_overdue: isOverdue,
    },
    documentType: { id: documentType.id, name: documentType.name },
    currentStage: stage,
    workflowStages,
    versions,
    auditLog,
  };
}

async function listInstancesForAdmin(tenantId, { status, documentTypeId, isOverdue } = {}) {
  let query = db('workflow_instances')
    .join('document_types', 'document_types.id', 'workflow_instances.document_type_id')
    .leftJoin('users as creator', 'creator.id', 'workflow_instances.created_by')
    .leftJoin('users as claimant', 'claimant.id', 'workflow_instances.claimed_by')
    .where({ 'workflow_instances.tenant_id': tenantId })
    .select(
      'workflow_instances.*',
      'document_types.name as document_type_name',
      'creator.email as creator_email',
      'creator.full_name as creator_name',
      'claimant.email as claimant_email',
      'claimant.full_name as claimant_name'
    )
    .orderBy('workflow_instances.created_at', 'desc');

  if (status) {
    query = query.where('workflow_instances.status', status);
  }
  if (documentTypeId) {
    query = query.where('workflow_instances.document_type_id', documentTypeId);
  }

  const instances = await query;

  const templateIds = [...new Set(instances.map((i) => i.workflow_template_id).filter(Boolean))];
  const stages = templateIds.length
    ? await db('workflow_stages')
        .where({ tenant_id: tenantId })
        .whereIn('workflow_template_id', templateIds)
    : [];

  const stageMap = new Map();
  for (const s of stages) {
    stageMap.set(`${s.workflow_template_id}:${s.stage_order}`, s);
  }

  const now = new Date();
  let result = instances.map((instance) => {
    const overdue = Boolean(
      instance.stage_due_at &&
      new Date(instance.stage_due_at) < now &&
      instance.status === 'in_progress'
    );
    return {
      ...instance,
      currentStage: stageMap.get(`${instance.workflow_template_id}:${instance.current_stage_order}`) || null,
      is_overdue: overdue,
    };
  });

  if (isOverdue === true || isOverdue === 'true') {
    result = result.filter((i) => i.is_overdue);
  }

  return result;
}

module.exports = { listMyTasks, getInstanceHistory, listInstancesForAdmin };
