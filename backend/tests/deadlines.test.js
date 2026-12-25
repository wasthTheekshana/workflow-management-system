const request = require('supertest');
const app = require('../src/app');
const db = require('../src/config/db');
const { processDeadlines } = require('../src/services/deadlineService');
const { createTenant, createUser, createDocumentType, removeTenants } = require('./helpers/fixtures');

const HOUR = 3600 * 1000;
const tenants = [];
let tenantId;
let admin;
let submitter;
let approver;
let colleague;
let boss;

beforeEach(async () => {
  tenantId = await createTenant();
  tenants.push(tenantId);
  admin = await createUser(tenantId, { isAdmin: true });
  submitter = await createUser(tenantId);
  approver = await createUser(tenantId);
  colleague = await createUser(tenantId);
  boss = await createUser(tenantId);
});

// Every check goes past all open documents, so none may be left for the next
// test, not even by a test that failed halfway.
afterEach(async () => {
  await db('workflow_instances').where({ tenant_id: tenantId }).update({ status: 'cancelled' });
});

afterAll(async () => {
  await removeTenants(...tenants);
  await db.destroy();
});

const forUser = (user, extra = {}) => ({ assignee_type: 'user', assignee_user_id: user.id, sla_hours: 40, ...extra });
const act = (user, id, action, body = {}) => request(app).post(`/instances/${id}/${action}`).set(user.auth).send(body);
const read = (user, id) => request(app).get(`/instances/${id}`).set(user.auth);

async function forTeam(members, extra = {}) {
  const [group] = await db('groups').insert({ tenant_id: tenantId, name: 'Team' }).returning('id');
  await db('user_groups').insert(members.map((m) => ({ tenant_id: tenantId, group_id: group.id, user_id: m.id })));
  return { assignee_type: 'group', assignee_group_id: group.id, sla_hours: 40, ...extra };
}

async function startDocument(stages, by = submitter) {
  const { documentTypeId } = await createDocumentType(tenantId, admin.id, { stages });
  const { body } = await request(app).post('/instances').set(by.auth).send({ documentTypeId }).expect(201);
  return body.id;
}

// Moves the document's clock: `total` hours for the stage, `left` of them remaining.
async function setTimeLeft(id, left, total = 40) {
  const due = new Date(Date.now() + left * HOUR);
  await db('workflow_instances')
    .where({ id })
    .update({
      stage_due_at: due,
      stage_entered_at: new Date(due.getTime() - total * HOUR),
      stage_remind_at: new Date(due.getTime() - Math.min(total / 4, 24) * HOUR),
    });
}

async function setLeave(away, delegate) {
  await request(app)
    .post('/admin/leave')
    .set(admin.auth)
    .send({
      userId: away.id,
      delegateId: delegate.id,
      startsAt: new Date(Date.now() - HOUR).toISOString(),
      endsAt: new Date(Date.now() + 100 * HOUR).toISOString(),
    })
    .expect(201);
}

// Runs the check and returns what it sent, as [who, kind].
async function runAndCollect(id) {
  const before = (await db('notifications').where({ workflow_instance_id: id }).select('id')).map((row) => row.id);
  await processDeadlines();
  const sent = await db('notifications').where({ workflow_instance_id: id }).whereNotIn('id', before);
  const people = { admin, submitter, approver, colleague, boss };
  return sent
    .map((row) => {
      const who = Object.keys(people).find((name) => people[name].id === row.recipient_user_id);
      return `${who}: ${row.subject.split(':')[0]}`;
    })
    .sort();
}

