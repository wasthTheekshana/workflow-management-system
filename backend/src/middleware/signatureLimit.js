const rateLimit = require('express-rate-limit');
const { sendError } = require('../i18n');

// Ten wrong passwords in 15 minutes for each person, so nobody can guess the
// password of a colleague who left the app open.
const countWrongPasswords = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  keyGenerator: (req) => req.user.userId,
  skipSuccessfulRequests: true,
  requestWasSuccessful: (req, res) => !res.locals.isWrongPassword,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => sendError(req, res, 429, 'Too many wrong passwords. Wait 15 minutes and try again.'),
});

const signatureLimit = (req, res, next) => (req.body?.signature ? countWrongPasswords(req, res, next) : next());

module.exports = { signatureLimit };
