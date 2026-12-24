const { verifyToken } = require('../utils/jwt');
const db = require('../config/db');
const AppError = require('../utils/AppError');

async function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');

  if (scheme !== 'Bearer' || !token) {
    return next(new AppError(401, 'Missing or invalid authorization header'));
  }

  let payload;
  try {
    payload = verifyToken(token);
    // Every other JWT this app issues (download tokens, etc.) is signed with
    // the same secret but carries a different shape — require the exact
    // claims a real session token has, so one token type can never be
    // replayed as another and silently produce an unscoped req.user.
    if (typeof payload.sub !== 'string' || !payload.sub || typeof payload.tenant_id !== 'string' || !payload.tenant_id) {
      throw new Error('Token is missing required session claims');
    }
  } catch (err) {
    return next(new AppError(401, 'Invalid or expired token'));
  }

  // The token alone stays valid until it expires; checking the account on
  // every request is what makes deactivating someone take effect at once.
  try {
    const user = await db('users')
      .where({ id: payload.sub, tenant_id: payload.tenant_id, is_active: true })
      .first('id');
    if (!user) {
      return next(new AppError(401, 'This account is no longer active'));
    }
  } catch (err) {
    return next(err);
  }

  req.user = {
    userId: payload.sub,
    tenantId: payload.tenant_id,
    isAdmin: !!payload.is_admin,
  };
  return next();
}

module.exports = { authenticate };
