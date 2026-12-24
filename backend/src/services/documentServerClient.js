const jwt = require('jsonwebtoken');
const AppError = require('../utils/AppError');
const { validateEnv } = require('../config/env');

const COMMAND_TIMEOUT_MS = 5000;

// Answers of the Document Server's command service that callers act on.
const FORCE_SAVE = {
  STARTED: 0, // the file follows in a save callback
  NO_SESSION: 1,
  BUSY: 3, // seen right after an editor closes; ask again shortly
  NOTHING_NEW: 4, // nothing since the last forced save, which may still be under way
};

async function requestForceSave(documentKey, userdata) {
  const { onlyoffice } = validateEnv();
  const command = { c: 'forcesave', key: documentKey, userdata };
  const token = jwt.sign(command, onlyoffice.jwtSecret, { algorithm: 'HS256', expiresIn: '5m' });
  const response = await fetch(new URL('/coauthoring/CommandService.ashx', onlyoffice.internalUrl || onlyoffice.documentServerUrl), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...command, token }),
    signal: AbortSignal.timeout(COMMAND_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`Document Server command service answered HTTP ${response.status}`);
  }
  return (await response.json()).error;
}

function isTrustedDocumentServerHost(url) {
  const { onlyoffice } = validateEnv();
  let parsed;
  try {
    parsed = new URL(url);
  } catch (err) {
    return false;
  }
  // Compare hostname only, not the full host:port — the Document Server may
  // legitimately serve its saved-file URLs on a different internal port
  // than the one the browser uses to reach it. This still blocks the actual
  // SSRF target (an arbitrary attacker-chosen host), which is the property
  // that matters.
  const trustedHostnames = new Set(
    [onlyoffice.documentServerUrl, onlyoffice.callbackBaseUrl, onlyoffice.internalUrl]
      .filter(Boolean)
      .map((trusted) => new URL(trusted).hostname),
  );
  return trustedHostnames.has(parsed.hostname);
}

// Saved files are offered at the address the browser uses, which this server
// may not be able to open (for example "localhost" from inside a container).
function toReachableUrl(url) {
  const { onlyoffice } = validateEnv();
  if (!onlyoffice.internalUrl) return url;
  const { pathname, search } = new URL(url);
  // Set on the trusted address rather than resolved against it: a path that
  // starts with "//" would otherwise be read as another host.
  const reachable = new URL(onlyoffice.internalUrl);
  reachable.pathname = pathname;
  reachable.search = search;
  return reachable.href;
}

async function downloadSavedBuffer(url) {
  if (!isTrustedDocumentServerHost(url)) {
    throw new AppError(400, 'Refusing to download from an untrusted host');
  }
  // Never follow a redirect blindly — a trusted host that 3xx's elsewhere
  // (openly or via compromise) is exactly how a host allow-list gets
  // bypassed to reach an internal service or a cloud metadata endpoint.
  const response = await fetch(toReachableUrl(url), { redirect: 'manual' });
  if (response.status >= 300 && response.status < 400) {
    throw new AppError(502, 'Refusing to follow a redirect when downloading the saved document');
  }
  if (!response.ok) {
    throw new AppError(502, 'Failed to download saved document from the editor');
  }
  const arrayBuffer = await response.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

module.exports = { FORCE_SAVE, requestForceSave, downloadSavedBuffer };
