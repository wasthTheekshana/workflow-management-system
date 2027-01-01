const crypto = require('crypto');
const db = require('../config/db');
const { signToken } = require('../utils/jwt');
const AppError = require('../utils/AppError');
const { hashPassword, passwordMatches } = require('../utils/password');
const { translator } = require('../i18n');
const { transporter, MAIL_FROM } = require('../config/mailer');
const { validateEnv } = require('../config/env');
const { MIN_PASSWORD_LENGTH } = require('./userService');

const RESET_TOKEN_TTL_MS = 60 * 60 * 1000;

async function login(email, password) {
  const user = await db('users').where({ email }).first();

  if (!(await passwordMatches(password, user?.password_hash))) {
    throw new AppError(401, 'Invalid email or password');
  }

  // Checked after the password, so only its owner learns the account's state.
  if (!user.is_active) {
    throw new AppError(401, 'This account has been deactivated. Contact your administrator.');
  }

  const token = signToken({
    sub: user.id,
    tenant_id: user.tenant_id,
    is_admin: user.is_admin,
  });

  return { token };
}

function hashToken(rawToken) {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

async function requestPasswordReset(email, sendMail = transporter.sendMail.bind(transporter)) {
  const user = await db('users').where({ email }).first();
  if (!user || !user.is_active) {
    return;
  }

  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS);

  await db('password_reset_tokens').where({ tenant_id: user.tenant_id, user_id: user.id, used_at: null }).del();
  await db('password_reset_tokens').insert({
    tenant_id: user.tenant_id,
    user_id: user.id,
    token_hash: tokenHash,
    expires_at: expiresAt,
  });

  const { frontendBaseUrl } = validateEnv();
  const resetLink = `${frontendBaseUrl}/reset-password?token=${rawToken}`;

  const t = translator(user.language);

  // Not awaited: a slow mail server must not hold up the caller.
  sendMail({
    from: MAIL_FROM,
    to: email,
    subject: t('Reset your password'),
    text: t('Use this link to reset your password (valid for 1 hour): {link}', { link: resetLink }),
  }).catch((err) => {
    console.error('Failed to send password reset email:', err.message);
  });
}

async function resetPassword(rawToken, newPassword) {
  if (typeof newPassword !== 'string' || newPassword.length < MIN_PASSWORD_LENGTH) {
    throw new AppError(400, 'The password must have at least {limit} characters', { limit: MIN_PASSWORD_LENGTH });
  }

  const tokenHash = hashToken(rawToken);
  const tokenRow = await db('password_reset_tokens')
    .where({ token_hash: tokenHash, used_at: null })
    .where('expires_at', '>', new Date())
    .first();

  if (!tokenRow) {
    throw new AppError(400, 'This reset link is invalid or has expired');
  }

  const passwordHash = await hashPassword(newPassword);

  await db.transaction(async (trx) => {
    await trx('users').where({ tenant_id: tokenRow.tenant_id, id: tokenRow.user_id }).update({ password_hash: passwordHash });
    await trx('password_reset_tokens').where({ id: tokenRow.id }).update({ used_at: trx.fn.now() });
  });
}

module.exports = { login, requestPasswordReset, resetPassword };
