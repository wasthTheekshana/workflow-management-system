const db = require('../config/db');
const AppError = require('../utils/AppError');
const { assertUuid, assertRequiredString } = require('../utils/validation');

async function createWorkflowTemplate(tenantId, name) {
  assertRequiredString(name, 'name');
  const [workflowTemplate] = await db('workflow_templates').insert({ tenant_id: tenantId, name }).returning('*');
  return workflowTemplate;
}

async function listWorkflowTemplates(tenantId) {
  return db('workflow_templates').where({ tenant_id: tenantId, is_adhoc: false, source_template_id: null }).orderBy('created_at', 'desc');
}

async function getWorkflowTemplate(tenantId, workflowTemplateId) {
  assertUuid(workflowTemplateId, 'workflowTemplateId');
  const workflowTemplate = await db('workflow_templates')
    .where({ tenant_id: tenantId, id: workflowTemplateId })
    .first();
  if (!workflowTemplate) {
    throw new AppError(404, 'Workflow template not found');
  }
  const stages = await db('workflow_stages')
    .where({ tenant_id: tenantId, workflow_template_id: workflowTemplateId })
    .orderBy('stage_order', 'asc');
  return { ...workflowTemplate, stages };
}

const ALLOWED_ASSIGNEE_TYPES = ['user', 'role', 'group'];
const ALLOWED_ACTIONS = ['forward', 'send_back', 'reject'];
const ALLOWED_CONSENSUS_TYPES = ['single', 'all', 'any'];

function parseConsensusType(type) {
  if (type === undefined || type === null || type === '') {
    return 'single';
  }
  if (!ALLOWED_CONSENSUS_TYPES.includes(type)) {
    throw new AppError(400, `consensusType must be one of: ${ALLOWED_CONSENSUS_TYPES.join(', ')}`);
  }
  return type;
}

async function parseEscalationUser(tenantId, userId) {
  if (userId === undefined || userId === null || userId === '') {
    return null;
  }
  assertUuid(userId, 'escalationUserId');
  const user = await db('users').where({ tenant_id: tenantId, id: userId, is_active: true }).first('id');
  if (!user) {
    throw new AppError(400, 'escalationUserId must be an active user of your company');
  }
  return userId;
}

async function validateStageAssignment(
  tenantId,
  { assigneeType, assigneeUserId, assigneeRoleId, assigneeGroupId, assigneeGroupLevel, allowedActions },
) {
  if (!ALLOWED_ASSIGNEE_TYPES.includes(assigneeType)) {
    throw new AppError(400, `assigneeType must be one of: ${ALLOWED_ASSIGNEE_TYPES.join(', ')}`);
  }

  if (assigneeType === 'user') {
    assertUuid(assigneeUserId, 'assigneeUserId');
    const user = await db('users').where({ tenant_id: tenantId, id: assigneeUserId }).first();
    if (!user) {
      throw new AppError(400, 'assigneeUserId does not belong to this tenant');
    }
    if (!user.is_active) {
      throw new AppError(400, 'This user has been deactivated');
    }
  } else if (assigneeType === 'role') {
    assertUuid(assigneeRoleId, 'assigneeRoleId');
    const role = await db('roles').where({ tenant_id: tenantId, id: assigneeRoleId }).first();
    if (!role) {
      throw new AppError(400, 'assigneeRoleId does not belong to this tenant');
    }
  } else {
    assertUuid(assigneeGroupId, 'assigneeGroupId');
    const group = await db('groups').where({ tenant_id: tenantId, id: assigneeGroupId }).first();
    if (!group) {
      throw new AppError(400, 'assigneeGroupId does not belong to this tenant');
    }
    if (assigneeGroupLevel !== undefined && assigneeGroupLevel !== null && assigneeGroupLevel !== '') {
      const level = Number(assigneeGroupLevel);
      if (!Number.isInteger(level) || level < 1) {
        throw new AppError(400, 'assigneeGroupLevel must be a positive integer');
      }
    }
  }

  const actions = Array.isArray(allowedActions) && allowedActions.length > 0 ? allowedActions : ALLOWED_ACTIONS;
  const invalidAction = actions.find((action) => !ALLOWED_ACTIONS.includes(action));
  if (invalidAction) {
    throw new AppError(400, `Invalid action "${invalidAction}". Allowed actions: ${ALLOWED_ACTIONS.join(', ')}`);
  }
  return actions;
}

