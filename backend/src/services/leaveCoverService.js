const db = require('../config/db');
const AppError = require('../utils/AppError');
const { assertUuid } = require('../utils/validation');
const { listVisibleUsers } = require('./visibilityService');
const { notifyUser } = require('./notificationService');

const displayName = (user) => user.full_name || user.email;

function parseDate(value, field) {
  const date = typeof value === 'string' ? new Date(value) : new Date(NaN);
  if (Number.isNaN(date.getTime())) {
    throw new AppError(400, `${field} must be a date and time`);
  }
  return date;
}

// Companies have no time zone setting yet, so whoever sets the leave says
// which zone its dates are in.
function parseTimeZone(value = 'UTC') {
  try {
    return new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone;
  } catch {
    throw new AppError(400, 'Unknown time zone');
  }
}

// Leave that is over, or was ended early, no longer stands in the way.
function overlapping(query, startsAt, endsAt) {
  return query.where('starts_at', '<', endsAt).where('ends_at', '>', startsAt).where('ends_at', '>', db.fn.now());
}

// Past leave is not listed: the document history shows what was done.
async function listCovers(tenantId, filter = {}) {
  const rows = await db('leave_covers')
    .join('users as away', 'away.id', 'leave_covers.user_id')
    .join('users as delegate', 'delegate.id', 'leave_covers.delegate_id')
    .where({ 'leave_covers.tenant_id': tenantId })
    .where(filter)
    .where('leave_covers.ends_at', '>', db.fn.now())
    .orderBy('leave_covers.starts_at')
    .select(
      'leave_covers.id',
      'leave_covers.starts_at',
      'leave_covers.ends_at',
      'away.id as away_id',
      'away.email as away_email',
      'away.full_name as away_full_name',
      'delegate.id as delegate_id',
      'delegate.email as delegate_email',
      'delegate.full_name as delegate_full_name',
      'delegate.is_active as delegate_is_active',
    );
  return rows.map((row) => ({
    id: row.id,
    starts_at: row.starts_at,
    ends_at: row.ends_at,
    user: { id: row.away_id, email: row.away_email, full_name: row.away_full_name },
    delegate: {
      id: row.delegate_id,
      email: row.delegate_email,
      full_name: row.delegate_full_name,
      is_active: row.delegate_is_active,
    },
  }));
}

async function listOwnCovers(tenantId, userId) {
  const [mine, covering] = await Promise.all([
    listCovers(tenantId, { 'leave_covers.user_id': userId }),
    listCovers(tenantId, { 'leave_covers.delegate_id': userId }),
  ]);
  return { mine, covering };
}

async function createCover(tenantId, actor, { userId, delegateId, startsAt, endsAt, timeZone }) {
  assertUuid(userId, 'userId');
  assertUuid(delegateId, 'delegateId');
  const start = parseDate(startsAt, 'startsAt');
  const end = parseDate(endsAt, 'endsAt');
  const zone = parseTimeZone(timeZone);
  if (end <= start) {
    throw new AppError(400, 'The leave must end after it starts');
  }
  if (end <= new Date()) {
    throw new AppError(400, 'The leave is already over');
  }
  if (userId === delegateId) {
    throw new AppError(400, 'Choose a colleague, not the person on leave');
  }
  if (!actor.isAdmin && !(await listVisibleUsers(tenantId, actor.userId, false)).some((user) => user.id === delegateId)) {
    throw new AppError(400, 'You can only choose someone from one of your groups. An administrator can choose anyone.');
  }

  return db.transaction(async (trx) => {
    // Both rows are locked, always in the same order, so that two leaves set
    // at the same moment cannot each miss the other.
    const people = await trx('users')
      .where({ tenant_id: tenantId, is_active: true })
      .whereIn('id', [userId, delegateId])
      .orderBy('id')
      .forUpdate()
      .select('id', 'email', 'full_name');
    const away = people.find((person) => person.id === userId);
    const delegate = people.find((person) => person.id === delegateId);
    if (!away || !delegate) {
      throw new AppError(400, 'The person on leave and their cover must both be active users of your company');
    }

    const leavesOf = (id) => overlapping(trx('leave_covers').where({ tenant_id: tenantId, user_id: id }), start, end).first();
    if (await leavesOf(userId)) {
      throw new AppError(409, `${displayName(away)} already has leave in this period. End it first to change it.`);
    }
    if (await leavesOf(delegateId)) {
      throw new AppError(409, `${displayName(delegate)} is also on leave in this period. Choose someone else.`);
    }

    const [cover] = await trx('leave_covers')
      .insert({ tenant_id: tenantId, user_id: userId, delegate_id: delegateId, starts_at: start, ends_at: end, created_by: actor.userId })
      .returning(['id', 'starts_at', 'ends_at']);

    const leftWithoutCover = await overlapping(
      trx('leave_covers')
        .join('users', 'users.id', 'leave_covers.user_id')
        .where({ 'leave_covers.tenant_id': tenantId, 'leave_covers.delegate_id': userId }),
      start,
      end,
    ).distinct('users.id', 'users.email', 'users.full_name');

    const context = { awayName: displayName(away), startsAt: start, endsAt: end, timeZone: zone };
    await notifyUser(tenantId, null, 'leave_cover', delegateId, context, trx);
    return { ...cover, leftWithoutCover };
  });
}

// `ownerId` limits this to the person's own leave; administrators pass none.
async function endCover(tenantId, coverId, ownerId) {
  assertUuid(coverId, 'id');
  const query = () => {
    const covers = db('leave_covers').where({ tenant_id: tenantId, id: coverId }).where('ends_at', '>', db.fn.now());
    return ownerId ? covers.where({ user_id: ownerId }) : covers;
  };
  // Leave that has begun is kept, shortened to now, as a record.
  const ended = await query().where('starts_at', '<', db.fn.now()).update({ ends_at: db.fn.now() });
  if (!ended && !(await query().del())) {
    throw new AppError(404, 'Leave not found');
  }
}

module.exports = { listCovers, listOwnCovers, createCover, endCover };
