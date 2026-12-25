const express = require('express');
const { authenticate } = require('../middleware/auth');
const { getWorkingHours } = require('../services/workingHoursService');

const router = express.Router();

router.use(authenticate);

router.get('/', async (req, res, next) => {
  try {
    res.status(200).json(await getWorkingHours(req.user.tenantId));
  } catch (err) {
    next(err);
  }
});

module.exports = router;
