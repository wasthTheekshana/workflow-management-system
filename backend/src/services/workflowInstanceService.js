const db = require('../config/db');
const AppError = require('../utils/AppError');
const { assertUuid, assertRequiredString } = require('../utils/validation');
const { formatTicket } = require('../utils/ticket');
const { assertAllowedUpload } = require('../utils/fileValidation');
const { parseFormValues, answersStillAsked, assertHasDocument } = require('../utils/requestForm');
const { saveUploadedFile } = require('./fileStorageService');
const { notifyStage, notifyUser, notifyAssignee } = require('./notificationService');
const { listIdentities, findActingIdentity, findEditorIdentity } = require('./actingIdentityService');
const { getEligibleApprovers, isUserEligibleApprover } = require('./stageApproverService');
const { isParallel } = require('../utils/workflowAuthorization');
const { stageApplies } = require('../utils/stageConditions');
const { listVisibleUsers, listVisibleGroups } = require('./visibilityService');
const { enterStage } = require('./workingHoursService');
const { saveOpenEdits, forgetSessions } = require('./editSessionService');
const { prepareSignature, recordSignature, voidSignatures } = require('./signatureService');

const ADHOC_ASSIGNEE_TYPES = ['user', 'group'];
const ADHOC_DEFAULT_ALLOWED_ACTIONS = ['forward', 'send_back', 'reject'];
const OWN_DOCUMENT_CONTENT_FORMATS = ['docx', 'richtext'];
const OWN_DOCUMENT_MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

async function createAdhocWorkflowTemplate(trx, tenantId, userId, isAdmin, documentType, stages) {
  if (!Array.isArray(stages) || stages.length === 0) {
    throw new AppError(400, 'stages must be a non-empty array for an ad-hoc document type');
  }

  const visibleUsers = await listVisibleUsers(tenantId, userId, isAdmin);
  const visibleUserIds = new Set(visibleUsers.map((u) => u.id));
  const visibleGroups = await listVisibleGroups(tenantId, userId, isAdmin);
  const visibleGroupIds = new Set(visibleGroups.map((g) => g.id));

  const validatedStages = [];
  for (const rawStage of stages) {
    const stage = rawStage || {};
    assertRequiredString(stage.name, 'stages[].name');
    if (!ADHOC_ASSIGNEE_TYPES.includes(stage.assigneeType)) {
      throw new AppError(400, `stages[].assigneeType must be one of: ${ADHOC_ASSIGNEE_TYPES.join(', ')}`);
    }
    assertUuid(stage.assigneeId, 'stages[].assigneeId');
    const visibleIds = stage.assigneeType === 'user' ? visibleUserIds : visibleGroupIds;
    if (!visibleIds.has(stage.assigneeId)) {
      throw new AppError(400, `stages[].assigneeId is not visible to you (${stage.assigneeType})`);
    }
    let assigneeGroupLevel = null;
    if (
      stage.assigneeType === 'group' &&
      stage.assigneeGroupLevel !== undefined &&
      stage.assigneeGroupLevel !== null &&
      stage.assigneeGroupLevel !== ''
    ) {
      const lvl = Number(stage.assigneeGroupLevel);
      if (!Number.isInteger(lvl) || lvl < 1) {
        throw new AppError(400, 'stages[].assigneeGroupLevel must be a positive integer');
      }
      assigneeGroupLevel = lvl;
    }

    let slaHours = null;
    if (stage.slaHours !== undefined && stage.slaHours !== null && stage.slaHours !== '') {
      const num = Number(stage.slaHours);
      if (!Number.isInteger(num) || num <= 0) {
        throw new AppError(400, 'stages[].slaHours must be a positive integer');
      }
      slaHours = num;
    }

    let consensusType = 'single';
    if (stage.consensusType !== undefined && stage.consensusType !== null && stage.consensusType !== '') {
      if (!['single', 'all', 'any'].includes(stage.consensusType)) {
        throw new AppError(400, 'stages[].consensusType must be one of: single, all, any');
      }
      consensusType = stage.consensusType;
    }

    validatedStages.push({
      name: stage.name.trim(),
      assigneeType: stage.assigneeType,
      assigneeId: stage.assigneeId,
      assigneeGroupLevel,
      slaHours,
      consensusType,
      requireSignature: stage.requireSignature === true,
    });
  }

  const [workflowTemplate] = await trx('workflow_templates')
    .insert({
      tenant_id: tenantId,
      name: `${documentType.name} (ad-hoc, started ${new Date().toISOString()})`,
      is_adhoc: true,
    })
    .returning('*');

  await trx('workflow_stages').insert(
    validatedStages.map((stage, index) => ({
      tenant_id: tenantId,
      workflow_template_id: workflowTemplate.id,
      stage_order: index + 1,
      name: stage.name,
      assignee_type: stage.assigneeType,
      assignee_user_id: stage.assigneeType === 'user' ? stage.assigneeId : null,
      assignee_group_id: stage.assigneeType === 'group' ? stage.assigneeId : null,
      assignee_group_level: stage.assigneeType === 'group' ? stage.assigneeGroupLevel : null,
      allowed_actions: JSON.stringify(ADHOC_DEFAULT_ALLOWED_ACTIONS),
      sla_hours: stage.slaHours,
      consensus_type: stage.consensusType,
      require_signature: stage.requireSignature,
    })),
  );

  return workflowTemplate.id;
}

async function getInstanceDetail(tenantId, instanceId, conn = db, { lock = false } = {}) {
  assertUuid(instanceId, 'instanceId');
  const instanceQuery = conn('workflow_instances').where({ tenant_id: tenantId, id: instanceId }).first();
  const instance = await (lock ? instanceQuery.forUpdate() : instanceQuery);
  if (!instance) {
    throw new AppError(404, 'Workflow instance not found');
  }

  const documentType = await conn('document_types')
    .where({ tenant_id: tenantId, id: instance.document_type_id })
    .first();

  // A request that is only a form has no document, so no format either.
  const templateFile = documentType.template_file_id
    ? await conn('template_files').where({ tenant_id: tenantId, id: documentType.template_file_id }).first()
    : null;
  documentType.content_format = templateFile ? templateFile.content_format : null;

  const stage = await conn('workflow_stages')
    .where({
      tenant_id: tenantId,
      workflow_template_id: instance.workflow_template_id,
      stage_order: instance.current_stage_order,
    })
    .first();

  return { instance, documentType, stage };
}

// Runs a state change with the instance row locked, so two people acting at
// the same moment are handled one after the other, and everything the action
// writes is saved together or not at all. Queries inside `work` must use
// `trx`: taking a second pooled connection while holding the lock can deadlock.
function withLockedInstance(tenantId, instanceId, work) {
  return db.transaction(async (trx) => work(trx, await getInstanceDetail(tenantId, instanceId, trx, { lock: true })));
}