describe('the reminder', () => {
  it('goes to the approver when a quarter of the time is left, once', async () => {
    const id = await startDocument([forUser(approver)]);
    await setTimeLeft(id, 11);
    expect(await runAndCollect(id)).toEqual([]);

    await setTimeLeft(id, 9);
    expect(await runAndCollect(id)).toEqual(['approver: Due soon']);
    const { body } = await db('notifications').where({ workflow_instance_id: id }).whereLike('subject', 'Due soon%').first();
    expect(body).toMatch(/due in about 9 hours/);
    expect(await runAndCollect(id)).toEqual([]);
  });

  it('comes at most a day before a long deadline', async () => {
    const id = await startDocument([forUser(approver)]);
    await setTimeLeft(id, 30, 400);
    expect(await runAndCollect(id)).toEqual([]);
    await setTimeLeft(id, 23, 400);
    expect(await runAndCollect(id)).toEqual(['approver: Due soon']);
  });

  it('goes only to the person who claimed the document', async () => {
    const id = await startDocument([await forTeam([approver, colleague])]);
    await act(approver, id, 'claim').expect(200);
    await setTimeLeft(id, 2);
    expect(await runAndCollect(id)).toEqual(['approver: Due soon']);
  });

  it('goes to everyone who could claim it when nobody has', async () => {
    const id = await startDocument([await forTeam([approver, colleague])]);
    await setTimeLeft(id, 2);
    expect(await runAndCollect(id)).toEqual(['approver: Due soon', 'colleague: Due soon']);
  });

  it('skips those who have approved where everyone must', async () => {
    const id = await startDocument([await forTeam([approver, colleague], { consensus_type: 'all' })]);
    await act(approver, id, 'forward').expect(200);
    await setTimeLeft(id, 2);
    expect(await runAndCollect(id)).toEqual(['colleague: Due soon']);
  });

  it('also goes to whoever covers for an approver on leave', async () => {
    const id = await startDocument([forUser(approver)]);
    await setLeave(approver, colleague);
    await setTimeLeft(id, 2);
    expect(await runAndCollect(id)).toEqual(['approver: Due soon', 'colleague: Due soon']);
  });

  it('but not to a cover who submitted the document and so cannot decide', async () => {
    const id = await startDocument([forUser(approver)], colleague);
    await setLeave(approver, colleague);
    await setTimeLeft(id, 2);
    expect(await runAndCollect(id)).toEqual(['approver: Due soon']);
  });

  it('comes again for the next stage, which has its own deadline', async () => {
    const id = await startDocument([forUser(approver), forUser(colleague)]);
    await setTimeLeft(id, 2);
    await runAndCollect(id);
    await act(approver, id, 'forward').expect(200);
    expect(await runAndCollect(id)).toEqual([]);
    await setTimeLeft(id, 2);
    expect(await runAndCollect(id)).toEqual(['colleague: Due soon']);
  });
});

describe('when the deadline has passed', () => {
  it('tells the approver and the administrators, once', async () => {
    const id = await startDocument([forUser(approver)]);
    await setTimeLeft(id, -1);
    expect(await runAndCollect(id)).toEqual(['admin: Needs attention', 'approver: Overdue']);
    expect(await runAndCollect(id)).toEqual([]);
  });

  it('sends each notice once even when two checks run at the same time', async () => {
    const id = await startDocument([forUser(approver)]);
    await setTimeLeft(id, -1);
    await Promise.all([processDeadlines(), processDeadlines(), processDeadlines()]);
    const overdue = await db('notifications').where({ workflow_instance_id: id }).whereLike('subject', 'Overdue%');
    expect(overdue).toHaveLength(1);
  });

  it('leaves closed documents alone', async () => {
    const id = await startDocument([forUser(approver)]);
    await setTimeLeft(id, -1);
    await db('workflow_instances').where({ id }).update({ status: 'cancelled' });
    expect(await runAndCollect(id)).toEqual([]);
  });

  it('tells administrators when no active person can act', async () => {
    const id = await startDocument([forUser(approver)]);
    await db('users').where({ id: approver.id }).update({ is_active: false });
    await setTimeLeft(id, -1);
    expect(await runAndCollect(id)).toEqual(['admin: Needs attention']);
    const notice = await db('notifications').where({ workflow_instance_id: id, recipient_user_id: admin.id }).first();
    expect(notice.body).toMatch(/nobody/i);
  });

  it('reaches every document, however many others cannot be checked', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    const broken = await startDocument([forUser(approver)]);
    await setTimeLeft(broken, -500);
    await db('workflow_instances').where({ id: broken }).update({ current_stage_order: 99 });
    const { id: _id, ticket_number: _number, ...row } = await db('workflow_instances').where({ id: broken }).first();
    await db('workflow_instances').insert(
      Array.from({ length: 120 }, (_, index) => ({ ...row, ticket_number: 1000 + index })),
    );
    const id = await startDocument([forUser(approver)]);
    await setTimeLeft(id, -1);

    expect(await runAndCollect(id)).toEqual(['admin: Needs attention', 'approver: Overdue']);
    error.mockRestore();
  }, 30000);

  it('copes with very long names', async () => {
    const id = await startDocument([forUser(approver, { name: 'S'.repeat(255) }), forUser(colleague, { name: 'T'.repeat(255) })]);
    await db('document_types').where({ tenant_id: tenantId }).update({ name: 'D'.repeat(255) });
    await setTimeLeft(id, -1);
    expect(await runAndCollect(id)).toHaveLength(2);
    await act(approver, id, 'forward').expect(200);
  });

  it('keeps going when one document cannot be checked', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    const broken = await startDocument([forUser(approver)]);
    await setTimeLeft(broken, -5);
    await db('workflow_instances').where({ id: broken }).update({ current_stage_order: 99 });
    const id = await startDocument([forUser(approver)]);
    await setTimeLeft(id, -1);
    expect(await runAndCollect(id)).toEqual(['admin: Needs attention', 'approver: Overdue']);
    expect(error).toHaveBeenCalledTimes(1);
    error.mockRestore();
    await db('workflow_instances').where({ id: broken }).update({ status: 'cancelled' });
  });
});

