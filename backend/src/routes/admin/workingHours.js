const express = require('express');
const { authenticate } = require('../../middleware/auth');
const { requireAdmin } = require('../../middleware/requireAdmin');
const { saveWorkingHours } = require('../../services/workingHoursService');

const router = express.Router();

router.use(authenticate, requireAdmin);

router.put('/', async (req, res, next) => {
  try {
    res.status(200).json(await saveWorkingHours(req.user.tenantId, req.body));
  } catch (err) {
    next(err);
  }
});

module.exports = router;