// The client says which stage its user was looking at, so a double-click or a
// stale page cannot decide a stage they have not seen.
function assertExpectedStage(instance, expectedStageOrder) {
  if (expectedStageOrder !== undefined && expectedStageOrder !== null && Number(expectedStageOrder) !== instance.current_stage_order) {
    throw new AppError(409, 'This document has moved to another stage. Refresh the page and check it again.');
  }
}

// Versions the person added themselves (including online edits saved a moment
// ago) are known to them; anyone else's must be looked at before deciding.
async function assertHasSeenLatestVersion(trx, instance, userId, expectedVersionNumber) {
  if (expectedVersionNumber === undefined || expectedVersionNumber === null) return;
  const unseen = await trx('instance_versions')
    .where({ tenant_id: instance.tenant_id, workflow_instance_id: instance.id })
    .where('version_number', '>', Number(expectedVersionNumber) || 0)
    .whereNot('uploaded_by', userId)
    .first();
  if (unseen) {
    throw new AppError(409, 'Someone else has changed this document since you opened it. Check the new version before you decide.');
  }
}

async function getStageApprovals(tenantId, instanceId, stageOrder) {
  const { instance } = await getInstanceDetail(tenantId, instanceId);
  const targetStageOrder = stageOrder !== undefined && stageOrder !== null ? Number(stageOrder) : instance.current_stage_order;

  const stage = await db('workflow_stages')
    .where({ tenant_id: tenantId, workflow_template_id: instance.workflow_template_id, stage_order: targetStageOrder })
    .first();

  const approvals = await db('instance_stage_approvals')
    .join('users', function () {
      this.on('users.id', '=', 'instance_stage_approvals.user_id')
        .andOn('users.tenant_id', '=', 'instance_stage_approvals.tenant_id');
    })
    .leftJoin('users as acted_by', 'acted_by.id', 'instance_stage_approvals.acted_by_id')
    .where({
      'instance_stage_approvals.tenant_id': tenantId,
      'instance_stage_approvals.workflow_instance_id': instanceId,
      'instance_stage_approvals.stage_order': targetStageOrder,
    })
    .select(
      'instance_stage_approvals.id',
      'instance_stage_approvals.user_id',
      'users.email as user_email',
      'acted_by.email as acted_by_email',
      'instance_stage_approvals.decision',
      'instance_stage_approvals.comment',
      'instance_stage_approvals.created_at',
    )
    .orderBy('instance_stage_approvals.created_at', 'asc');

  const isCurrentStage = targetStageOrder === instance.current_stage_order;
  const eligibleApprovers = await getEligibleApprovers(tenantId, stage, db, isCurrentStage ? instance : null);
  const consensusType = stage ? stage.consensus_type || 'single' : 'single';

  const approvalMap = new Map(approvals.map((a) => [a.user_id, a]));
  const approversStatus = eligibleApprovers.map((ea) => {
    const app = approvalMap.get(ea.id);
    return {
      id: ea.id,
      email: ea.email,
      level: ea.level,
      hasApproved: Boolean(app && app.decision === 'approved'),
      actedByEmail: app ? app.acted_by_email : null,
      decision: app ? app.decision : null,
      comment: app ? app.comment : null,
      approvedAt: app ? app.created_at : null,
    };
  });

  const approvedCount = approversStatus.filter((a) => a.hasApproved).length;
  const totalRequired = consensusType === 'any' ? 1 : Math.max(1, eligibleApprovers.length);
  const consensusReached = consensusType === 'any' ? approvedCount >= 1 : approvedCount >= totalRequired;

  return {
    stageOrder: targetStageOrder,
    stageName: stage ? stage.name : `Stage ${targetStageOrder}`,
    consensusType,
    totalRequired,
    approvedCount,
    consensusReached,
    approvals,
    eligibleApprovers: approversStatus,
  };
}

// The first stage after `order` that applies to the answers of `request`, and
// the ones in between that do not. No stage: there is nothing left to approve.
async function findNextStage(trx, tenantId, workflowTemplateId, request, order) {
  const stages = await trx('workflow_stages')
    .where({ tenant_id: tenantId, workflow_template_id: workflowTemplateId })
    .where('stage_order', '>', order)
    .orderBy('stage_order');
  const position = stages.findIndex((stage) => stageApplies(stage, request));
  return position === -1
    ? { stage: null, skipped: stages }
    : { stage: stages[position], skipped: stages.slice(0, position) };
}

async function findFirstStage(trx, tenantId, workflowTemplateId, request) {
  const first = await findNextStage(trx, tenantId, workflowTemplateId, request, 0);
  if (!first.stage) {
    throw new AppError(
      400,
      first.skipped.length > 0
        ? 'No approval stage applies to these answers. Ask an administrator to check the workflow.'
        : 'The linked workflow template has no stages configured yet',
    );
  }
  return first;
}

async function recordSkippedStages(trx, instance, skipped, actorId) {
  for (const stage of skipped) {
    await trx('stage_actions').insert({
      tenant_id: instance.tenant_id,
      workflow_instance_id: instance.id,
      action_type: 'stage_skipped',
      from_stage_order: stage.stage_order,
      to_stage_order: null,
      actor_id: actorId,
      comment: stage.name,
      // now() would be the same for everything in this transaction.
      created_at: trx.raw('clock_timestamp()'),
    });
  }
}

async function startInstance(tenantId, userId, isAdmin, documentTypeId, stages, formValues) {
  assertUuid(documentTypeId, 'documentTypeId');
  const documentType = await db('document_types').where({ tenant_id: tenantId, id: documentTypeId }).first();
  if (!documentType) {
    throw new AppError(400, 'documentTypeId does not belong to this tenant');
  }
  if (documentType.is_adhoc) {
    throw new AppError(400, 'This document type is one-off and cannot be reused to start another instance');
  }

  let templateVersionId = null;
  if (documentType.template_file_id) {
    const latestTemplateVersion = await db('template_file_versions')
      .where({ tenant_id: tenantId, template_file_id: documentType.template_file_id })
      .orderBy('version_number', 'desc')
      .first();
    if (!latestTemplateVersion) {
      throw new AppError(400, 'The linked template file has no uploaded versions yet');
    }
    templateVersionId = latestTemplateVersion.id;
  } else if (documentType.form_fields.length === 0) {
    throw new AppError(400, 'This form has no questions yet. Ask an administrator to add them.');
  }
  const answers = parseFormValues(documentType.form_fields, formValues);

  if (documentType.workflow_mode !== 'adhoc' && stages !== undefined) {
    throw new AppError(400, 'stages must not be provided for a predefined-workflow document type');
  }

  const { instance, firstStage } = await db.transaction(async (trx) => {
    let workflowTemplateId;
    if (documentType.workflow_mode === 'adhoc') {
      workflowTemplateId = await createAdhocWorkflowTemplate(trx, tenantId, userId, isAdmin, documentType, stages);
    } else {
      workflowTemplateId = documentType.workflow_template_id;
      // Waits for a workflow edit in progress, so the instance starts wholly
      // under the old stages or wholly under the new ones.
      await trx('workflow_templates').where({ tenant_id: tenantId, id: workflowTemplateId }).forShare().first();
    }

    const request = { form_fields: documentType.form_fields, form_values: answers };
    const { stage, skipped } = await findFirstStage(trx, tenantId, workflowTemplateId, request);

    const [insertedInstance] = await trx('workflow_instances')
      .insert({
        tenant_id: tenantId,
        document_type_id: documentTypeId,
        template_file_version_id: templateVersionId,
        form_fields: JSON.stringify(documentType.form_fields),
        form_values: JSON.stringify(answers),
        workflow_template_id: workflowTemplateId,
        current_stage_order: stage.stage_order,
        status: 'in_progress',
        created_by: userId,
        ...(await enterStage(tenantId, stage, trx)),
      })
      .returning('*');
    await recordSkippedStages(trx, insertedInstance, skipped, userId);

    return { instance: insertedInstance, firstStage: stage };
  });

  await notifyStage(tenantId, instance.id, 'assigned', firstStage, {
    documentTypeName: documentType.name,
    stageName: firstStage.name,
  });

  return instance;
}

