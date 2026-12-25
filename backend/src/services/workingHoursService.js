const db = require('../config/db');
const AppError = require('../utils/AppError');
const { parseTimeZone } = require('../utils/validation');
const { createCalendar, AROUND_THE_CLOCK } = require('../utils/workingTime');

const HOUR = 3600 * 1000;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_HOLIDAYS = 500;
const MAX_HOLIDAY_NAME_LENGTH = 100;
const BATCH_SIZE = 200;

// Shown to a company that has not saved anything yet.
const SUGGESTED = {
  enabled: false,
  timeZone: null,
  days: [1, 2, 3, 4, 5].map((day) => ({ day, from: '09:00', to: '17:00' })),
  holidays: [],
};

function assertNoneTwice(values, message) {
  if (new Set(values).size !== values.length) {
    throw new AppError(400, message);
  }
}

function parseDays(days) {
  if (!Array.isArray(days) || days.length === 0) {
    throw new AppError(400, 'Choose at least one working day');
  }
  const parsed = days.map((entry) => {
    const { day, from, to } = entry || {};
    if (!Number.isInteger(day) || day < 0 || day > 6) {
      throw new AppError(400, 'days[].day must be a number from 0 (Sunday) to 6 (Saturday)');
    }
    if (![from, to].every((time) => typeof time === 'string' && TIME.test(time))) {
      throw new AppError(400, 'Working hours must be times such as 09:00');
    }
    // 00:00 as closing time is midnight at the end of the day.
    if (to !== '00:00' && to <= from) {
      throw new AppError(400, 'A working day must end after it starts');
    }
    return { day, from, to };
  });
  assertNoneTwice(parsed.map(({ day }) => day), 'Each day can be listed only once');
  return parsed.sort((a, b) => a.day - b.day);
}

