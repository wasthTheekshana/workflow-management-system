const db = require('../config/db');
const AppError = require('../utils/AppError');
const { assertUuid, assertRequiredString } = require('../utils/validation');
const { canDecideRoute, parseConditions } = require('../utils/stageConditions');

const MAX_STAGES = 50;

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
  return { ...workflowTemplate, stages, questions: await listQuestions(tenantId, workflowTemplateId) };
}

// The questions conditions can use, of every form that follows the workflow.
async function listQuestions(tenantId, workflowTemplateId) {
  const documentTypes = await db('document_types')
    .where({ tenant_id: tenantId, workflow_template_id: workflowTemplateId })
    .orderBy('created_at')
    .select('id', 'name', 'form_fields');
  return documentTypes.flatMap((type) =>
    type.form_fields
      .filter(canDecideRoute)
      .map(({ id, label, type: fieldType, options, currency }) => ({
        id,
        label,
        type: fieldType,
        options,
        currency,
        documentTypeId: type.id,
        documentTypeName: type.name,
      })),
  );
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
            source_stage_id: id,
            workflow_template_id: frozen.id,
            allowed_actions: JSON.stringify(stage.allowed_actions),
          })),
        );
      }
      await trx('workflow_instances')
        .where({ tenant_id: tenantId, workflow_template_id: template.id })
        .update({ workflow_template_id: frozen.id });
    }

    await trx('workflow_templates').where({ tenant_id: tenantId, id: template.id }).update({ updated_at: trx.fn.now() });
    return edit(trx, template);
  });
}

function parseSlaHours(slaHours) {
  if (slaHours === undefined || slaHours === null || slaHours === '') return null;
  const hours = Number(slaHours);
  if (!Number.isInteger(hours) || hours <= 0) {
    throw new AppError(400, 'slaHours must be a positive integer');
  }
  return hours;
}

// Checks what an administrator filled in for a stage; returns its columns.
async function parseStage(tenantId, input) {
  const { name, assigneeType, assigneeUserId, assigneeRoleId, assigneeGroupId, assigneeGroupLevel } = input;
  assertRequiredString(name, 'name');
  const actions = await validateStageAssignment(tenantId, input);
  return {
    name,
    assignee_type: assigneeType,
    assignee_user_id: assigneeType === 'user' ? assigneeUserId : null,
    assignee_role_id: assigneeType === 'role' ? assigneeRoleId : null,
    assignee_group_id: assigneeType === 'group' ? assigneeGroupId : null,
    // An empty level means everyone in the group.
    assignee_group_level: assigneeType === 'group' && assigneeGroupLevel ? Number(assigneeGroupLevel) : null,
    allowed_actions: JSON.stringify(actions),
    sla_hours: parseSlaHours(input.slaHours),
    consensus_type: parseConsensusType(input.consensusType),
    escalation_user_id: await parseEscalationUser(tenantId, input.escalationUserId),
    require_signature: input.requireSignature === true,
  };
}

async function assertIsLiveWorkflow(tenantId, workflowTemplateId) {
  assertUuid(workflowTemplateId, 'workflowTemplateId');
  const template = await db('workflow_templates')
    .where({ tenant_id: tenantId, id: workflowTemplateId, source_template_id: null })
    .first('id');
  if (!template) {
    throw new AppError(404, 'Workflow template not found');
  }
}

function assertStageOrder(stageOrder) {
  if (!Number.isInteger(stageOrder) || stageOrder < 1) {
    throw new AppError(400, 'stageOrder must be a positive integer');
  }
}

async function addWorkflowStage(tenantId, workflowTemplateId, input) {
  await assertIsLiveWorkflow(tenantId, workflowTemplateId);
  const { stageOrder } = input;
  assertStageOrder(stageOrder);
  const columns = await parseStage(tenantId, input);

  const position = { tenant_id: tenantId, workflow_template_id: workflowTemplateId, stage_order: stageOrder };
  if (await db('workflow_stages').where(position).first('id')) {
    throw new AppError(400, `stageOrder ${stageOrder} already exists on this workflow template`);
  }

  const [stage] = await editTemplateStages(tenantId, workflowTemplateId, (trx) =>
    trx('workflow_stages').insert({ ...position, ...columns }).returning('*'),
  );
  return stage;
}

