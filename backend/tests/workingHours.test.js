const request = require('supertest');
const app = require('../src/app');
const db = require('../src/config/db');
const { processDeadlines } = require('../src/services/deadlineService');
const { createTenant, createUser, createDocumentType, removeTenants } = require('./helpers/fixtures');

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const tenants = [];
let tenantId;
let admin;
let approver;

beforeEach(async () => {
  tenantId = await createTenant();
  tenants.push(tenantId);
  admin = await createUser(tenantId, { isAdmin: true });
  approver = await createUser(tenantId);
});

afterAll(async () => {
  await removeTenants(...tenants);
  await db.destroy();
});

const midnight = (daysAhead) => Math.floor(Date.now() / DAY) * DAY + daysAhead * DAY;
const dateOf = (time) => new Date(time).toISOString().slice(0, 10);
const at = (time) => new Date(time).toISOString();

// Open one day a week, 09:00 to 17:00 UTC: the day after tomorrow. That way
// the tests know the deadline whatever moment they run at.
const OPEN_DAY = 2;
const schedule = (extra = {}) => ({
  enabled: true,
  timeZone: 'UTC',
  days: [{ day: new Date(midnight(OPEN_DAY)).getUTCDay(), from: '09:00', to: '17:00' }],
  holidays: [],
  ...extra,
});
const opening = (weeks = 0) => midnight(OPEN_DAY + 7 * weeks) + 9 * HOUR;

const save = (body, by = admin) => request(app).put('/admin/working-hours').set(by.auth).send(body);
const act = (user, id, action, body = {}) => request(app).post(`/instances/${id}/${action}`).set(user.auth).send(body);
const row = (id) => db('workflow_instances').where({ id }).first();
const dueOf = async (id) => (await row(id)).stage_due_at.toISOString();
const stage = (hours = 4) => ({ assignee_type: 'user', assignee_user_id: approver.id, sla_hours: hours });

async function start(stages = [stage()]) {
  const { documentTypeId, workflowTemplateId } = await createDocumentType(tenantId, admin.id, { stages });
  const { body } = await request(app).post('/instances').set(admin.auth).send({ documentTypeId }).expect(201);
  return { id: body.id, workflowTemplateId };
}

async function noticesFor(id) {
  await processDeadlines();
  const sent = await db('notifications').where({ workflow_instance_id: id }).orderBy('created_at');
  return sent.map((notice) => notice.subject.split(':')[0]).filter((kind) => kind !== 'New task');
}

describe('the settings', () => {
  it('are off, with an ordinary week to start from, until an administrator saves them', async () => {
    const { body } = await request(app).get('/working-hours').set(approver.auth).expect(200);
    expect(body).toMatchObject({ enabled: false, timeZone: null, holidays: [] });
    expect(body.days.map(({ day }) => day)).toEqual([1, 2, 3, 4, 5]);
  });

  it('are saved for the whole company and can be changed', async () => {
    const holidays = [{ date: '2027-04-14', name: 'New Year' }, { date: '2027-01-14', name: '' }];
    await save(schedule({ timeZone: 'Asia/Colombo', holidays })).expect(200);
    const read = () => request(app).get('/working-hours').set(approver.auth).expect(200);
    expect((await read()).body).toEqual({
      ...schedule({ timeZone: 'Asia/Colombo' }),
      holidays: [{ date: '2027-01-14', name: '' }, { date: '2027-04-14', name: 'New Year' }],
    });

    await save(schedule({ enabled: false })).expect(200);
    expect((await read()).body).toMatchObject({ enabled: false, timeZone: 'UTC' });
  });

  it('can only be changed by an administrator, and seen by people of the company', async () => {
    await save(schedule(), approver).expect(403);
    await request(app).get('/working-hours').expect(401);

    await save(schedule()).expect(200);
    const otherTenant = await createTenant();
    tenants.push(otherTenant);
    const stranger = await createUser(otherTenant);
    const { body } = await request(app).get('/working-hours').set(stranger.auth).expect(200);
    expect(body.enabled).toBe(false);
  });

  it.each([
    ['no working day', { days: [] }],
    ['days that are not a list', { days: 'weekdays' }],
    ['an empty day', { days: [null] }],
    ['a day that does not exist', { days: [{ day: 7, from: '09:00', to: '17:00' }] }],
    ['the same day twice', { days: [1, 1].map((day) => ({ day, from: '09:00', to: '17:00' })) }],
    ['a time that does not exist', { days: [{ day: 1, from: '09:00', to: '25:00' }] }],
    ['a missing time', { days: [{ day: 1, from: '09:00' }] }],
    ['closing before opening', { days: [{ day: 1, from: '17:00', to: '09:00' }] }],
    ['an unknown time zone', { timeZone: 'Mars/Base' }],
    ['no time zone', { timeZone: null }],
    ['a date that does not exist', { holidays: [{ date: '2027-02-30', name: 'x' }] }],
    ['the same holiday twice', { holidays: [{ date: '2027-02-04' }, { date: '2027-02-04' }] }],
    ['a very long holiday name', { holidays: [{ date: '2027-02-04', name: 'x'.repeat(101) }] }],
    ['too many holidays', { holidays: Array.from({ length: 501 }, (_, i) => ({ date: dateOf(midnight(i)) })) }],
    ['a switch that is not on or off', { enabled: 'yes' }],
  ])('refuse %s', async (_, wrong) => {
    const { body } = await save(schedule(wrong)).expect(400);
    expect(body.error).toEqual(expect.any(String));
    expect(await db('working_hours').where({ tenant_id: tenantId })).toEqual([]);
  });
});