async function startInstanceFromOwnDocument(tenantId, userId, isAdmin, { name, contentFormat, file, content, stages }) {
  assertRequiredString(name, 'name');
  if (!OWN_DOCUMENT_CONTENT_FORMATS.includes(contentFormat)) {
    throw new AppError(400, `contentFormat must be one of: ${OWN_DOCUMENT_CONTENT_FORMATS.join(', ')}`);
  }

  if (contentFormat === 'docx') {
    if (!file) {
      throw new AppError(400, 'file is required when contentFormat is "docx"');
    }
    assertAllowedUpload(file, ['docx'], OWN_DOCUMENT_MAX_UPLOAD_BYTES);
  } else if (typeof content !== 'object' || content === null) {
    throw new AppError(400, 'content must be a JSON object when contentFormat is "richtext"');
  }

  // File I/O happens before the transaction opens: the filesystem write is not
  // transactional, so keeping it outside makes the ordering explicit and matches
  // how addTemplateFileVersion/addInstanceVersion already work in this codebase.
  const versionFields =
    contentFormat === 'docx'
      ? { file_path: await saveUploadedFile(tenantId, file.buffer, file.originalname.split('.').pop().toLowerCase()) }
      : { content: JSON.stringify(content) };

  const { instance, firstStage } = await db.transaction(async (trx) => {
    const [templateFile] = await trx('template_files')
      .insert({ tenant_id: tenantId, name, content_format: contentFormat, is_adhoc: true })
      .returning('*');

    const [templateFileVersion] = await trx('template_file_versions')
      .insert({
        tenant_id: tenantId,
        template_file_id: templateFile.id,
        version_number: 1,
        uploaded_by: userId,
        ...versionFields,
      })
      .returning('*');

    const [documentType] = await trx('document_types')
      .insert({
        tenant_id: tenantId,
        name,
        template_file_id: templateFile.id,
        workflow_mode: 'adhoc',
        workflow_template_id: null,
        is_adhoc: true,
        allowed_extensions: JSON.stringify(['docx']),
        max_upload_size_bytes: OWN_DOCUMENT_MAX_UPLOAD_BYTES,
      })
      .returning('*');

    const workflowTemplateId = await createAdhocWorkflowTemplate(trx, tenantId, userId, isAdmin, { name }, stages);

    const stage = await trx('workflow_stages')
      .where({ tenant_id: tenantId, workflow_template_id: workflowTemplateId, stage_order: 1 })
      .first();
    if (!stage) {
      throw new AppError(400, 'The ad-hoc workflow template has no stages configured yet');
    }

    const [insertedInstance] = await trx('workflow_instances')
      .insert({
        tenant_id: tenantId,
        document_type_id: documentType.id,
        template_file_version_id: templateFileVersion.id,
        workflow_template_id: workflowTemplateId,
        current_stage_order: 1,
        status: 'in_progress',
        created_by: userId,
        ...(await enterStage(tenantId, stage, trx)),
      })
      .returning('*');

    return { instance: insertedInstance, firstStage: stage };
  });

  await notifyStage(tenantId, instance.id, 'assigned', firstStage, {
    documentTypeName: name,
    stageName: firstStage.name,
  });

  return instance;
}

// What the audit log records next to the person who really acted.
function onBehalfOf(identity, actorId) {
  return identity === actorId ? null : identity;
}

async function claimInstance(tenantId, userId, instanceId) {
  return withLockedInstance(tenantId, instanceId, async (trx, { instance, stage }) => {
    if (instance.status !== 'in_progress') {
      throw new AppError(400, 'Only in-progress instances can be claimed');
    }
    if (stage.assignee_type !== 'role' && stage.assignee_type !== 'group') {
      throw new AppError(400, 'The current stage is not role- or group-assigned; claiming does not apply');
    }
    if (stage.consensus_type === 'all') {
      throw new AppError(
        400,
        'This stage uses parallel AND consensus; claiming is not required - approvers can review and approve directly',
      );
    }
    if (instance.claimed_by) {
      throw new AppError(400, 'This instance has already been claimed');
    }
    // Work claimed as someone's cover is theirs, so it stays with them after.
    const isEligible = (id) => isUserEligibleApprover(instance, stage, id, trx);
    const claimFor = (await findActingIdentity(instance, userId, isEligible, trx)) || userId;
    // Held until the claim is saved, so that removing or deactivating this
    // person at the same moment either comes first or finds the claim.
    const claimant = await trx('users').where({ tenant_id: tenantId, id: claimFor }).forShare().first('is_active');
    if (!claimant || !claimant.is_active) {
      throw new AppError(403, 'This user has been deactivated');
    }
    const memberships = stage.assignee_type === 'role' ? 'user_roles' : 'user_groups';
    await trx(memberships).where({ tenant_id: tenantId, user_id: claimFor }).forShare().select('user_id');
    if (!(await isEligible(claimFor))) {
      if (stage.assignee_type === 'role') {
        throw new AppError(403, 'You do not hold the role assigned to this stage');
      }
      throw new AppError(
        403,
        stage.assignee_group_level
          ? 'You are not a Level {level} member of the group assigned to this stage'
          : 'You are not a member of the group assigned to this stage',
        { level: stage.assignee_group_level },
      );
    }

    const [updated] = await trx('workflow_instances')
      .where({ tenant_id: tenantId, id: instanceId })
      .update({ claimed_by: claimFor })
      .returning('*');

    await trx('stage_actions').insert({
      tenant_id: tenantId,
      workflow_instance_id: instanceId,
      action_type: 'claim',
      from_stage_order: instance.current_stage_order,
      to_stage_order: instance.current_stage_order,
      actor_id: userId,
      on_behalf_of_id: onBehalfOf(claimFor, userId),
    });

    return updated;
  });
}

