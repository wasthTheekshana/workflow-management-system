const express = require('express');
const path = require('path');
const { sendStoredFile } = require('../services/fileStorageService');
const db = require('../config/db');
const { authenticate } = require('../middleware/auth');
const { upload } = require('../config/multerUpload');
const {
  startInstance,
  startInstanceFromOwnDocument,
  getInstanceDetail,
  describeAccess,
  findResubmissions,
  claimInstance,
  unclaimInstance,
  addInstanceVersion,
  addInstanceContentVersion,
  getCurrentContent,
  getCurrentFilePath,
  forwardInstance,
  sendBackInstance,
  rejectInstance,
  resubmitInstance,
  cancelInstance,
  getStageApprovals,
} = require('../services/workflowInstanceService');
const { listComments, addComment } = require('../services/commentService');
const {
  listAttachments,
  addAttachment,
  getAttachmentFile,
  deleteAttachment,
} = require('../services/attachmentService');
const { assertCanAccessInstance, assertCanAddFiles, isParticipant } = require('../services/instanceAccessService');
const { listMyTasks, getInstanceHistory } = require('../services/dashboardService');
const { searchInstances, exportInstances } = require('../services/instanceSearchService');
const { buildInstanceEditConfig } = require('../services/documentEditingService');
const { listInstanceVersions, compareInstanceVersions } = require('../services/documentDiffService');
const { stageApplies } = require('../utils/stageConditions');
const { translator, languageOf } = require('../i18n');
const { passwordLimit } = require('../middleware/passwordLimit');
const { listSignatures } = require('../services/signatureService');
const { createCertificate } = require('../services/certificateService');

const router = express.Router();

router.use(authenticate);

// Runs before every route containing :id, including ones added later, so no
// endpoint can forget to check that the caller may see this instance.
router.param('id', async (req, res, next, instanceId) => {
  try {
    await assertCanAccessInstance(req.user.tenantId, req.user.userId, req.user.isAdmin, instanceId);
    next();
  } catch (err) {
    next(err);
  }
});

router.get('/my-tasks', async (req, res, next) => {
  try {
    const tasks = await listMyTasks(req.user.tenantId, req.user.userId);
    res.status(200).json(tasks);
  } catch (err) {
    next(err);
  }
});

router.get('/search', async (req, res, next) => {
  try {
    res.status(200).json(await searchInstances(req.user, req.query));
  } catch (err) {
    next(err);
  }
});

router.get('/search/export', async (req, res, next) => {
  try {
    const file = await exportInstances(req.user, req.query, translator(languageOf(req)));
    res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.attachment('requests.xlsx');
    res.send(file);
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const instance = await startInstance(
      req.user.tenantId,
      req.user.userId,
      req.user.isAdmin,
      req.body.documentTypeId,
      req.body.stages,
      req.body.formValues,
    );
    res.status(201).json(instance);
  } catch (err) {
    next(err);
  }
});

