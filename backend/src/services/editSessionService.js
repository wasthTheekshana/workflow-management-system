const crypto = require('crypto');
const db = require('../config/db');
const AppError = require('../utils/AppError');
const { validateEnv } = require('../config/env');
const { FORCE_SAVE, requestForceSave } = require('./documentServerClient');

const POLL_INTERVAL_MS = 200;
// As long as a save-callback token lives: an older session can no longer
// save anything, so waiting for it would only block the document.
const SESSION_LIFETIME = '4 hours';

// Names one stay at one stage. A document that is sent back and returns to
// the same stage gets a new value, so earlier editing sessions stay closed.
function stageVisit(instance) {
  const enteredAt = instance.stage_entered_at ? new Date(instance.stage_entered_at).getTime() : 0;
  return `${instance.current_stage_order}-${enteredAt}`;
}

function sessionQuery(tenantId, instanceId, documentKey, conn = db) {
  return conn('document_edit_sessions').where({
    tenant_id: tenantId,
    workflow_instance_id: instanceId,
    document_key: documentKey,
  });
}

async function openSession(instance, documentKey) {
  await db('document_edit_sessions')
    .insert({
      tenant_id: instance.tenant_id,
      workflow_instance_id: instance.id,
      document_key: documentKey,
      stage_visit: stageVisit(instance),
    })
    .onConflict(['tenant_id', 'workflow_instance_id', 'document_key'])
    .merge({ opened_at: db.fn.now() });
}

async function closeSession(tenantId, instanceId, documentKey, conn = db) {
  await sessionQuery(tenantId, instanceId, documentKey, conn).del();
}

// For when the document leaves the editor's hands: whoever has it next must
// not wait for edits that can no longer be saved.
async function forgetSessions(instance, conn) {
  await conn('document_edit_sessions').where({ tenant_id: instance.tenant_id, workflow_instance_id: instance.id }).del();
}

async function recordSessionSaved(tenantId, instanceId, documentKey, conn = db) {
  await sessionQuery(tenantId, instanceId, documentKey, conn).update({ pending_save_ref: null, save_failure: null });
}

async function recordSessionSaveFailed(tenantId, instanceId, documentKey) {
  await sessionQuery(tenantId, instanceId, documentKey).update({ pending_save_ref: null, save_failure: 'new' });
}

// True when a save the Document Server believes it delivered never reached us.
async function hasUndeliveredSave(tenantId, instanceId, documentKey) {
  const session = await sessionQuery(tenantId, instanceId, documentKey).first();
  return Boolean(session && (session.pending_save_ref || session.save_failure));
}

async function askForSave(session, ref) {
  try {
    return await requestForceSave(session.document_key, ref);
  } catch (err) {
    console.error('Could not ask the Document Server to save:', err.message);
    // After a timeout the save may well be under way, so it stays pending.
    if (err.name !== 'TimeoutError') {
      await db('document_edit_sessions').where({ id: session.id, pending_save_ref: ref }).update({ pending_save_ref: null });
    }
    throw new AppError(
      503,
      'The document editor is not responding, so the latest online edits could not be saved. Please try again in a moment.',
    );
  }
}

async function saveSession(sessionId, deadline) {
  const byId = () => db('document_edit_sessions').where({ id: sessionId });
  const ref = crypto.randomUUID();
  let started = false;

  while (Date.now() < deadline) {
    const session = await byId().first();
    // Gone means the editor closed and its last save, if any, is stored.
    if (!session) return;
    if (session.save_failure === 'new') {
      await byId().update({ save_failure: 'reported' });
      throw new AppError(
        409,
        'The latest online edits could not be saved and are not in this document. Check the document before you decide.',
      );
    }
    if (started && session.pending_save_ref !== ref) return;

    // Only one request at a time: while a save is under way the Document
    // Server answers "nothing new", which must not be read as "saved".
    if (!started && !session.pending_save_ref && (await byId().whereNull('pending_save_ref').update({ pending_save_ref: ref }))) {
      const answer = await askForSave(session, ref);
      if (answer === FORCE_SAVE.STARTED) {
        started = true;
      } else {
        await byId().where({ pending_save_ref: ref }).update({ pending_save_ref: null });
        if (answer === FORCE_SAVE.NOTHING_NEW) return;
        if (answer === FORCE_SAVE.NO_SESSION) {
          await byId().del();
          return;
        }
        if (answer !== FORCE_SAVE.BUSY) {
          console.error(`Document Server refused to save (error ${answer})`);
          throw new AppError(503, 'The document editor could not save the latest online edits. Please try again in a moment.');
        }
      }
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }

  throw new AppError(
    409,
    'The latest online edits are still being saved. Wait a moment and try again. If this keeps happening, close the document for a minute first.',
  );
}

// Call before anything that ends the current editor's turn. Returns once all
// edits typed so far are stored as a version, and throws if they are not.
// Must run outside a transaction: the save callback needs the instance lock.
async function saveOpenEdits(instance) {
  const sessions = await db('document_edit_sessions')
    .where({ tenant_id: instance.tenant_id, workflow_instance_id: instance.id, stage_visit: stageVisit(instance) })
    .where('opened_at', '>', db.raw(`now() - interval '${SESSION_LIFETIME}'`))
    .select('id');
  const deadline = Date.now() + validateEnv().onlyoffice.saveTimeoutMs;
  await Promise.all(sessions.map((session) => saveSession(session.id, deadline)));
}

module.exports = {
  stageVisit,
  openSession,
  closeSession,
  forgetSessions,
  recordSessionSaved,
  recordSessionSaveFailed,
  hasUndeliveredSave,
  saveOpenEdits,
};