// For an admin taking a document away: the person losing it must not be able
// to prevent that with edits that will not save. The loss goes on record.
async function saveOpenEditsIfPossible(instance, adminId) {
  try {
    await saveOpenEdits(instance);
  } catch (err) {
    console.error('Continuing without the open online edits:', err.message);
    await db('stage_actions').insert({
      tenant_id: instance.tenant_id,
      workflow_instance_id: instance.id,
      action_type: 'online_edits_not_saved',
      from_stage_order: instance.current_stage_order,
      to_stage_order: instance.current_stage_order,
      actor_id: adminId,
      comment: 'Open online edits could not be saved before an administrator took the document over',
    });
  }
}

async function unclaimInstance(tenantId, userId, instanceId, isAdmin = false) {
  const { instance: current } = await getInstanceDetail(tenantId, instanceId);
  const isHolder = (id) => id === current.claimed_by;
  if (current.claimed_by && (await findActingIdentity(current, userId, isHolder))) {
    await saveOpenEdits(current);
  } else if (current.claimed_by && isAdmin) {
    await saveOpenEditsIfPossible(current, userId);
  }
  return withLockedInstance(tenantId, instanceId, async (trx, { instance, stage }) => {

    if (instance.status !== 'in_progress') {
      throw new AppError(400, 'Only in-progress instances can be unclaimed');
    }
    if (stage.assignee_type !== 'role' && stage.assignee_type !== 'group') {
      throw new AppError(400, 'The current stage is not role- or group-assigned; unclaiming does not apply');
    }
    if (!instance.claimed_by) {
      throw new AppError(400, 'This instance is not currently claimed');
    }
    const releasedFor = await findActingIdentity(instance, userId, (id) => id === instance.claimed_by, trx);
    if (!releasedFor && !isAdmin) {
      throw new AppError(403, 'You are not the claimant of this instance');
    }
    await forgetSessions(instance, trx);

    const [updated] = await trx('workflow_instances')
      .where({ tenant_id: tenantId, id: instanceId })
      .update({ claimed_by: null })
      .returning('*');

    await trx('stage_actions').insert({
      tenant_id: tenantId,
      workflow_instance_id: instanceId,
      action_type: 'unclaim',
      from_stage_order: instance.current_stage_order,
      to_stage_order: instance.current_stage_order,
      actor_id: userId,
      on_behalf_of_id: releasedFor ? onBehalfOf(releasedFor, userId) : null,
    });

    return updated;
  });
}

// Callers must hold the instance lock, so simultaneous saves get their own
// version numbers instead of colliding on the same one.
async function insertNextVersion(trx, tenantId, instanceId, uploadedBy, payload) {
  const latest = await trx('instance_versions')
    .where({ tenant_id: tenantId, workflow_instance_id: instanceId })
    .max('version_number as max')
    .first();

  const [version] = await trx('instance_versions')
    .insert({
      tenant_id: tenantId,
      workflow_instance_id: instanceId,
      version_number: (latest.max || 0) + 1,
      uploaded_by: uploadedBy,
      ...payload,
    })
    .returning('*');
  return version;
}

async function assertAcceptsVersionFrom(instance, stage, userId, conn = db) {
  if (instance.status !== 'in_progress') {
    throw new AppError(400, 'Only in-progress instances accept new versions');
  }
  if (!(await findEditorIdentity(stage, instance, userId, conn))) {
    throw new AppError(403, 'You are not authorized to act on this instance right now');
  }
}

async function addInstanceVersion(tenantId, userId, instanceId, file) {
  const { instance, documentType, stage } = await getInstanceDetail(tenantId, instanceId);
  await assertAcceptsVersionFrom(instance, stage, userId);
  assertHasDocument(instance);
  if (documentType.content_format !== 'docx') {
    throw new AppError(400, 'This instance does not accept file uploads; it is a rich-text document');
  }

  assertAllowedUpload(file, documentType.allowed_extensions, documentType.max_upload_size_bytes);
  const extension = file.originalname.split('.').pop().toLowerCase();
  // Online edits typed before the upload become the version below it.
  await saveOpenEdits(instance);
  // Stored before locking, so a slow upload never blocks other people; the
  // check is then repeated because the document may have moved on meanwhile.
  const relativePath = await saveUploadedFile(tenantId, file.buffer, extension);
  return withLockedInstance(tenantId, instanceId, async (trx, current) => {
    await assertAcceptsVersionFrom(current.instance, current.stage, userId, trx);
    return insertNextVersion(trx, tenantId, instanceId, userId, { file_path: relativePath });
  });
}

async function addInstanceContentVersion(tenantId, userId, instanceId, content) {
  return withLockedInstance(tenantId, instanceId, async (trx, { instance, documentType, stage }) => {
    await assertAcceptsVersionFrom(instance, stage, userId, trx);
    assertHasDocument(instance);
    if (documentType.content_format !== 'richtext') {
      throw new AppError(400, 'This instance is not a rich-text document');
    }
    if (typeof content !== 'object' || content === null) {
      throw new AppError(400, 'content must be a JSON object');
    }
    return insertNextVersion(trx, tenantId, instanceId, userId, { content: JSON.stringify(content) });
  });
}

async function getCurrentContent(tenantId, instanceId) {
  const { instance } = await getInstanceDetail(tenantId, instanceId);
  assertHasDocument(instance);

  const latestInstanceVersion = await db('instance_versions')
    .where({ tenant_id: tenantId, workflow_instance_id: instanceId })
    .orderBy('version_number', 'desc')
    .first();

  if (latestInstanceVersion) {
    return latestInstanceVersion.content;
  }

  const templateVersion = await db('template_file_versions')
    .where({ tenant_id: tenantId, id: instance.template_file_version_id })
    .first();
  return templateVersion.content;
}

async function getCurrentFileInfo(tenantId, instanceId) {
  const { instance } = await getInstanceDetail(tenantId, instanceId);
  assertHasDocument(instance);

  const latestInstanceVersion = await db('instance_versions')
    .where({ tenant_id: tenantId, workflow_instance_id: instanceId })
    .orderBy('version_number', 'desc')
    .first();

  if (latestInstanceVersion) {
    return { relativePath: latestInstanceVersion.file_path, versionLabel: `iv${latestInstanceVersion.version_number}` };
  }

  const templateVersion = await db('template_file_versions')
    .where({ tenant_id: tenantId, id: instance.template_file_version_id })
    .first();
  return { relativePath: templateVersion.file_path, versionLabel: `tv${templateVersion.version_number}` };
}

async function getCurrentFilePath(tenantId, instanceId) {
  const { relativePath } = await getCurrentFileInfo(tenantId, instanceId);
  return relativePath;
}

