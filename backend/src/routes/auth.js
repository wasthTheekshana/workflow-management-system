const express = require('express');
const rateLimit = require('express-rate-limit');
const { sendError } = require('../i18n');
const { login, requestPasswordReset, resetPassword } = require('../services/authService');

const router = express.Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  // Only wrong passwords count: colleagues at one address sign in together.
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => sendError(req, res, 429, 'Too many login attempts, please try again later'),
});

const forgotPasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => sendError(req, res, 429, 'Too many password reset requests, please try again later'),
});

router.post('/login', loginLimiter, async (req, res, next) => {
  try {
    const { email, password } = req.body;
    // Anything but text would fail later, and only for an email that exists.
    if (!email || !password || typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ error: 'email and password are required' });
    }
    const result = await login(email, password);
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
})
router.post('/forgot-password', forgotPasswordLimiter, (req, res) => {
  const { email } = req.body;
  if (!email || typeof email !== 'string') {
    return res.status(400).json({ error: 'email is required' });
  }
  // Not awaited: an email with an account takes longer, and may fail where
  // another does not. The answer must not tell.
  requestPasswordReset(email).catch((err) => {
    console.error('Failed to prepare a password reset:', err.message);
  });
  return res.status(200).json({ message: 'If that email is registered, a reset link has been sent.' });
});

router.post('/reset-password', async (req, res, next) => {
  try {
    const { token, newPassword } = req.body;
    if (!token) {
      return res.status(400).json({ error: 'token is required' });
    }
    await resetPassword(token, newPassword);
    return res.status(200).json({ message: 'Password has been reset.' });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