// Runs a change to a template's stages. If any document already uses the
// template, its current stages are first copied to a frozen template and those
// documents are pointed at the copy: approval rules never change midway
// through a document. Only documents started afterwards see the edit.
function editTemplateStages(tenantId, workflowTemplateId, edit) {
  return db.transaction(async (trx) => {
    const template = await trx('workflow_templates')
      .where({ tenant_id: tenantId, id: workflowTemplateId, source_template_id: null })
      .forUpdate()
      .first();
    if (!template) {
      throw new AppError(404, 'Workflow template not found');
    }

    const inUse = await trx('workflow_instances')
      .where({ tenant_id: tenantId, workflow_template_id: workflowTemplateId })
      .first('id');
    if (inUse) {
      const [frozen] = await trx('workflow_templates')
        .insert({ tenant_id: tenantId, name: template.name, source_template_id: template.id })
        .returning('id');
      const stages = await trx('workflow_stages').where({ tenant_id: tenantId, workflow_template_id: template.id });
      if (stages.length > 0) {
        await trx('workflow_stages').insert(
          stages.map(({ id, ...stage }) => ({
            ...stage,
            workflow_template_id: frozen.id,
            allowed_actions: JSON.stringify(stage.allowed_actions),
          })),
        );
      }
      await trx('workflow_instances')
        .where({ tenant_id: tenantId, workflow_template_id: template.id })
        .update({ workflow_template_id: frozen.id });
    }

    return edit(trx);
  });
}

async function addWorkflowStage(tenantId, workflowTemplateId, input) {
  assertUuid(workflowTemplateId, 'workflowTemplateId');
  const workflowTemplate = await db('workflow_templates')
    .where({ tenant_id: tenantId, id: workflowTemplateId, source_template_id: null })
    .first();
  if (!workflowTemplate) {
    throw new AppError(404, 'Workflow template not found');
  }

  const {
    stageOrder,
    name,
    assigneeType,
    assigneeUserId,
    assigneeRoleId,
    assigneeGroupId,
    assigneeGroupLevel,
    allowedActions,
    slaHours,
    consensusType,
    escalationUserId,
  } = input;

  const validConsensusType = parseConsensusType(consensusType);
  const validEscalationUserId = await parseEscalationUser(tenantId, escalationUserId);

  if (!Number.isInteger(stageOrder) || stageOrder < 1) {
    throw new AppError(400, 'stageOrder must be a positive integer');
  }
  assertRequiredString(name, 'name');
  const actions = await validateStageAssignment(tenantId, {
    assigneeType,
    assigneeUserId,
    assigneeRoleId,
    assigneeGroupId,
    assigneeGroupLevel,
    allowedActions,
  });

  let parsedSlaHours = null;
  if (slaHours !== undefined && slaHours !== null && slaHours !== '') {
    const num = Number(slaHours);
    if (!Number.isInteger(num) || num <= 0) {
      throw new AppError(400, 'slaHours must be a positive integer');
    }
    parsedSlaHours = num;
  }

  const existingStage = await db('workflow_stages')
    .where({ tenant_id: tenantId, workflow_template_id: workflowTemplateId, stage_order: stageOrder })
    .first();
  if (existingStage) {
    throw new AppError(400, `stageOrder ${stageOrder} already exists on this workflow template`);
  }

  const [stage] = await editTemplateStages(tenantId, workflowTemplateId, (trx) => trx('workflow_stages')
    .insert({
      tenant_id: tenantId,
      workflow_template_id: workflowTemplateId,
      stage_order: stageOrder,
      name,
      assignee_type: assigneeType,
      assignee_user_id: assigneeType === 'user' ? assigneeUserId : null,
      assignee_role_id: assigneeType === 'role' ? assigneeRoleId : null,
      assignee_group_id: assigneeType === 'group' ? assigneeGroupId : null,
      assignee_group_level:
        assigneeType === 'group' && assigneeGroupLevel !== undefined && assigneeGroupLevel !== null && assigneeGroupLevel !== ''
          ? Number(assigneeGroupLevel)
          : null,
      allowed_actions: JSON.stringify(actions),
      sla_hours: parsedSlaHours,
      consensus_type: validConsensusType,
      escalation_user_id: validEscalationUserId,
    })
    .returning('*'));

  return stage;
}

