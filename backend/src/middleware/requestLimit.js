const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const { validateEnv } = require('../config/env');
const { sendError } = require('../i18n');
const { verifyToken } = require('../utils/jwt');
const { verifyDownloadToken } = require('../utils/downloadToken');

const WINDOW_MS = 15 * 60 * 1000;
const LIMIT_PER_ADDRESS = 300;
// An open page asks for new notifications about 60 times in this window.
const LIMIT_PER_CALLER = 1000;

function signedInUser(req) {
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) return null;
  const { sub, tenant_id: tenantId } = verifyToken(token);
  return typeof sub === 'string' && sub && tenantId ? `user:${sub}` : null;
}

// The document server fetches and saves everybody's documents from one
// address, with links this app signed. People who can open a document hold its
// links too, so the address is part of the count: replaying a link from
// somewhere else must not use up what the document server needs.
function signedLink(req) {
  if (req.path === '/files/signed-download') {
    return `file:${req.ip}:${verifyDownloadToken(req.query.token).filePath}`;
  }
  if (req.path.startsWith('/files/callback/')) {
    const { purpose, resourceId } = jwt.verify(req.query.callbackToken, validateEnv().onlyoffice.jwtSecret, {
      algorithms: ['HS256'],
    });
    return purpose === 'onlyoffice-callback' ? `save:${req.ip}:${resourceId}` : null;
  }
  return null;
}

// Whoever proves who they are is counted on their own, because a whole office
// often shares one address. Only signatures are checked here, so a made-up
// token never earns an allowance; the routes still decide what is allowed.
function identifyCaller(req) {
  for (const identify of [signedLink, signedInUser]) {
    try {
      const caller = identify(req);
      if (caller) return caller;
    } catch (err) {
      // Not valid: counted by address like anyone unknown.
    }
  }
  return null;
}

const countRequests = rateLimit({
  windowMs: WINDOW_MS,
  limit: (req) => (req.caller ? LIMIT_PER_CALLER : LIMIT_PER_ADDRESS),
  keyGenerator: (req) => req.caller || `address:${req.ip}`,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => sendError(req, res, 429, 'Too many requests. Please wait a few minutes and try again.'),
});

const requestLimit = [
  (req, res, next) => {
    req.caller = identifyCaller(req);
    next();
  },
  countRequests,
];

module.exports = { requestLimit };