describe('deadlines', () => {
  it('count every hour while working hours are off', async () => {
    await save(schedule({ enabled: false })).expect(200);
    const { id } = await start();
    const { stage_entered_at: entered, stage_due_at: due } = await row(id);
    expect(due - entered).toBe(4 * HOUR);
  });

  it('count only working hours, whichever way a document reaches a stage', async () => {
    await save(schedule()).expect(200);
    const fourHoursIn = at(opening() + 4 * HOUR);
    const { id } = await start([stage(4), stage(10)]);
    expect(await dueOf(id)).toBe(fourHoursIn);

    await act(approver, id, 'forward').expect(200);
    // Eight hours this week, two the next.
    expect(await dueOf(id)).toBe(at(opening(1) + 2 * HOUR));

    await act(approver, id, 'send-back', { comment: 'again' }).expect(200);
    expect(await dueOf(id)).toBe(fourHoursIn);

    await act(approver, id, 'reject', { comment: 'no' }).expect(200);
    const { body } = await act(admin, id, 'resubmit').expect(201);
    expect(await dueOf(body.id)).toBe(fourHoursIn);
  });

  it('count only working hours for a document with its own steps', async () => {
    await save(schedule()).expect(200);
    const { body } = await request(app)
      .post('/instances/from-document')
      .set(admin.auth)
      .send({
        name: 'Letter',
        contentFormat: 'richtext',
        content: JSON.stringify({ type: 'doc', content: [] }),
        stages: JSON.stringify([{ name: 'Check', assigneeType: 'user', assigneeId: approver.id, slaHours: 4 }]),
      })
      .expect(201);
    expect(await dueOf(body.id)).toBe(at(opening() + 4 * HOUR));
  });
});

describe('changing the settings while documents are running', () => {
  it('moves their deadlines, and says how many moved', async () => {
    const { id } = await start();
    const { id: noLimit } = await start([stage(null)]);
    const entered = (await row(id)).stage_entered_at.getTime();

    expect((await save(schedule()).expect(200)).body.movedDocuments).toBe(1);
    expect(await dueOf(id)).toBe(at(opening() + 4 * HOUR));
    expect((await row(noLimit)).stage_due_at).toBeNull();
    expect((await save(schedule()).expect(200)).body.movedDocuments).toBe(0);

    const holidays = [{ date: dateOf(opening()), name: 'Poya' }];
    expect((await save(schedule({ holidays })).expect(200)).body.movedDocuments).toBe(1);
    expect(await dueOf(id)).toBe(at(opening(1) + 4 * HOUR));

    await save(schedule({ enabled: false })).expect(200);
    expect(await dueOf(id)).toBe(at(entered + 4 * HOUR));
  });

  it('leaves finished documents and other companies alone', async () => {
    const { id: finished } = await start();
    await act(approver, finished, 'forward').expect(200);
    const mine = admin;
    tenantId = await createTenant();
    tenants.push(tenantId);
    admin = await createUser(tenantId, { isAdmin: true });
    approver = await createUser(tenantId);
    const { id: theirs } = await start();
    const before = await dueOf(theirs);

    expect((await save(schedule(), mine).expect(200)).body.movedDocuments).toBe(0);
    expect((await row(finished)).stage_due_at).toBeNull();
    expect(await dueOf(theirs)).toBe(before);
  });

  it('moves more documents than fit in one batch', async () => {
    const { id } = await start();
    const { id: _, ticket_number: __, ...copy } = await row(id);
    await db('workflow_instances').insert(Array.from({ length: 250 }, (_unused, i) => ({ ...copy, ticket_number: 1000 + i })));
    expect((await save(schedule()).expect(200)).body.movedDocuments).toBe(251);
  });

  it('does not tell people again about a document that stays late', async () => {
    const { id } = await start();
    await db('workflow_instances').where({ id }).update({
      stage_entered_at: new Date(Date.now() - 30 * DAY),
      stage_due_at: new Date(Date.now() - 29 * DAY),
    });
    const told = await noticesFor(id);
    expect(told).toEqual(['Overdue', 'Needs attention']);

    await save(schedule()).expect(200);
    expect((await row(id)).stage_due_at.getTime()).toBeLessThan(Date.now());
    expect(await noticesFor(id)).toEqual(told);
  });

  it('does not tell people again when a change is undone', async () => {
    const { id } = await start();
    await db('workflow_instances').where({ id }).update({
      stage_entered_at: new Date(Date.now() - 5 * HOUR),
      stage_due_at: new Date(Date.now() - HOUR),
    });
    expect(await noticesFor(id)).toEqual(['Overdue', 'Needs attention']);

    await save(schedule()).expect(200);
    expect(await noticesFor(id)).toEqual(['Overdue', 'Needs attention']);

    await save(schedule({ enabled: false })).expect(200);
    expect(await noticesFor(id)).toEqual(['Overdue', 'Needs attention']);
  });
});