async function recordApproval(trx, instance, userId, approverId, comment) {
  const approval = { decision: 'approved', comment: comment || null, acted_by_id: onBehalfOf(approverId, userId) && userId };
  await trx('instance_stage_approvals')
    .insert({
      tenant_id: instance.tenant_id,
      workflow_instance_id: instance.id,
      stage_order: instance.current_stage_order,
      user_id: approverId,
      ...approval,
    })
    .onConflict(['tenant_id', 'workflow_instance_id', 'stage_order', 'user_id'])
    .merge({ ...approval, created_at: trx.fn.now() });
}

async function countConsensus(trx, instance, stage) {
  const approvals = await trx('instance_stage_approvals').where({
    tenant_id: instance.tenant_id,
    workflow_instance_id: instance.id,
    stage_order: instance.current_stage_order,
    decision: 'approved',
  });
  if (stage.consensus_type === 'any') {
    return { approvedCount: approvals.length, totalRequired: 1, reached: approvals.length >= 1 };
  }
  const eligibleApprovers = await getEligibleApprovers(instance.tenant_id, stage, trx, instance);
  const approvedUserIds = new Set(approvals.map((a) => a.user_id));
  const approvedCount = eligibleApprovers.filter((u) => approvedUserIds.has(u.id)).length;
  const totalRequired = Math.max(1, eligibleApprovers.length);
  return { approvedCount, totalRequired, reached: approvedCount >= totalRequired };
}

// Moves the instance to its next stage, or completes it after the last one.
async function advanceInstance(trx, { instance, documentType }, actorId, comment, onBehalfOfId = null) {
  const tenantId = instance.tenant_id;
  const { stage: nextStage, skipped } = await findNextStage(
    trx,
    tenantId,
    instance.workflow_template_id,
    instance,
    instance.current_stage_order,
  );

  const updates = nextStage
    ? {
        current_stage_order: nextStage.stage_order,
        claimed_by: null,
        ...(await enterStage(tenantId, nextStage, trx)),
      }
    : { status: 'completed', stage_due_at: null, finished_at: trx.fn.now() };

  const [updated] = await trx('workflow_instances')
    .where({ tenant_id: tenantId, id: instance.id })
    .update(updates)
    .returning('*');

  await trx('stage_actions').insert({
    tenant_id: tenantId,
    workflow_instance_id: instance.id,
    action_type: 'forward',
    from_stage_order: instance.current_stage_order,
    to_stage_order: nextStage ? nextStage.stage_order : instance.current_stage_order,
    actor_id: actorId,
    on_behalf_of_id: onBehalfOfId,
    comment: comment || null,
  });
  await recordSkippedStages(trx, instance, skipped, actorId);

  if (nextStage) {
    await notifyStage(
      tenantId,
      instance.id,
      'forwarded',
      nextStage,
      { documentTypeName: documentType.name, stageName: nextStage.name },
      trx,
    );
  } else {
    await notifyUser(tenantId, instance.id, 'completed', instance.created_by, { documentTypeName: documentType.name }, trx);
  }

  return updated;
}

// In whose name `userId` may decide the current stage, or null. Where several
// people decide, each person gets one say, for themselves or as cover: whoever
// has already approved is given the identity they used, not a further one.
async function findDecider(stage, instance, userId, conn = db) {
  if (!isParallel(stage)) {
    return findEditorIdentity(stage, instance, userId, conn);
  }

  const approvals = await conn('instance_stage_approvals').where({
    tenant_id: instance.tenant_id,
    workflow_instance_id: instance.id,
    stage_order: instance.current_stage_order,
    decision: 'approved',
  });
  const eligible = [];
  for (const id of await listIdentities(instance, userId, conn)) {
    if (await isUserEligibleApprover(instance, stage, id, conn)) eligible.push(id);
  }
  // Having approved gives no lasting right to decide: the leave may be over,
  // or the person no longer in the group.
  const own = approvals.find((approval) => (approval.acted_by_id || approval.user_id) === userId);
  if (own) return eligible.includes(own.user_id) ? own.user_id : null;
  return eligible.find((id) => !approvals.some((approval) => approval.user_id === id)) || eligible[0] || null;
}

// What `userId` can do with the document now, and the colleague on leave in
// whose name they would, or null.
async function describeAccess({ instance, stage }, userId) {
  if (instance.status !== 'in_progress') return { canDecide: false, canEdit: false, canClaim: false, actingFor: null };

  const decider = await findDecider(stage, instance, userId);
  const hasApproved =
    isParallel(stage) &&
    Boolean(
      await db('instance_stage_approvals')
        .where({ tenant_id: instance.tenant_id, workflow_instance_id: instance.id, stage_order: instance.current_stage_order })
        .where({ user_id: decider || userId, decision: 'approved' })
        .first('id'),
    );
  const isTeamStage = stage.assignee_type === 'role' || stage.assignee_type === 'group';
  const claimant =
    isTeamStage && !instance.claimed_by
      ? await findActingIdentity(instance, userId, (id) => isUserEligibleApprover(instance, stage, id))
      : null;
  const identity = decider || claimant;
  return {
    canDecide: Boolean(decider) && !hasApproved,
    canEdit: Boolean(await findEditorIdentity(stage, instance, userId)),
    canClaim: Boolean(claimant) && stage.consensus_type !== 'all',
    actingFor:
      identity && identity !== userId
        ? await db('users').where({ tenant_id: instance.tenant_id, id: identity }).first('id', 'email', 'full_name')
        : null,
  };
}

// Runs before the instance is locked, because the save itself needs the lock.
// The action then repeats its own checks once it holds it.
async function saveEditsBeforeDecision(tenantId, userId, instanceId) {
  const { instance, stage } = await getInstanceDetail(tenantId, instanceId);
  if (instance.status === 'in_progress' && (await findDecider(stage, instance, userId))) {
    await saveOpenEdits(instance);
  }
}

