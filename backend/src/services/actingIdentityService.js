const db = require('../config/db');
const { canAct } = require('../utils/workflowAuthorization');

function activeCovers(tenantId, conn) {
  return conn('leave_covers')
    .where({ 'leave_covers.tenant_id': tenantId })
    .where('leave_covers.starts_at', '<=', conn.fn.now())
    .where('leave_covers.ends_at', '>', conn.fn.now());
}

// The people `delegateId` is covering for right now. Only direct cover
// counts: work never passes on to whoever covers for the delegate.
async function listCoveredUsers(tenantId, delegateId, conn = db) {
  return activeCovers(tenantId, conn)
    .join('users', 'users.id', 'leave_covers.user_id')
    .where({ 'leave_covers.delegate_id': delegateId, 'users.is_active': true })
    .orderBy('users.email')
    .select('users.id', 'users.email', 'users.full_name');
}

// Who is covering right now for any of `userIds`.
async function listActiveDelegates(tenantId, userIds, conn = db) {
  return activeCovers(tenantId, conn)
    .join('users as delegate', 'delegate.id', 'leave_covers.delegate_id')
    .join('users as away', 'away.id', 'leave_covers.user_id')
    .whereIn('leave_covers.user_id', userIds)
    .where({ 'delegate.is_active': true, 'away.is_active': true })
    .select(
      'delegate.id as userId',
      'delegate.email',
      'away.id as awayUserId',
      conn.raw('COALESCE(away.full_name, away.email) as "awayName"'),
    );
}

// In whose name `userId` may act on this document: their own first, then
// those of the people they cover for. Submitters only ever act in their own
// name, so leave cover cannot be used to approve one's own document.
async function listIdentities(instance, userId, conn = db) {
  if (instance.created_by === userId) return [userId];
  return [userId, ...(await listCoveredUsers(instance.tenant_id, userId, conn)).map((user) => user.id)];
}

// The first of those identities for which `isAllowed` holds, or null.
async function findActingIdentity(instance, userId, isAllowed, conn = db) {
  if (await isAllowed(userId)) return userId;
  for (const id of (await listIdentities(instance, userId, conn)).slice(1)) {
    if (await isAllowed(id)) return id;
  }
  return null;
}

// In whose name `userId` may change this document now, or null.
function findEditorIdentity(stage, instance, userId, conn = db) {
  return findActingIdentity(instance, userId, (id) => canAct(stage, instance, id), conn);
}

module.exports = { listCoveredUsers, listActiveDelegates, listIdentities, findActingIdentity, findEditorIdentity };
