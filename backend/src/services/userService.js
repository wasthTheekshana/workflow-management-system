const bcrypt = require('bcryptjs');
const db = require('../config/db');
const AppError = require('../utils/AppError');
const { assertPassword } = require('../utils/password');
const { isLanguage } = require('../i18n');
const { assertUuid, assertRequiredString } = require('../utils/validation');
const { releaseWorkOfDeactivatedUser } = require('./workflowInstanceService');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;

async function listUsers(tenantId) {
  return db('users').where({ tenant_id: tenantId }).select('id', 'email', 'full_name', 'is_admin', 'is_active').orderBy('email');
}

async function createUser(tenantId, { email, password, fullName, isAdmin }) {
  assertRequiredString(email, 'email');
  if (!EMAIL_REGEX.test(email)) {
    throw new AppError(400, 'email must be a valid email address');
  }
  assertRequiredString(password, 'password');
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new AppError(400, 'The password must have at least {limit} characters', { limit: MIN_PASSWORD_LENGTH });
  }

  const passwordHash = await bcrypt.hash(password, 10);

  try {
    const [user] = await db('users')
      .insert({
        tenant_id: tenantId,
        email,
        password_hash: passwordHash,
        full_name: fullName || null,
        is_admin: Boolean(isAdmin),
      })
      .returning(['id', 'email', 'full_name', 'is_admin', 'is_active']);
    return user;
  } catch (err) {
    if (err.code === '23505') {
      throw new AppError(400, 'A user with that email already exists');
    }
    throw err;
  }
}

async function setUserActive(tenantId, adminId, userId, isActive) {
  assertUuid(userId, 'userId');
  if (typeof isActive !== 'boolean') {
    throw new AppError(400, 'isActive must be true or false');
  }
  if (userId === adminId && !isActive) {
    throw new AppError(400, 'You cannot deactivate your own account');
  }

  const [user] = await db('users')
    .where({ tenant_id: tenantId, id: userId })
    .update({ is_active: isActive })
    .returning(['id', 'email', 'full_name', 'is_admin', 'is_active']);
  if (!user) {
    throw new AppError(404, 'User not found');
  }

  const blockedInstanceCount = isActive ? 0 : await releaseWorkOfDeactivatedUser(tenantId, userId, adminId);
  return { ...user, blockedInstanceCount };
}

async function getOwnProfile(tenantId, userId) {
  const user = await db('users').where({ tenant_id: tenantId, id: userId }).first('email', 'full_name', 'language');
  return { email: user.email, fullName: user.full_name, language: user.language };
}

async function updateOwnProfile(tenantId, userId, { fullName, newPassword, currentPassword, language }) {
  if (fullName === undefined && newPassword === undefined && language === undefined) {
    throw new AppError(400, 'fullName, newPassword or language is required');
  }

  const updates = {};

  if (language !== undefined) {
    if (!isLanguage(language)) throw new AppError(400, 'language must be one of: en, si, ta');
    updates.language = language;
  }

  if (fullName !== undefined) {
    assertRequiredString(fullName, 'fullName');
    updates.full_name = fullName;
  }

  if (newPassword !== undefined) {
    if (typeof newPassword !== 'string' || newPassword.length < MIN_PASSWORD_LENGTH) {
      throw new AppError(400, 'The password must have at least {limit} characters', { limit: MIN_PASSWORD_LENGTH });
    }
    // The password also signs approvals, so an open screen must not be enough
    // to replace it.
    const own = await db('users').where({ tenant_id: tenantId, id: userId }).first('password_hash');
    await assertPassword(currentPassword, own.password_hash);
    updates.password_hash = await bcrypt.hash(newPassword, 10);
    // Invalidate any outstanding, unused password reset tokens for this user
    await db('password_reset_tokens').where({ tenant_id: tenantId, user_id: userId, used_at: null }).del();
  }

  const [user] = await db('users')
    .where({ tenant_id: tenantId, id: userId })
    .update(updates)
    .returning(['id', 'email', 'full_name', 'is_admin']);

  return user;
}

module.exports = { getOwnProfile, listUsers, createUser, setUserActive, updateOwnProfile, MIN_PASSWORD_LENGTH };