// `signing` is { password, image, origin }, for stages that must be signed.
async function forwardInstance(tenantId, userId, instanceId, comment, expectedStageOrder, expectedVersionNumber, signing) {
  const signature = await prepareSignature(tenantId, userId, signing, signing?.origin);
  await saveEditsBeforeDecision(tenantId, userId, instanceId);
  return withLockedInstance(tenantId, instanceId, async (trx, detail) => {
    const { instance, stage } = detail;
    if (instance.status !== 'in_progress') {
      throw new AppError(400, 'Only in-progress instances can be forwarded');
    }
    assertExpectedStage(instance, expectedStageOrder);
    await assertHasSeenLatestVersion(trx, instance, userId, expectedVersionNumber);
    if (!stage.allowed_actions.includes('forward')) {
      throw new AppError(400, 'The current stage does not allow forwarding');
    }

    const consensusType = stage.consensus_type || 'single';

    const decider = await findDecider(stage, instance, userId, trx);
    if (!decider) {
      throw new AppError(403, 'You are not authorized to act on this instance right now');
    }
    const onBehalfOfId = onBehalfOf(decider, userId);
    if (stage.require_signature && !signature) {
      throw new AppError(400, 'This stage needs your signature');
    }

    if (consensusType === 'single') {
      await recordApproval(trx, instance, userId, decider, comment);
      if (stage.require_signature) await recordSignature(trx, instance, stage, signature, onBehalfOfId);
    } else {
      const existingApproval = await trx('instance_stage_approvals')
        .where({
          tenant_id: tenantId,
          workflow_instance_id: instanceId,
          stage_order: instance.current_stage_order,
          user_id: decider,
          decision: 'approved',
        })
        .first();
      if (existingApproval) {
        throw new AppError(400, 'You have already submitted an approval for this stage');
      }

      await recordApproval(trx, instance, userId, decider, comment);
      if (stage.require_signature) await recordSignature(trx, instance, stage, signature, onBehalfOfId);
      await trx('stage_actions').insert({
        tenant_id: tenantId,
        workflow_instance_id: instanceId,
        action_type: 'approval_recorded',
        from_stage_order: instance.current_stage_order,
        to_stage_order: instance.current_stage_order,
        actor_id: userId,
        on_behalf_of_id: onBehalfOfId,
        comment: comment || null,
      });

      const { approvedCount, totalRequired, reached } = await countConsensus(trx, instance, stage);
      if (!reached) {
        return { ...instance, consensus: { type: consensusType, reached: false, approvedCount, totalRequired } };
      }
    }

    const updated = await advanceInstance(trx, detail, userId, comment, onBehalfOfId);
    return { ...updated, consensus: { type: consensusType, reached: true } };
  });
}

async function sendBackInstance(tenantId, userId, instanceId, comment, targetStageOrder, expectedStageOrder, expectedVersionNumber) {
  await saveEditsBeforeDecision(tenantId, userId, instanceId);
  return withLockedInstance(tenantId, instanceId, async (trx, { instance, documentType, stage }) => {

    if (instance.status !== 'in_progress') {
      throw new AppError(400, 'Only in-progress instances can be sent back');
    }
    assertExpectedStage(instance, expectedStageOrder);
    await assertHasSeenLatestVersion(trx, instance, userId, expectedVersionNumber);
    if (!stage.allowed_actions.includes('send_back')) {
      throw new AppError(400, 'The current stage does not allow sending back');
    }

    const decider = await findDecider(stage, instance, userId, trx);
    if (!decider) {
      throw new AppError(403, 'You are not authorized to act on this instance right now');
    }

    const earlierStages = (
      await trx('workflow_stages')
        .where({ tenant_id: tenantId, workflow_template_id: instance.workflow_template_id })
        .where('stage_order', '<', instance.current_stage_order)
        .orderBy('stage_order')
    ).filter((earlier) => stageApplies(earlier, instance));
    if (earlierStages.length === 0) {
      throw new AppError(400, 'Cannot send back from the first stage');
    }

    let targetStage = earlierStages.at(-1);
    if (targetStageOrder !== undefined && targetStageOrder !== null && targetStageOrder !== '') {
      targetStage = earlierStages.find((earlier) => earlier.stage_order === Number(targetStageOrder));
      if (!targetStage) {
        const orders = earlierStages.map((earlier) => earlier.stage_order).join(', ');
        throw new AppError(400, `targetStageOrder must be an integer: a stage this document has passed (${orders})`);
      }
    }
    const resolvedTargetStageOrder = targetStage.stage_order;

    // Clear stage approvals for stages being sent back to and after
    await trx('instance_stage_approvals')
      .where({ tenant_id: tenantId, workflow_instance_id: instanceId })
      .where('stage_order', '>=', resolvedTargetStageOrder)
      .del();
    await voidSignatures(trx, instance, resolvedTargetStageOrder);

    const [updated] = await trx('workflow_instances')
      .where({ tenant_id: tenantId, id: instanceId })
      .update({
        current_stage_order: resolvedTargetStageOrder,
        claimed_by: null,
        ...(await enterStage(tenantId, targetStage, trx)),
      })
      .returning('*');

    await trx('stage_actions').insert({
      tenant_id: tenantId,
      workflow_instance_id: instanceId,
      action_type: 'send_back',
      from_stage_order: instance.current_stage_order,
      to_stage_order: resolvedTargetStageOrder,
      actor_id: userId,
      on_behalf_of_id: onBehalfOf(decider, userId),
      comment: comment || null,
    });

    await notifyStage(tenantId, instanceId, 'sent_back', targetStage, {
      documentTypeName: documentType.name,
      stageName: targetStage.name,
    }, trx);

    return updated;
  });
}

async function rejectInstance(tenantId, userId, instanceId, comment, expectedStageOrder, expectedVersionNumber) {
  await saveEditsBeforeDecision(tenantId, userId, instanceId);
  return withLockedInstance(tenantId, instanceId, async (trx, { instance, documentType, stage }) => {

    if (instance.status !== 'in_progress') {
      throw new AppError(400, 'Only in-progress instances can be rejected');
    }
    assertExpectedStage(instance, expectedStageOrder);
    await assertHasSeenLatestVersion(trx, instance, userId, expectedVersionNumber);
    if (!stage.allowed_actions.includes('reject')) {
      throw new AppError(400, 'The current stage does not allow rejecting');
    }

    const decider = await findDecider(stage, instance, userId, trx);
    if (!decider) {
      throw new AppError(403, 'You are not authorized to act on this instance right now');
    }

    await trx('instance_stage_approvals')
      .insert({
        tenant_id: tenantId,
        workflow_instance_id: instanceId,
        stage_order: instance.current_stage_order,
        user_id: decider,
        acted_by_id: onBehalfOf(decider, userId) && userId,
        decision: 'rejected',
        comment: comment || null,
      })
      .onConflict(['tenant_id', 'workflow_instance_id', 'stage_order', 'user_id'])
      .merge({
        decision: 'rejected',
        acted_by_id: onBehalfOf(decider, userId) && userId,
        comment: comment || null,
        created_at: trx.fn.now(),
      });

    const [updated] = await trx('workflow_instances')
      .where({ tenant_id: tenantId, id: instanceId })
      .update({ status: 'rejected', stage_due_at: null, finished_at: trx.fn.now() })
      .returning('*');

    await trx('stage_actions').insert({
      tenant_id: tenantId,
      workflow_instance_id: instanceId,
      action_type: 'reject',
      from_stage_order: instance.current_stage_order,
      to_stage_order: null,
      actor_id: userId,
      on_behalf_of_id: onBehalfOf(decider, userId),
      comment: comment || null,
    });

    await notifyUser(tenantId, instanceId, 'rejected', instance.created_by, {
      documentTypeName: documentType.name,
      comment,
    }, trx);

    return updated;
  });
}