describe('a person chosen to hear about late documents', () => {
  const withBoss = () => forUser(approver, { escalation_user_id: boss.id });

  it('is told instead of the administrators', async () => {
    const id = await startDocument([withBoss()]);
    await setTimeLeft(id, -1);
    expect(await runAndCollect(id)).toEqual(['approver: Overdue', 'boss: Needs attention']);
  });

  it('can open the document once told, but not before, and cannot decide', async () => {
    const id = await startDocument([withBoss(), forUser(colleague)]);
    await read(boss, id).expect(403);
    await setTimeLeft(id, -1);
    await processDeadlines();
    await read(boss, id).expect(200);
    await act(boss, id, 'forward').expect(403);

    await act(approver, id, 'forward').expect(200);
    await read(boss, id).expect(403);
  });

  it('cannot add files, which would let them keep access for good', async () => {
    const id = await startDocument([withBoss(), forUser(colleague)]);
    await setTimeLeft(id, -1);
    await processDeadlines();
    const addFile = (user) =>
      request(app).post(`/instances/${id}/attachments`).set(user.auth).attach('file', Buffer.from('a note'), 'note.txt');

    await addFile(boss).expect(403);
    expect((await read(boss, id)).body.canAddFiles).toBe(false);
    await addFile(approver).expect(201);
    expect((await read(approver, id)).body.canAddFiles).toBe(true);

    await act(approver, id, 'forward').expect(200);
    await read(boss, id).expect(403);
  });

  it.each([
    ['completed', () => [approver, 'forward']],
    ['rejected', () => [approver, 'reject']],
    ['cancelled', () => [submitter, 'cancel']],
  ])('can no longer open it once it is %s', async (status, closing) => {
    const id = await startDocument([withBoss()]);
    await setTimeLeft(id, -1);
    await processDeadlines();
    await read(boss, id).expect(200);

    const [person, action] = closing();
    expect((await act(person, id, action)).body.status).toBe(status);
    await read(boss, id).expect(403);
  });

  it.each([
    ['is deactivated', () => db('users').where({ id: boss.id }).update({ is_active: false })],
    ['is on leave', () => setLeave(boss, colleague)],
  ])('is replaced by the administrators when they are not there: %s', async (_name, prepare) => {
    const id = await startDocument([withBoss()]);
    await prepare();
    await setTimeLeft(id, -1);
    expect(await runAndCollect(id)).toEqual(['admin: Needs attention', 'approver: Overdue']);
  });

  it('is replaced by the administrators when they are the one who is late', async () => {
    const id = await startDocument([forUser(boss, { escalation_user_id: boss.id })]);
    await setTimeLeft(id, -1);
    expect(await runAndCollect(id)).toEqual(['admin: Needs attention', 'boss: Overdue']);
  });
});

describe('choosing that person on a workflow stage', () => {
  let templateId;
  const stage = (extra) => ({ name: 'Check', assigneeType: 'user', assigneeUserId: approver.id, slaHours: 8, ...extra });
  const add = (extra) =>
    request(app).post(`/admin/workflow-templates/${templateId}/stages`).set(admin.auth).send({ stageOrder: 1, ...stage(extra) });
  const update = (extra) =>
    request(app).patch(`/admin/workflow-templates/${templateId}/stages/1`).set(admin.auth).send(stage(extra));

  beforeEach(async () => {
    const { body } = await request(app).post('/admin/workflow-templates').set(admin.auth).send({ name: 'Flow' });
    templateId = body.id;
  });

  it('is saved, changed and cleared', async () => {
    expect((await add({ escalationUserId: boss.id }).expect(201)).body.escalation_user_id).toBe(boss.id);
    expect((await update({ escalationUserId: colleague.id }).expect(200)).body.escalation_user_id).toBe(colleague.id);
    expect((await update({ escalationUserId: null }).expect(200)).body.escalation_user_id).toBeNull();
  });

  it('refuses people who are deactivated or from another company', async () => {
    const otherTenant = await createTenant();
    tenants.push(otherTenant);
    const stranger = await createUser(otherTenant);
    await add({ escalationUserId: stranger.id }).expect(400);
    await add({ escalationUserId: 'nonsense' }).expect(400);
    await db('users').where({ id: boss.id }).update({ is_active: false });
    await add({ escalationUserId: boss.id }).expect(400);
  });
});
