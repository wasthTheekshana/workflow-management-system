const rateLimit = require('express-rate-limit');
const { sendError } = require('../i18n');

// Ten wrong passwords in 15 minutes for each person, so nobody can guess the
// password of a colleague who left the app open. Every place that asks for the
// password again counts together.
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

// asksForPassword(req) tells which requests carry a password to check.
const passwordLimit = (asksForPassword) => (req, res, next) =>
  asksForPassword(req) ? countWrongPasswords(req, res, next) : next();

module.exports = { passwordLimit };