// The document this one replaces, and the one that replaced it.
async function findResubmissions(instance, conn = db) {
  const find = (where) => conn('workflow_instances').where({ tenant_id: instance.tenant_id, ...where }).first('id', 'ticket_number');
  return {
    resubmittedAs: (await find({ resubmitted_from_id: instance.id })) || null,
    resubmittedFrom: instance.resubmitted_from_id ? await find({ id: instance.resubmitted_from_id }) : null,
  };
}

// Without new answers, the ones given before are sent again.
async function resubmitInstance(tenantId, userId, instanceId, formValues) {
  const { newInstance, documentType, firstStage } = await withLockedInstance(tenantId, instanceId, async (trx, current) => {
    const { instance } = current;
    if (instance.status !== 'rejected' && instance.status !== 'cancelled') {
      throw new AppError(400, 'Only rejected or cancelled instances can be resubmitted');
    }
    if (instance.created_by !== userId) {
      throw new AppError(403, 'Only the original submitter can resubmit this instance');
    }
    const { resubmittedAs } = await findResubmissions(instance, trx);
    if (resubmittedAs) {
      throw new AppError(409, 'This has already been resubmitted as {ticket}. Open that one instead.', { ticket: formatTicket(resubmittedAs) });
    }

    // A frozen copy leads back to the live workflow: resubmitting starts over,
    // so it follows the rules as they are now.
    const usedTemplate = await trx('workflow_templates')
      .where({ tenant_id: tenantId, id: instance.workflow_template_id })
      .first();
    const workflowTemplateId = usedTemplate.source_template_id || usedTemplate.id;
    await trx('workflow_templates').where({ tenant_id: tenantId, id: workflowTemplateId }).forShare().first();

    const fields = current.documentType.form_fields;
    const answers = parseFormValues(fields, formValues === undefined ? answersStillAsked(fields, instance.form_values) : formValues);
    const request = { form_fields: fields, form_values: answers };
    const { stage, skipped } = await findFirstStage(trx, tenantId, workflowTemplateId, request);

    const [inserted] = await trx('workflow_instances')
      .insert({
        tenant_id: tenantId,
        document_type_id: instance.document_type_id,
        template_file_version_id: instance.template_file_version_id,
        form_fields: JSON.stringify(fields),
        form_values: JSON.stringify(answers),
        workflow_template_id: workflowTemplateId,
        current_stage_order: stage.stage_order,
        status: 'in_progress',
        created_by: userId,
        resubmitted_from_id: instance.id,
        ...(await enterStage(tenantId, stage, trx)),
      })
      .returning('*');
    await recordSkippedStages(trx, inserted, skipped, userId);

    const lastVersion = await trx('instance_versions')
      .where({ tenant_id: tenantId, workflow_instance_id: instance.id })
      .orderBy('version_number', 'desc')
      .first();

    if (lastVersion) {
      await trx('instance_versions').insert({
        tenant_id: tenantId,
        workflow_instance_id: inserted.id,
        version_number: 1,
        file_path: lastVersion.file_path,
        content: lastVersion.content === null ? null : JSON.stringify(lastVersion.content),
        uploaded_by: lastVersion.uploaded_by,
      });
    }

    return { newInstance: inserted, documentType: current.documentType, firstStage: stage };
  });

  await notifyStage(tenantId, newInstance.id, 'assigned', firstStage, {
    documentTypeName: documentType.name,
    stageName: firstStage.name,
  });

  return newInstance;
}

// Where several people decide, the target takes the place of `fromUserId`, or
// joins the approvers when nobody is replaced. Returns the changed columns.
async function handOverApproval(trx, instance, stage, fromUserId, targetUserId) {
  const approvers = await getEligibleApprovers(instance.tenant_id, stage, trx, instance);
  const isApprover = (id) => approvers.some((approver) => approver.id === id);
  if (fromUserId) {
    const hasApproved = await trx('instance_stage_approvals')
      .where({ tenant_id: instance.tenant_id, workflow_instance_id: instance.id, stage_order: instance.current_stage_order })
      .where({ user_id: fromUserId, decision: 'approved' })
      .first('id');
    if (!isApprover(fromUserId) || hasApproved) {
      throw new AppError(400, 'Only someone who still has to approve this stage can be replaced');
    }
    if (fromUserId === targetUserId) {
      throw new AppError(400, 'Choose a different person to take over');
    }
  } else if (isApprover(targetUserId)) {
    throw new AppError(400, 'This person is already an approver of this stage');
  }
  return {
    stage_handovers: JSON.stringify([...instance.stage_handovers, { from: fromUserId || null, to: targetUserId }]),
    // An earlier claim gives no say here, only the right to edit.
    claimed_by: instance.claimed_by === fromUserId ? null : instance.claimed_by,
  };
}

async function reassignInstance(tenantId, adminId, instanceId, targetUserId, comment, fromUserId) {
  await saveOpenEditsIfPossible((await getInstanceDetail(tenantId, instanceId)).instance, adminId);
  return withLockedInstance(tenantId, instanceId, async (trx, detail) => {
    const { instance, documentType, stage } = detail;

    if (instance.status !== 'in_progress') {
      throw new AppError(400, 'Only in-progress instances can be reassigned');
    }

    assertUuid(targetUserId, 'userId');
    const targetUser = await trx('users').where({ tenant_id: tenantId, id: targetUserId }).first();
    if (!targetUser) {
      throw new AppError(400, 'userId does not belong to this tenant');
    }
    if (!targetUser.is_active) {
      throw new AppError(400, 'This user has been deactivated');
    }
    if (fromUserId) assertUuid(fromUserId, 'fromUserId');

    const change = isParallel(stage)
      ? await handOverApproval(trx, instance, stage, fromUserId, targetUserId)
      : { claimed_by: targetUserId };
    const [updated] = await trx('workflow_instances')
      .where({ tenant_id: tenantId, id: instanceId })
      .update(change)
      .returning('*');
    if (updated.claimed_by !== instance.claimed_by) await forgetSessions(instance, trx);

    await trx('stage_actions').insert({
      tenant_id: tenantId,
      workflow_instance_id: instanceId,
      action_type: 'reassign',
      from_stage_order: instance.current_stage_order,
      to_stage_order: instance.current_stage_order,
      actor_id: adminId,
      comment: comment || null,
    });

    // Only people who have approved may be left once someone is replaced.
    if (stage.consensus_type === 'all' && (await countConsensus(trx, updated, stage)).reached) {
      return advanceInstance(trx, { ...detail, instance: updated }, adminId, 'All remaining approvers had approved after a reassignment');
    }

    await notifyAssignee(tenantId, instance, 'reassigned', targetUserId, {
      documentTypeName: documentType.name,
      stageName: stage.name,
    }, trx);

    return updated;
  });
}