// Updates an existing stage. Documents already running keep the stages they
// started with (see editTemplateStages); to move one of those to a different
// person, an admin reassigns it from All requests.
async function updateWorkflowStage(tenantId, workflowTemplateId, stageOrder, input) {
  await assertIsLiveWorkflow(tenantId, workflowTemplateId);
  assertStageOrder(stageOrder);
  const position = { tenant_id: tenantId, workflow_template_id: workflowTemplateId, stage_order: stageOrder };
  if (!(await db('workflow_stages').where(position).first('id'))) {
    throw new AppError(404, 'Stage not found');
  }

  const columns = await parseStage(tenantId, input);
  const [stage] = await editTemplateStages(tenantId, workflowTemplateId, (trx) =>
    trx('workflow_stages').where(position).update(columns).returning('*'),
  );
  return stage;
}

// Names the stage in the message: the administrator saves many at once.
async function parseStageOfList(tenantId, stage, index, questions) {
  try {
    return { ...(await parseStage(tenantId, stage)), conditions: parseConditions(stage.conditions, questions) };
  } catch (err) {
    if (!err.isAppError) throw err;
    const name = typeof stage.name === 'string' && stage.name.trim();
    const values = { number: index + 1, name, problem: err };
    throw new AppError(err.statusCode, name ? 'Stage {number} ({name}): {problem}' : 'Stage {number}: {problem}', values);
  }
}

// Saves the whole list in its order. A stage that comes with its id stays the
// same stage, whatever changed about it; stages that are left out are removed.
async function saveWorkflowStages(tenantId, workflowTemplateId, { stages, expectedUpdatedAt }) {
  await assertIsLiveWorkflow(tenantId, workflowTemplateId);
  if (!Array.isArray(stages) || stages.length === 0 || stages.length > MAX_STAGES) {
    throw new AppError(400, 'A workflow needs between 1 and {limit} stages', { limit: MAX_STAGES });
  }
  const questions = await listQuestions(tenantId, workflowTemplateId);
  const rows = [];
  for (const [index, stage] of stages.entries()) {
    rows.push({ id: stage?.id, columns: await parseStageOfList(tenantId, stage || {}, index, questions) });
  }

  await editTemplateStages(tenantId, workflowTemplateId, async (trx, template) => {
    if (expectedUpdatedAt && new Date(expectedUpdatedAt).getTime() !== template.updated_at.getTime()) {
      throw new AppError(409, 'Someone else changed this workflow since you opened it. Open it again to see the changes.');
    }
    const mine = () => trx('workflow_stages').where({ tenant_id: tenantId, workflow_template_id: workflowTemplateId });
    const existing = new Set((await mine().select('id')).map((row) => row.id));
    const kept = rows.filter((row) => existing.delete(row.id));
    await mine().whereIn('id', [...existing]).del();
    // Out of the way first: no two stages may have the same order, not even
    // while they change places.
    await mine().update({ stage_order: trx.raw('-stage_order') });
    for (const [index, row] of rows.entries()) {
      const columns = { ...row.columns, stage_order: index + 1 };
      if (kept.includes(row)) {
        await mine().where({ id: row.id }).update(columns);
      } else {
        await trx('workflow_stages').insert({ tenant_id: tenantId, workflow_template_id: workflowTemplateId, ...columns });
      }
    }
  });
  return getWorkflowTemplate(tenantId, workflowTemplateId);
}

module.exports = {
  createWorkflowTemplate,
  listWorkflowTemplates,
  getWorkflowTemplate,
  addWorkflowStage,
  updateWorkflowStage,
  saveWorkflowStages,
};