function isRealDate(value) {
  if (typeof value !== 'string' || !DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

function parseHolidays(holidays = []) {
  if (!Array.isArray(holidays) || holidays.length > MAX_HOLIDAYS) {
    throw new AppError(400, `holidays must be a list of at most ${MAX_HOLIDAYS} dates`);
  }
  const parsed = holidays.map((entry) => {
    const { date, name = '' } = entry || {};
    if (!isRealDate(date)) {
      throw new AppError(400, 'Each holiday needs a date such as 2027-01-31');
    }
    if (typeof name !== 'string' || name.length > MAX_HOLIDAY_NAME_LENGTH) {
      throw new AppError(400, `A holiday name can have at most ${MAX_HOLIDAY_NAME_LENGTH} characters`);
    }
    return { date, name: name.trim() };
  });
  assertNoneTwice(parsed.map(({ date }) => date), 'Each holiday can be listed only once');
  return parsed.sort((a, b) => a.date.localeCompare(b.date));
}

async function getWorkingHours(tenantId, conn = db) {
  const row = await conn('working_hours').where({ tenant_id: tenantId }).first();
  return row ? { enabled: row.is_enabled, timeZone: row.time_zone, days: row.days, holidays: row.holidays } : SUGGESTED;
}

async function getCalendar(tenantId, conn = db) {
  const settings = await getWorkingHours(tenantId, conn);
  return settings.enabled ? createCalendar(settings) : AROUND_THE_CLOCK;
}

// The reminder comes when a quarter of the time is left, at most 24 hours of
// it. Both count in the same hours as the deadline itself.
function timesFor(calendar, slaHours, enteredAt) {
  const reminderHours = slaHours - Math.min(slaHours * 0.25, 24);
  return { dueAt: calendar.add(enteredAt, slaHours * HOUR), remindAt: calendar.add(enteredAt, reminderHours * HOUR) };
}

// The workflow_instances columns for a document that enters `stage` now.
async function enterStage(tenantId, stage, conn) {
  const now = new Date();
  if (!stage?.sla_hours) {
    return { stage_entered_at: now, stage_due_at: null, stage_remind_at: null };
  }
  const { dueAt, remindAt } = timesFor(await getCalendar(tenantId, conn), stage.sla_hours, now);
  return { stage_entered_at: now, stage_due_at: dueAt, stage_remind_at: remindAt };
}

// Works out the deadlines of one batch of running documents again. Returns
// the last id it looked at, or null when there are no more.
function moveBatch(tenantId, afterId) {
  return db.transaction(async (trx) => {
    const query = trx('workflow_instances')
      .where({ tenant_id: tenantId, status: 'in_progress' })
      .whereNotNull('stage_due_at')
      .whereNotNull('stage_entered_at')
      .orderBy('id')
      .limit(BATCH_SIZE)
      .forUpdate();
    const documents = await (afterId ? query.where('id', '>', afterId) : query);
    if (documents.length === 0) return { lastId: null, moved: 0 };

    // Read only once the documents are locked: anyone who moves one of them
    // later uses these settings, or newer ones.
    const calendar = await getCalendar(tenantId, trx);
    const stages = await trx('workflow_stages')
      .where({ tenant_id: tenantId })
      .whereIn('workflow_template_id', [...new Set(documents.map((document) => document.workflow_template_id))])
      .select('workflow_template_id', 'stage_order', 'sla_hours');
    const limits = new Map(stages.map((stage) => [`${stage.workflow_template_id}/${stage.stage_order}`, stage.sla_hours]));

    const changes = documents.flatMap((document) => {
      const slaHours = limits.get(`${document.workflow_template_id}/${document.current_stage_order}`);
      if (!slaHours) return [];
      const { dueAt, remindAt } = timesFor(calendar, slaHours, document.stage_entered_at);
      const isMoved = dueAt.getTime() !== document.stage_due_at.getTime();
      const isSame = !isMoved && remindAt.getTime() === document.stage_remind_at?.getTime();
      return isSame ? [] : [{ id: document.id, dueAt, remindAt, isMoved }];
    });
    if (changes.length > 0) {
      // Nobody is told twice about a document that was late and still is.
      await trx.raw(
        `UPDATE workflow_instances AS document
         SET stage_due_at = change.due_at,
             stage_remind_at = change.remind_at,
             overdue_sent_for = CASE
               WHEN document.overdue_sent_for = document.stage_due_at AND change.due_at <= now() THEN change.due_at
               ELSE document.overdue_sent_for
             END
         FROM unnest(?::uuid[], ?::timestamptz[], ?::timestamptz[]) AS change (id, due_at, remind_at)
         WHERE document.tenant_id = ? AND document.id = change.id`,
        [changes.map((c) => c.id), changes.map((c) => c.dueAt), changes.map((c) => c.remindAt), tenantId],
      );
    }
    return { lastId: documents[documents.length - 1].id, moved: changes.filter((change) => change.isMoved).length };
  });
}

async function saveWorkingHours(tenantId, { enabled, timeZone, days, holidays }) {
  if (typeof enabled !== 'boolean') {
    throw new AppError(400, 'enabled must be true or false');
  }
  const settings = {
    is_enabled: enabled,
    time_zone: parseTimeZone(timeZone),
    days: JSON.stringify(parseDays(days)),
    holidays: JSON.stringify(parseHolidays(holidays)),
  };
  await db('working_hours')
    .insert({ tenant_id: tenantId, ...settings })
    .onConflict('tenant_id')
    .merge({ ...settings, updated_at: db.fn.now() });

  // Running documents follow the new settings, so a holiday that is announced
  // late still counts.
  let movedDocuments = 0;
  let lastId = null;
  do {
    const batch = await moveBatch(tenantId, lastId);
    lastId = batch.lastId;
    movedDocuments += batch.moved;
  } while (lastId);

  return { ...(await getWorkingHours(tenantId)), movedDocuments };
}

module.exports = { getWorkingHours, getCalendar, enterStage, saveWorkingHours };