async function cancelInstance(tenantId, userId, isAdmin, instanceId, comment) {
  return withLockedInstance(tenantId, instanceId, async (trx, { instance, documentType }) => {

    if (instance.status !== 'in_progress') {
      throw new AppError(400, 'Only in-progress instances can be cancelled');
    }

    if (instance.created_by !== userId && !isAdmin) {
      throw new AppError(403, 'Only the submitter or an admin can cancel this workflow');
    }

    const [updated] = await trx('workflow_instances')
      .where({ tenant_id: tenantId, id: instanceId })
      .update({
        status: 'cancelled',
        claimed_by: null,
        stage_due_at: null,
        finished_at: trx.fn.now(),
      })
      .returning('*');

    await trx('stage_actions').insert({
      tenant_id: tenantId,
      workflow_instance_id: instanceId,
      action_type: 'cancel',
      from_stage_order: instance.current_stage_order,
      to_stage_order: null,
      actor_id: userId,
      comment: comment || null,
    });

    if (isAdmin && instance.created_by !== userId) {
      await notifyUser(tenantId, instanceId, 'cancelled', instance.created_by, {
        documentTypeName: documentType.name,
        comment,
      }, trx);
    }

    return updated;
  });
}

async function releaseClaim(trx, instance, adminId, comment) {
  await forgetSessions(instance, trx);
  await trx('workflow_instances').where({ tenant_id: instance.tenant_id, id: instance.id }).update({ claimed_by: null });
  await trx('stage_actions').insert({
    tenant_id: instance.tenant_id,
    workflow_instance_id: instance.id,
    action_type: 'unclaim',
    from_stage_order: instance.current_stage_order,
    to_stage_order: instance.current_stage_order,
    actor_id: adminId,
    comment,
  });
}

// Keeps documents moving when someone leaves: what they had claimed returns
// to its pool, and everyone-must-approve stages stop waiting for them.
// Returns how many running documents only they could act on.
async function releaseWorkOfDeactivatedUser(tenantId, userId, adminId) {
  const running = await db('workflow_instances')
    .join('workflow_stages', function joinCurrentStage() {
      this.on('workflow_stages.tenant_id', '=', 'workflow_instances.tenant_id')
        .andOn('workflow_stages.workflow_template_id', '=', 'workflow_instances.workflow_template_id')
        .andOn('workflow_stages.stage_order', '=', 'workflow_instances.current_stage_order');
    })
    .where({ 'workflow_instances.tenant_id': tenantId, 'workflow_instances.status': 'in_progress' })
    .where((builder) => {
      builder
        .where('workflow_instances.claimed_by', userId)
        .orWhere('workflow_stages.assignee_user_id', userId)
        .orWhereIn('workflow_stages.assignee_role_id', db('user_roles').where({ user_id: userId }).select('role_id'))
        .orWhereIn('workflow_stages.assignee_group_id', db('user_groups').where({ user_id: userId }).select('group_id'))
        .orWhereRaw('workflow_instances.stage_handovers @> ?::jsonb', [JSON.stringify([{ to: userId }])]);
    })
    .select('workflow_instances.id');

  let blockedInstanceCount = 0;
  for (const { id } of running) {
    const blocked = await withLockedInstance(tenantId, id, async (trx, detail) => {
      const { instance, stage } = detail;
      if (instance.status !== 'in_progress') return false;

      if (instance.claimed_by === userId) {
        await releaseClaim(trx, instance, adminId, 'Released because the user was deactivated');
        instance.claimed_by = null;
      }

      if (stage.consensus_type === 'all' && (await countConsensus(trx, instance, stage)).reached) {
        await advanceInstance(trx, detail, adminId, 'All remaining approvers had approved when a user was deactivated');
        return false;
      }

      return !instance.claimed_by && (await getEligibleApprovers(tenantId, stage, trx, instance)).length === 0;
    });
    if (blocked) blockedInstanceCount += 1;
  }
  return blockedInstanceCount;
}

// Moves documents on when nobody who still had to approve is left in the role
// or group. `team` names it as a workflow_stages column.
async function advanceStagesOf(tenantId, team, adminId) {
  const waiting = await db('workflow_instances')
    .join('workflow_stages', function joinCurrentStage() {
      this.on('workflow_stages.tenant_id', '=', 'workflow_instances.tenant_id')
        .andOn('workflow_stages.workflow_template_id', '=', 'workflow_instances.workflow_template_id')
        .andOn('workflow_stages.stage_order', '=', 'workflow_instances.current_stage_order');
    })
    .where({ 'workflow_instances.tenant_id': tenantId, 'workflow_instances.status': 'in_progress' })
    .where({ 'workflow_stages.consensus_type': 'all', ...team })
    .select('workflow_instances.id');

  for (const { id } of waiting) {
    await withLockedInstance(tenantId, id, async (trx, detail) => {
      const { instance, stage } = detail;
      if (instance.status !== 'in_progress' || stage.consensus_type !== 'all') return;
      if ((await countConsensus(trx, instance, stage)).reached) {
        await advanceInstance(trx, detail, adminId, 'All remaining approvers had approved when someone left the team');
      }
    });
  }
}

async function settleAfterMembershipChange(tenantId, userId, team, adminId) {
  await releaseClaimsAfterMembershipChange(tenantId, userId, adminId);
  await advanceStagesOf(tenantId, team, adminId);
}

// Returns documents that someone claimed as a member of a role or group they
// no longer belong to. What an admin assigned to them in person stays theirs.
async function releaseClaimsAfterMembershipChange(tenantId, userId, adminId) {
  const claimed = await db('workflow_instances')
    .where({ tenant_id: tenantId, claimed_by: userId, status: 'in_progress' })
    .select('id');

  for (const { id } of claimed) {
    await withLockedInstance(tenantId, id, async (trx, { instance, stage }) => {
      if (instance.claimed_by !== userId || instance.status !== 'in_progress') return;
      if (await isUserEligibleApprover(instance, stage, userId, trx)) return;
      const lastHandover = await trx('stage_actions')
        .where({ tenant_id: tenantId, workflow_instance_id: id })
        .whereIn('action_type', ['claim', 'reassign'])
        .orderBy('created_at', 'desc')
        .first();
      if (!lastHandover || lastHandover.action_type !== 'claim') return;

      await releaseClaim(trx, instance, adminId, 'Released because the user no longer belongs to this stage');
    });
  }
}

module.exports = {
  describeAccess,
  findResubmissions,
  settleAfterMembershipChange,
  getInstanceDetail,
  withLockedInstance,
  insertNextVersion,
  startInstance,
  startInstanceFromOwnDocument,
  claimInstance,
  unclaimInstance,
  addInstanceVersion,
  addInstanceContentVersion,
  getCurrentContent,
  getCurrentFileInfo,
  getCurrentFilePath,
  forwardInstance,
  sendBackInstance,
  rejectInstance,
  resubmitInstance,
  reassignInstance,
  cancelInstance,
  getStageApprovals,
  releaseWorkOfDeactivatedUser,
};