// Updates an existing stage. Documents already running keep the stages they
// started with (see editTemplateStages); to move one of those to a different
// person, an admin reassigns it from All Instances.
async function updateWorkflowStage(tenantId, workflowTemplateId, stageOrder, input) {
  assertUuid(workflowTemplateId, 'workflowTemplateId');
  if (!Number.isInteger(stageOrder) || stageOrder < 1) {
    throw new AppError(400, 'stageOrder must be a positive integer');
  }

  const existingStage = await db('workflow_stages')
    .join('workflow_templates', 'workflow_templates.id', 'workflow_stages.workflow_template_id')
    .where({
      'workflow_stages.tenant_id': tenantId,
      'workflow_stages.workflow_template_id': workflowTemplateId,
      'workflow_stages.stage_order': stageOrder,
      'workflow_templates.source_template_id': null,
    })
    .first('workflow_stages.id');
  if (!existingStage) {
    throw new AppError(404, 'Stage not found');
  }

  const {
    name,
    assigneeType,
    assigneeUserId,
    assigneeRoleId,
    assigneeGroupId,
    assigneeGroupLevel,
    allowedActions,
    slaHours,
    consensusType,
    escalationUserId,
  } = input;
  assertRequiredString(name, 'name');
  const actions = await validateStageAssignment(tenantId, {
    assigneeType,
    assigneeUserId,
    assigneeRoleId,
    assigneeGroupId,
    assigneeGroupLevel,
    allowedActions,
  });

  const validConsensusType = parseConsensusType(consensusType);
  const validEscalationUserId = await parseEscalationUser(tenantId, escalationUserId);

  let parsedSlaHours = null;
  if (slaHours !== undefined && slaHours !== null && slaHours !== '') {
    const num = Number(slaHours);
    if (!Number.isInteger(num) || num <= 0) {
      throw new AppError(400, 'slaHours must be a positive integer');
    }
    parsedSlaHours = num;
  }

  const [stage] = await editTemplateStages(tenantId, workflowTemplateId, (trx) => trx('workflow_stages')
    .where({ tenant_id: tenantId, workflow_template_id: workflowTemplateId, stage_order: stageOrder })
    .update({
      name,
      assignee_type: assigneeType,
      assignee_user_id: assigneeType === 'user' ? assigneeUserId : null,
      assignee_role_id: assigneeType === 'role' ? assigneeRoleId : null,
      assignee_group_id: assigneeType === 'group' ? assigneeGroupId : null,
      assignee_group_level:
        assigneeType === 'group' && assigneeGroupLevel !== undefined && assigneeGroupLevel !== null && assigneeGroupLevel !== ''
          ? Number(assigneeGroupLevel)
          : null,
      allowed_actions: JSON.stringify(actions),
      sla_hours: parsedSlaHours,
      consensus_type: validConsensusType,
      escalation_user_id: validEscalationUserId,
    })
    .returning('*'));

  return stage;
}

module.exports = {
  createWorkflowTemplate,
  listWorkflowTemplates,
  getWorkflowTemplate,
  addWorkflowStage,
  updateWorkflowStage,
};
