const request = require('supertest');
const app = require('../src/app');
const db = require('../src/config/db');
const { createTenant, createUser, createDocumentType, docxBuffer, removeTenants } = require('./helpers/fixtures');

const DAY = 24 * 60 * 60 * 1000;
const inDays = (days) => new Date(Date.now() + days * DAY).toISOString();

let tenantId;
let admin;
let submitter;
let away;
let cover;
let other;

beforeAll(async () => {
  tenantId = await createTenant();
});

beforeEach(async () => {
  admin = await createUser(tenantId, { isAdmin: true });
  submitter = await createUser(tenantId);
  away = await createUser(tenantId);
  cover = await createUser(tenantId);
  other = await createUser(tenantId);
});

afterAll(async () => {
  await removeTenants(tenantId);
  await db.destroy();
});

async function setLeave(user, delegate, from = -1, to = 5) {
  const response = await request(app)
    .post('/admin/leave')
    .set(admin.auth)
    .send({ userId: user.id, delegateId: delegate.id, startsAt: inDays(from), endsAt: inDays(to) });
  expect(response.status).toBe(201);
  return response.body;
}

async function createTeam(...members) {
  const [group] = await db('groups').insert({ tenant_id: tenantId, name: `Team ${members[0].id}` }).returning('*');
  await db('user_groups').insert(members.map((m) => ({ tenant_id: tenantId, group_id: group.id, user_id: m.id })));
  return group.id;
}

async function startDocument(stages, { by = submitter, contentFormat } = {}) {
  const { documentTypeId } = await createDocumentType(tenantId, admin.id, { stages, contentFormat });
  const { body } = await request(app).post('/instances').set(by.auth).send({ documentTypeId });
  return body.id;
}

const forUser = (user) => ({ assignee_type: 'user', assignee_user_id: user.id });
const act = (user, id, action, body = {}) => request(app).post(`/instances/${id}/${action}`).set(user.auth).send(body);
const read = (user, id) => request(app).get(`/instances/${id}`).set(user.auth);
const tasksOf = async (user) => (await request(app).get('/instances/my-tasks').set(user.auth)).body.assignedToMe;
const lastAction = (id, type) => db('stage_actions').where({ workflow_instance_id: id, action_type: type }).first();
const instanceRow = (id) => db('workflow_instances').where({ id }).first();

describe('acting for someone on leave', () => {
  it('lets the cover see, find and approve the document, on record as acting for them', async () => {
    const id = await startDocument([forUser(away), forUser(other)]);
    expect((await read(cover, id)).status).toBe(403);
    await setLeave(away, cover);

    const detail = await read(cover, id);
    expect(detail.status).toBe(200);
    expect(detail.body.actingFor.id).toBe(away.id);
    const task = (await tasksOf(cover)).find((t) => t.id === id);
    expect(task.covering_for.id).toBe(away.id);

    expect((await act(cover, id, 'forward')).status).toBe(200);
    expect(await lastAction(id, 'forward')).toMatchObject({ actor_id: cover.id, on_behalf_of_id: away.id });
    const approval = await db('instance_stage_approvals').where({ workflow_instance_id: id }).first();
    expect(approval).toMatchObject({ user_id: away.id, acted_by_id: cover.id });
  });

  it.each(['reject', 'send-back'])('lets the cover %s', async (action) => {
    const id = await startDocument([forUser(other), forUser(away)]);
    await act(other, id, 'forward');
    await setLeave(away, cover);
    expect((await act(cover, id, action)).status).toBe(200);
    expect(await lastAction(id, action.replace('-', '_'))).toMatchObject({ actor_id: cover.id, on_behalf_of_id: away.id });
  });

  it('leaves the person on leave able to act themselves', async () => {
    const id = await startDocument([forUser(away)]);
    await setLeave(away, cover);
    expect((await act(away, id, 'forward')).status).toBe(200);
    expect((await lastAction(id, 'forward')).on_behalf_of_id).toBeNull();
  });

  it.each([
    ['before it starts', 2, 5],
    ['after it ends', -5, 5],
  ])('gives no access %s', async (when, from, to) => {
    const id = await startDocument([forUser(away)]);
    const leave = await setLeave(away, cover, from, to);
    if (when === 'after it ends') {
      await db('leave_covers').where({ id: leave.id }).update({ ends_at: inDays(-1) });
    }
    expect((await read(cover, id)).status).toBe(403);
    expect(await tasksOf(cover)).toHaveLength(0);
    expect((await act(cover, id, 'forward')).status).toBe(403);
  });

  it('claims group work in the name of the person on leave, who can continue after', async () => {
    const id = await startDocument([{ assignee_type: 'group', assignee_group_id: await createTeam(away) }]);
    await setLeave(away, cover);

    expect((await act(cover, id, 'claim')).status).toBe(200);
    expect((await instanceRow(id)).claimed_by).toBe(away.id);
    expect(await lastAction(id, 'claim')).toMatchObject({ actor_id: cover.id, on_behalf_of_id: away.id });
    expect((await act(cover, id, 'unclaim')).status).toBe(200);
    await act(cover, id, 'claim');
    expect((await act(away, id, 'forward')).status).toBe(200);
  });

  it('lets the cover edit the content and open the Word editor', async () => {
    await setLeave(away, cover);
    const richText = await startDocument([forUser(away)]);
    expect((await act(cover, richText, 'content-versions', { content: { type: 'doc' } })).status).toBe(201);
    const word = await startDocument([forUser(away)], { contentFormat: 'docx' });
    const upload = await request(app).post(`/instances/${word}/versions`).set(cover.auth).attach('file', await docxBuffer('Hi'), 'a.docx');
    expect(upload.status).toBe(201);
    const config = await request(app).get(`/instances/${word}/edit-config`).set(cover.auth);
    expect(config.body.editorConfig.mode).toBe('edit');
  });

  it('does not open finished documents of the person on leave', async () => {
    const id = await startDocument([forUser(away)]);
    await act(away, id, 'forward');
    await setLeave(away, cover);
    expect((await read(cover, id)).status).toBe(403);
  });

  it('does not pass on to whoever covers for the cover', async () => {
    const id = await startDocument([forUser(away)]);
    await setLeave(away, cover, -1, 5);
    // Set later and directly: the API itself refuses overlapping covers.
    await db('leave_covers').insert({
      tenant_id: tenantId, user_id: cover.id, delegate_id: other.id, starts_at: inDays(-1), ends_at: inDays(5), created_by: admin.id,
    });
    expect((await act(other, id, 'forward')).status).toBe(403);
  });
});