router.post('/from-document', upload.single('file'), async (req, res, next) => {
  let stages;
  try {
    stages = req.body.stages ? JSON.parse(req.body.stages) : undefined;
  } catch {
    return res.status(400).json({ error: 'stages must be valid JSON' });
  }
  let content;
  try {
    content = req.body.content ? JSON.parse(req.body.content) : undefined;
  } catch {
    return res.status(400).json({ error: 'content must be valid JSON' });
  }

  try {
    const instance = await startInstanceFromOwnDocument(req.user.tenantId, req.user.userId, req.user.isAdmin, {
      name: req.body.name,
      contentFormat: req.body.contentFormat,
      file: req.file,
      content,
      stages,
    });
    res.status(201).json(instance);
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const { instance, stage, documentType } = await getInstanceDetail(req.user.tenantId, req.params.id);
    const workflowStages = await db('workflow_stages')
      .where({ tenant_id: req.user.tenantId, workflow_template_id: instance.workflow_template_id })
      .orderBy('stage_order', 'asc');
    const isOverdue = Boolean(
      instance.stage_due_at &&
      new Date(instance.stage_due_at) < new Date() &&
      instance.status === 'in_progress'
    );
    const stageApprovals = await getStageApprovals(
      req.user.tenantId,
      req.params.id,
      instance.current_stage_order,
    );
    res.status(200).json({
      ...instance,
      is_overdue: isOverdue,
      currentStage: stage,
      contentFormat: documentType.content_format,
      workflowStages: workflowStages.map((row) => ({ ...row, applies: stageApplies(row, instance) })),
      stageApprovals,
      ...(await describeAccess({ instance, stage }, req.user.userId)),
      ...(await findResubmissions(instance)),
      signatures: await listSignatures(instance),
      canAddFiles: await isParticipant(req.user.tenantId, instance, stage, req.user.userId, req.user.isAdmin),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/certificate', async (req, res, next) => {
  try {
    const { fileName, file } = await createCertificate(req.user.tenantId, req.params.id, {
      language: languageOf(req),
      timeZone: req.query.timeZone,
    });
    res.attachment(fileName).type('application/pdf').send(file);
  } catch (err) {
    next(err);
  }
});

router.get('/:id/stage-approvals', async (req, res, next) => {
  try {
    const approvals = await getStageApprovals(
      req.user.tenantId,
      req.params.id,
      req.query.stageOrder,
    );
    res.status(200).json(approvals);
  } catch (err) {
    next(err);
  }
});

router.post('/:id/claim', async (req, res, next) => {
  try {
    const instance = await claimInstance(req.user.tenantId, req.user.userId, req.params.id);
    res.status(200).json(instance);
  } catch (err) {
    next(err);
  }
});

router.post('/:id/unclaim', async (req, res, next) => {
  try {
    const instance = await unclaimInstance(req.user.tenantId, req.user.userId, req.params.id, req.user.isAdmin);
    res.status(200).json(instance);
  } catch (err) {
    next(err);
  }
});

router.post('/:id/cancel', async (req, res, next) => {
  try {
    const instance = await cancelInstance(
      req.user.tenantId,
      req.user.userId,
      req.user.isAdmin,
      req.params.id,
      req.body.comment,
    );
    res.status(200).json(instance);
  } catch (err) {
    next(err);
  }
});

router.post('/:id/versions', upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'file is required' });
    }
    const version = await addInstanceVersion(req.user.tenantId, req.user.userId, req.params.id, req.file);
    res.status(201).json(version);
  } catch (err) {
    next(err);
  }
});

router.get('/:id/current-file', async (req, res, next) => {
  try {
    const storageKey = await getCurrentFilePath(req.user.tenantId, req.params.id);
    await sendStoredFile(res, storageKey, path.basename(storageKey));
  } catch (err) {
    next(err);
  }
});

router.post('/:id/content-versions', async (req, res, next) => {
  try {
    const version = await addInstanceContentVersion(
      req.user.tenantId,
      req.user.userId,
      req.params.id,
      req.body.content,
    );
    res.status(201).json(version);
  } catch (err) {
    next(err);
  }
});