describe('reminders', () => {
  // Open every day except yesterday, today and tomorrow.
  const closedAroundNow = () =>
    schedule({
      days: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, from: '00:00', to: '00:00' })),
      holidays: [-1, 0, 1].map((day) => ({ date: dateOf(midnight(day)), name: '' })),
    });

  it('are not sent on a day off', async () => {
    const { id } = await start([stage(40)]);
    // 29 of the 40 hours were used before the days off began.
    await db('workflow_instances').where({ id }).update({ stage_entered_at: new Date(midnight(-1) - 29 * HOUR) });
    await save(closedAroundNow()).expect(200);
    expect(await dueOf(id)).toBe(at(midnight(2) + 11 * HOUR));
    expect(await noticesFor(id)).toEqual([]);
    expect((await row(id)).stage_remind_at.toISOString()).toBe(at(midnight(2) + HOUR));
  });

  it('move with the working hours even when the deadline stays the same', async () => {
    const { id } = await start([stage(12)]);
    const [first, second] = [OPEN_DAY, OPEN_DAY + 1].map((ahead) => new Date(midnight(ahead)).getUTCDay());
    const reminder = async () => (await row(id)).stage_remind_at.toISOString();

    await save(schedule({ days: [{ day: first, from: '09:00', to: '17:00' }, { day: second, from: '09:00', to: '17:00' }] })).expect(200);
    const due = await dueOf(id);
    expect(due).toBe(at(midnight(OPEN_DAY + 1) + 13 * HOUR));
    expect(await reminder()).toBe(at(midnight(OPEN_DAY + 1) + 10 * HOUR));

    const days = [{ day: first, from: '07:00', to: '17:00' }, { day: second, from: '11:00', to: '17:00' }];
    expect((await save(schedule({ days })).expect(200)).body.movedDocuments).toBe(0);
    expect(await dueOf(id)).toBe(due);
    expect(await reminder()).toBe(at(midnight(OPEN_DAY) + 16 * HOUR));
  });

  it('say when the document is due instead of counting nights as time left', async () => {
    const { id } = await start([stage(40)]);
    await db('workflow_instances').where({ id }).update({ stage_entered_at: new Date(midnight(-1) - 33 * HOUR) });
    await save(closedAroundNow()).expect(200);
    expect(await noticesFor(id)).toEqual(['Due soon']);
    const { body } = await db('notifications').where({ workflow_instance_id: id }).whereLike('subject', 'Due soon%').first();
    expect(body).toContain(`is due on ${dateOf(midnight(2))} 07:00 (UTC)`);
  });
});

describe('analytics', () => {
  it('do not count nights and days off as delay', async () => {
    const { id, workflowTemplateId } = await start([stage(10), stage(10)]);
    const read = async () => {
      const { body } = await request(app).get(`/admin/analytics?workflowTemplateId=${workflowTemplateId}`).set(admin.auth).expect(200);
      return body.stageMetrics.find((metric) => metric.stageOrder === 1);
    };
    // Waited five days, one of them (last week's open day) a working day.
    await act(approver, id, 'forward').expect(200);
    await db('workflow_instances').where({ id }).update({ created_at: new Date(opening(-1) - 2 * DAY) });
    await db('stage_actions').where({ workflow_instance_id: id }).update({ created_at: new Date(opening(-1) + 3 * DAY) });
    expect(await read()).toMatchObject({ avgTurnaroundHours: 120, slaBreachCount: 1 });

    await save(schedule()).expect(200);
    expect(await read()).toMatchObject({ avgTurnaroundHours: 8, slaBreachCount: 0 });
  });

  it('measure how long documents are waiting in working hours', async () => {
    const { id, workflowTemplateId } = await start([stage(100)]);
    await db('workflow_instances').where({ id }).update({ stage_entered_at: new Date(opening(-1) - DAY) });
    await save(schedule()).expect(200);
    const { body } = await request(app).get(`/admin/analytics?workflowTemplateId=${workflowTemplateId}`).set(admin.auth).expect(200);
    expect(body.stageMetrics[0].avgActiveWaitHours).toBe(8);
  });
});