describe('what leave cover must not allow', () => {
  it('approving a document you submitted yourself', async () => {
    const id = await startDocument([forUser(away)], { by: cover });
    await setLeave(away, cover);
    expect((await act(cover, id, 'forward')).status).toBe(403);
    expect((await read(cover, id)).body.actingFor).toBeNull();
    expect((await tasksOf(cover)).map((t) => t.id)).not.toContain(id);
  });

  it('one person approving twice where everyone must approve', async () => {
    const team = await createTeam(away, cover);
    const id = await startDocument([{ assignee_type: 'group', assignee_group_id: team, consensus_type: 'all' }]);
    await setLeave(away, cover);

    expect((await act(cover, id, 'forward')).body.consensus).toMatchObject({ reached: false, approvedCount: 1 });
    expect((await act(cover, id, 'forward')).status).toBe(400);
    expect((await instanceRow(id)).status).toBe('in_progress');
    expect((await act(away, id, 'forward')).body.status).toBe('completed');
  });

  it('but the cover does count for the person on leave there', async () => {
    const team = await createTeam(away, other);
    const id = await startDocument([{ assignee_type: 'group', assignee_group_id: team, consensus_type: 'all' }]);
    await setLeave(away, cover);
    await act(other, id, 'forward');
    expect((await act(cover, id, 'forward')).body.status).toBe('completed');
  });
});

describe('someone who has already approved, once they may no longer decide', () => {
  const everyone = (groupId) => ({ assignee_type: 'group', assignee_group_id: groupId, consensus_type: 'all' });

  it.each(['forward', 'send-back', 'reject'])('cannot %s as cover after the leave has ended', async (action) => {
    const groupId = await createTeam(away, other);
    const id = await startDocument([forUser(submitter), everyone(groupId)]);
    await act(submitter, id, 'forward').expect(200);
    const leave = await setLeave(away, cover);
    await act(cover, id, 'forward').expect(200);
    await request(app).delete(`/admin/leave/${leave.id}`).set(admin.auth).expect(204);

    expect((await act(cover, id, action)).status).toBe(403);
    expect(await instanceRow(id)).toMatchObject({ status: 'in_progress', current_stage_order: 2 });
  });

  it('cannot reject after being removed from the group', async () => {
    const groupId = await createTeam(away, other);
    const id = await startDocument([everyone(groupId)]);
    await act(away, id, 'forward').expect(200);
    await db('user_groups').where({ group_id: groupId, user_id: away.id }).del();

    expect((await act(away, id, 'reject')).status).toBe(403);
    expect((await instanceRow(id)).status).toBe('in_progress');
  });
});