router.get('/:id/current-content', async (req, res, next) => {
  try {
    const content = await getCurrentContent(req.user.tenantId, req.params.id);
    res.status(200).json({ content });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/forward', passwordLimit((req) => req.body?.signature), async (req, res, next) => {
  try {
    const { comment, expectedStageOrder, expectedVersionNumber, signature } = req.body;
    const signing = signature ? { password: signature.password, image: signature.image, origin: { ip: req.ip, userAgent: req.get('user-agent') } } : null;
    const instance = await forwardInstance(req.user.tenantId, req.user.userId, req.params.id, comment, expectedStageOrder, expectedVersionNumber, signing);
    res.status(200).json(instance);
  } catch (err) {
    res.locals.isWrongPassword = err.isWrongPassword === true;
    next(err);
  }
});

router.post('/:id/send-back', async (req, res, next) => {
  try {
    const instance = await sendBackInstance(
      req.user.tenantId,
      req.user.userId,
      req.params.id,
      req.body.comment,
      req.body.targetStageOrder,
      req.body.expectedStageOrder,
      req.body.expectedVersionNumber,
    );
    res.status(200).json(instance);
  } catch (err) {
    next(err);
  }
});

router.post('/:id/reject', async (req, res, next) => {
  try {
    const instance = await rejectInstance(req.user.tenantId, req.user.userId, req.params.id, req.body.comment, req.body.expectedStageOrder, req.body.expectedVersionNumber);
    res.status(200).json(instance);
  } catch (err) {
    next(err);
  }
});

router.post('/:id/resubmit', async (req, res, next) => {
  try {
    const instance = await resubmitInstance(req.user.tenantId, req.user.userId, req.params.id, req.body.formValues);
    res.status(201).json(instance);
  } catch (err) {
    next(err);
  }
});

router.get('/:id/comments', async (req, res, next) => {
  try {
    const comments = await listComments(req.user.tenantId, req.user.userId, req.user.isAdmin, req.params.id);
    res.status(200).json(comments);
  } catch (err) {
    next(err);
  }
});

router.post('/:id/comments', async (req, res, next) => {
  try {
    const comment = await addComment(
      req.user.tenantId,
      req.user.userId,
      req.user.isAdmin,
      req.params.id,
      req.body.body,
    );
    res.status(201).json(comment);
  } catch (err) {
    next(err);
  }
});

router.get('/:id/attachments', async (req, res, next) => {
  try {
    const attachments = await listAttachments(req.user.tenantId, req.params.id);
    res.status(200).json(attachments);
  } catch (err) {
    next(err);
  }
});

router.post('/:id/attachments', upload.single('file'), async (req, res, next) => {
  try {
    await assertCanAddFiles(req.user.tenantId, req.user.userId, req.user.isAdmin, req.params.id);
    const attachment = await addAttachment(
      req.user.tenantId,
      req.user.userId,
      req.params.id,
      req.file,
    );
    res.status(201).json(attachment);
  } catch (err) {
    next(err);
  }
});

router.get('/:id/attachments/:attachmentId/download', async (req, res, next) => {
  try {
    const { attachment, storageKey } = await getAttachmentFile(
      req.user.tenantId,
      req.params.id,
      req.params.attachmentId,
    );
    await sendStoredFile(res, storageKey, attachment.file_name);
  } catch (err) {
    next(err);
  }
});

router.delete('/:id/attachments/:attachmentId', async (req, res, next) => {
  try {
    await deleteAttachment(
      req.user.tenantId,
      req.user.userId,
      req.user.isAdmin,
      req.params.id,
      req.params.attachmentId,
    );
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

router.get('/:id/history', async (req, res, next) => {
  try {
    const history = await getInstanceHistory(req.user.tenantId, req.params.id);
    res.status(200).json(history);
  } catch (err) {
    next(err);
  }
});

router.get('/:id/edit-config', async (req, res, next) => {
  try {
    const editConfig = await buildInstanceEditConfig(req.user.tenantId, req.params.id, req.user.userId);
    res.status(200).json(editConfig);
  } catch (err) {
    next(err);
  }
});

router.get('/:id/versions', async (req, res, next) => {
  try {
    const versions = await listInstanceVersions(req.user.tenantId, req.params.id);
    res.status(200).json(versions);
  } catch (err) {
    next(err);
  }
});

router.get('/:id/diff', async (req, res, next) => {
  try {
    const { fromVersion, toVersion } = req.query;
    const diff = await compareInstanceVersions(
      req.user.tenantId,
      req.params.id,
      fromVersion !== undefined ? Number(fromVersion) : undefined,
      toVersion !== undefined ? Number(toVersion) : undefined,
    );
    res.status(200).json(diff);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
