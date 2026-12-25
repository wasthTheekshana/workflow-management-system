// backend/src/routes/users.js
const express = require('express');
const { authenticate } = require('../middleware/auth');
const { listVisibleUsers } = require('../services/visibilityService');
const { getOwnProfile, updateOwnProfile } = require('../services/userService');
const { getOwnSignature, saveOwnSignature, removeOwnSignature } = require('../services/signatureService');
const { listOwnCovers, createCover, endCover } = require('../services/leaveCoverService');
const { passwordLimit } = require('../middleware/passwordLimit');

const router = express.Router();

router.use(authenticate);

router.get('/visible', async (req, res, next) => {
  try {
    res.status(200).json(await listVisibleUsers(req.user.tenantId, req.user.userId, req.user.isAdmin));
  } catch (err) {
    next(err);
  }
});

router.get('/me', async (req, res, next) => {
  try {
    res.status(200).json(await getOwnProfile(req.user.tenantId, req.user.userId));
  } catch (err) {
    next(err);
  }
});

router.patch('/me', passwordLimit((req) => req.body?.newPassword !== undefined), async (req, res, next) => {
  try {
    const user = await updateOwnProfile(req.user.tenantId, req.user.userId, {
      fullName: req.body.fullName,
      newPassword: req.body.newPassword,
      currentPassword: req.body.currentPassword,
      language: req.body.language,
    });
    res.status(200).json(user);
  } catch (err) {
    res.locals.isWrongPassword = err.isWrongPassword === true;
    next(err);
  }
});

router.get('/me/signature', async (req, res, next) => {
  try {
    res.status(200).json(await getOwnSignature(req.user.tenantId, req.user.userId));
  } catch (err) {
    next(err);
  }
});

router.put('/me/signature', async (req, res, next) => {
  try {
    res.status(200).json(await saveOwnSignature(req.user.tenantId, req.user.userId, req.body.image));
  } catch (err) {
    next(err);
  }
});

router.delete('/me/signature', async (req, res, next) => {
  try {
    await removeOwnSignature(req.user.tenantId, req.user.userId);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

router.get('/me/leave', async (req, res, next) => {
  try {
    res.status(200).json(await listOwnCovers(req.user.tenantId, req.user.userId));
  } catch (err) {
    next(err);
  }
});

router.post('/me/leave', async (req, res, next) => {
  try {
    const { delegateId, startsAt, endsAt, timeZone } = req.body;
    const input = { userId: req.user.userId, delegateId, startsAt, endsAt, timeZone };
    const cover = await createCover(req.user.tenantId, req.user, input);
    res.status(201).json(cover);
  } catch (err) {
    next(err);
  }
});

router.delete('/me/leave/:id', async (req, res, next) => {
  try {
    await endCover(req.user.tenantId, req.params.id, req.user.userId);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

module.exports = router;