describe('telling the cover', () => {
  const subjectsFor = async (user) =>
    (await db('notifications').where({ tenant_id: tenantId, recipient_user_id: user.id })).map((n) => `${n.subject} ${n.body}`);

  it('about the leave itself, and about new work', async () => {
    await setLeave(away, cover);
    expect((await subjectsFor(cover)).join()).toMatch(/covering for/i);
    await startDocument([forUser(away)]);
    expect((await subjectsFor(away)).join()).toMatch(/New task/);
    expect((await subjectsFor(cover)).join()).toMatch(/New task/);
  });

  it('about work reassigned to the person on leave', async () => {
    const id = await startDocument([forUser(other)]);
    await setLeave(away, cover);
    await request(app).post(`/admin/instances/${id}/reassign`).set(admin.auth).send({ userId: away.id });
    expect((await subjectsFor(cover)).join()).toMatch(/You've been assigned/);
  });

  it('but not about documents they submitted and so cannot decide', async () => {
    await setLeave(away, cover);
    await startDocument([forUser(away)], { by: cover });
    expect((await subjectsFor(cover)).join()).not.toMatch(/New task/);
  });
});

describe('setting leave', () => {
  const setOwn = (user, body) => request(app).post('/users/me/leave').set(user.auth).send(body);
  const period = { startsAt: inDays(1), endsAt: inDays(3) };

  it('lets people choose a colleague they can see, and nobody else', async () => {
    await createTeam(away, cover);
    expect((await setOwn(away, { ...period, delegateId: cover.id })).status).toBe(201);
    expect((await setOwn(cover, { startsAt: inDays(10), endsAt: inDays(12), delegateId: other.id })).status).toBe(400);

    const mine = await request(app).get('/users/me/leave').set(away.auth);
    expect(mine.body.mine).toHaveLength(1);
    expect(mine.body.mine[0].delegate.id).toBe(cover.id);
    const covering = await request(app).get('/users/me/leave').set(cover.auth);
    expect(covering.body.covering[0].user.id).toBe(away.id);
  });

  it.each([
    ['yourself as cover', () => ({ ...period, delegateId: away.id })],
    ['an end before the start', () => ({ startsAt: inDays(3), endsAt: inDays(1), delegateId: cover.id })],
    ['a period in the past', () => ({ startsAt: inDays(-3), endsAt: inDays(-1), delegateId: cover.id })],
    ['an unknown time zone', () => ({ ...period, delegateId: cover.id, timeZone: 'Nowhere/Town' })],
    ['something that is not a date', () => ({ startsAt: 'soon', endsAt: inDays(1), delegateId: cover.id })],
  ])('refuses %s', async (_name, body) => {
    await createTeam(away, cover);
    expect((await setOwn(away, body())).status).toBe(400);
  });

  it('refuses overlapping leave, and a cover who is away in the same period', async () => {
    await createTeam(away, cover, other);
    await setOwn(away, { ...period, delegateId: cover.id }).expect(201);
    expect((await setOwn(away, { startsAt: inDays(2), endsAt: inDays(6), delegateId: other.id })).status).toBe(409);
    expect((await setOwn(other, { ...period, delegateId: away.id })).status).toBe(409);
  });

  it.each([
    ['in the time zone of whoever sets it', 'Asia/Colombo', 'from 2030-01-10 00:00 to 2030-01-13 00:00 (Asia/Colombo)'],
    ['in UTC when no time zone is given', undefined, 'from 2030-01-09 18:30 to 2030-01-12 18:30 (UTC)'],
  ])('tells the cover the dates %s', async (_name, timeZone, expected) => {
    await createTeam(away, cover);
    const dates = { startsAt: '2030-01-09T18:30:00.000Z', endsAt: '2030-01-12T18:30:00.000Z' };
    await setOwn(away, { ...dates, delegateId: cover.id, timeZone }).expect(201);
    const [notification] = await db('notifications').where({ recipient_user_id: cover.id });
    expect(notification.body).toContain(expected);
  });

  it('says who loses their cover when the cover goes on leave too', async () => {
    await createTeam(away, cover, other);
    await setOwn(away, { ...period, delegateId: cover.id }).expect(201);
    const response = await setOwn(cover, { ...period, delegateId: other.id });
    expect(response.status).toBe(201);
    expect(response.body.leftWithoutCover.map((user) => user.id)).toEqual([away.id]);
  });

  it('can be ended early by the person or an admin, not by others', async () => {
    const id = await startDocument([forUser(away)]);
    const leave = await setLeave(away, cover);
    expect((await request(app).delete(`/users/me/leave/${leave.id}`).set(cover.auth)).status).toBe(404);
    expect((await request(app).delete(`/users/me/leave/${leave.id}`).set(away.auth)).status).toBe(204);
    expect((await act(cover, id, 'forward')).status).toBe(403);

    const second = await setLeave(away, cover);
    expect((await request(app).delete(`/admin/leave/${second.id}`).set(admin.auth)).status).toBe(204);
  });

  it('keeps the admin side to admins of the same company', async () => {
    expect((await request(app).get('/admin/leave').set(away.auth)).status).toBe(403);
    const elsewhere = await createTenant();
    const stranger = await createUser(elsewhere, { isAdmin: true });
    await setLeave(away, cover);
    expect((await request(app).get('/admin/leave').set(stranger.auth)).body).toEqual([]);
    const crossed = await request(app).post('/admin/leave').set(stranger.auth).send({ ...period, userId: away.id, delegateId: cover.id });
    expect(crossed.status).toBe(400);
    await removeTenants(elsewhere);
  });
});

it('names who acted, and for whom, in the document history', async () => {
  const id = await startDocument([forUser(away)]);
  await setLeave(away, cover);
  await act(cover, id, 'forward');
  const { body } = await request(app).get(`/instances/${id}/history`).set(submitter.auth);
  expect(body.auditLog.find((a) => a.action_type === 'forward')).toMatchObject({
    actor_name: cover.email,
    on_behalf_of_name: away.email,
  });
});
