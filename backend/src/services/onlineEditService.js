const AppError = require('../utils/AppError');
const { assertAllowedUpload } = require('../utils/fileValidation');
const { saveUploadedFile } = require('./fileStorageService');
const { findEditorIdentity } = require('./actingIdentityService');
const { downloadSavedBuffer } = require('./documentServerClient');
const { notifyUser } = require('./notificationService');
const { getInstanceDetail, withLockedInstance, insertNextVersion } = require('./workflowInstanceService');
const {
  stageVisit,
  openSession,
  closeSession,
  recordSessionSaved,
  recordSessionSaveFailed,
  hasUndeliveredSave,
} = require('./editSessionService');

const MAX_EDITOR_SAVE_BYTES = 10 * 1024 * 1024;

const STATUS = {
  EDITING: 1,
  CLOSED_WITH_EDITS: 2,
  CLOSING_SAVE_FAILED: 3,
  CLOSED_WITHOUT_EDITS: 4,
  FORCED_SAVE: 6,
  FORCED_SAVE_FAILED: 7,
};

// An editor may stay open, or deliver its file, long after the decision. Its
// edits count only while the same stage is still in the same person's hands.
async function isStillEditor({ instance, stage }, { actor, visit }, conn) {
  return Boolean(
    instance.status === 'in_progress' &&
    actor.is_active &&
    // Tokens issued before stage visits existed carry none.
    (visit === undefined || visit === stageVisit(instance)) &&
    (await findEditorIdentity(stage, instance, actor.id, conn)),
  );
}

async function refuseLateEdit(trx, { instance, documentType }, { actor }) {
  await trx('stage_actions').insert({
    tenant_id: instance.tenant_id,
    workflow_instance_id: instance.id,
    action_type: 'late_edit_refused',
    from_stage_order: instance.current_stage_order,
    to_stage_order: instance.current_stage_order,
    actor_id: actor.id,
    comment: 'Online edits arrived after this person could no longer change the document, so they were not saved',
  });
  if (actor.is_active) {
    await notifyUser(instance.tenant_id, instance.id, 'late_edit_refused', actor.id, { documentTypeName: documentType.name }, trx);
  }
}

async function storeSavedFile(edit, url) {
  const { tenantId, instanceId, actor, documentKey, isClosing } = edit;
  const settleSession = isClosing ? closeSession : recordSessionSaved;

  // Runs `work` with the instance locked, unless the edit came too late.
  const ifNotTooLate = (work) =>
    withLockedInstance(tenantId, instanceId, async (trx, detail) => {
      if (await isStillEditor(detail, edit, trx)) return work(trx);
      await refuseLateEdit(trx, detail, edit);
      await settleSession(tenantId, instanceId, documentKey, trx);
      return false;
    });

  if (!(await ifNotTooLate(async () => true))) return;

  let filePath;
  try {
    const buffer = await downloadSavedBuffer(url);
    assertAllowedUpload({ originalname: 'edited.docx', size: buffer.length, buffer }, ['docx'], MAX_EDITOR_SAVE_BYTES);
    filePath = await saveUploadedFile(tenantId, buffer, 'docx');
  } catch (err) {
    await recordSessionSaveFailed(tenantId, instanceId, documentKey);
    throw err;
  }

  // Checked again: the document may have moved on during the download.
  await ifNotTooLate(async (trx) => {
    await insertNextVersion(trx, tenantId, instanceId, actor.id, { file_path: filePath });
    await settleSession(tenantId, instanceId, documentKey, trx);
  });
}

async function handleInstanceEditorEvent({ tenantId, instanceId, actor, visit }, { status, url, key: documentKey, notmodified }) {
  if (typeof documentKey !== 'string' || documentKey.length > 128) {
    throw new AppError(400, 'The callback does not name a document key');
  }
  const edit = { tenantId, instanceId, actor, visit, documentKey, isClosing: status === STATUS.CLOSED_WITH_EDITS };

  switch (status) {
    case STATUS.EDITING: {
      const detail = await getInstanceDetail(tenantId, instanceId);
      if (await isStillEditor(detail, edit)) await openSession(detail.instance, documentKey);
      break;
    }
    case STATUS.CLOSED_WITHOUT_EDITS:
      await closeSession(tenantId, instanceId, documentKey);
      break;
    case STATUS.CLOSING_SAVE_FAILED:
    case STATUS.FORCED_SAVE_FAILED:
      await recordSessionSaveFailed(tenantId, instanceId, documentKey);
      break;
    case STATUS.CLOSED_WITH_EDITS:
    case STATUS.FORCED_SAVE:
      // "Not modified" repeats the last forced save; storing it again would
      // only add a duplicate version, unless that save never arrived.
      if (notmodified && !(await hasUndeliveredSave(tenantId, instanceId, documentKey))) {
        await closeSession(tenantId, instanceId, documentKey);
      } else {
        await storeSavedFile(edit, url);
      }
      break;
    default:
  }
}

module.exports = { handleInstanceEditorEvent, MAX_EDITOR_SAVE_BYTES };
