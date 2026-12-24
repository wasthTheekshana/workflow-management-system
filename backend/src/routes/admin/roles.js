const express = require('express');
const { authenticate } = require('../../middleware/auth');
const { requireAdmin } = require('../../middleware/requireAdmin');
const {
  listRoles,
  createRole,
  renameRole,
  getRoleWithMembers,
  deleteRole,
  addMember,
  removeMember,
} = require('../../services/roleService');

const router = express.Router();

router.use(authenticate, requireAdmin);

router.get('/', async (req, res, next) => {
  try {
    res.status(200).json(await listRoles(req.user.tenantId));
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    res.status(201).json(await createRole(req.user.tenantId, req.body.name));
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    res.status(200).json(await getRoleWithMembers(req.user.tenantId, req.params.id));
  } catch (err) {
    next(err);
  }
});

router.put('/:id', async (req, res, next) => {
  try {
    res.status(200).json(await renameRole(req.user.tenantId, req.params.id, req.body.name));
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    await deleteRole(req.user.tenantId, req.params.id);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

router.post('/:id/members', async (req, res, next) => {
  try {
    await addMember(req.user.tenantId, req.params.id, req.body.userId);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

router.delete('/:id/members/:userId', async (req, res, next) => {
  try {
    await removeMember(req.user.tenantId, req.params.id, req.params.userId, req.user.userId);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

module.exports = router;
