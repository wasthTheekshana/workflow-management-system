const request = require('supertest');
const app = require('../src/app');
const db = require('../src/config/db');
const { createTenant, createUser, createDocumentType, richText, removeTenants } = require('./helpers/fixtures');

const statuses = (responses) => responses.map((r) => r.status).sort();

describe('people acting on the same document at the same moment', () => {
  let tenantId;
  let creator;
  let users;

  const start = async (stages) => {
    const { documentTypeId } = await createDocumentType(tenantId, creator.id, { stages });
    const res = await request(app).post('/instances').set(creator.auth).send({ documentTypeId });
    return res.body.id;
  };
  const actions = (instanceId, type) =>
    db('stage_actions').where({ workflow_instance_id: instanceId, action_type: type });
  const post = (instanceId, action, user, body = {}) =>
    request(app).post(`/instances/${instanceId}/${action}`).set(user.auth).send(body);

  beforeAll(async () => {
    tenantId = await createTenant();
    creator = await createUser(tenantId);
    users = [await createUser(tenantId), await createUser(tenantId), await createUser(tenantId)];
  });

  afterAll(async () => {
    await removeTenants(tenantId);
    await db.destroy();
  });

  async function groupStage(consensusType) {
    const [group] = await db('groups').insert({ tenant_id: tenantId, name: `G ${Math.random()}` }).returning('*');
    await db('user_groups').insert(users.map((u) => ({ tenant_id: tenantId, group_id: group.id, user_id: u.id })));
    return { assignee_type: 'group', assignee_group_id: group.id, consensus_type: consensusType };
  }

  it('lets only one of several simultaneous claims succeed', async () => {
    const id = await start([await groupStage('single')]);
    const responses = await Promise.all(users.map((u) => post(id, 'claim', u)));
    expect(statuses(responses)).toEqual([200, 400, 400]);
    expect(await actions(id, 'claim')).toHaveLength(1);
  });

  it('advances one stage, once, when the last approvals arrive together', async () => {
    const id = await start([await groupStage('all'), { assignee_type: 'user', assignee_user_id: creator.id }]);
    const responses = await Promise.all(users.map((u) => post(id, 'forward', u)));
    expect(statuses(responses)).toEqual([200, 200, 200]);
    const instance = await db('workflow_instances').where({ id }).first();
    expect(instance.current_stage_order).toBe(2);
    expect(await actions(id, 'forward')).toHaveLength(1);
  });

  it('accepts either the approval or the rejection, not both', async () => {
    const id = await start([await groupStage('any')]);
    const responses = await Promise.all([post(id, 'forward', users[0]), post(id, 'reject', users[1])]);
    expect(statuses(responses)).toEqual([200, 400]);
    const decided = (await actions(id, 'forward')).length + (await actions(id, 'reject')).length;
    expect(decided).toBe(1);
  });

  it('does not let a double-click approve the next stage too', async () => {
    const mine = { assignee_type: 'user', assignee_user_id: users[0].id };
    const id = await start([mine, mine, mine]);
    const responses = await Promise.all([
      post(id, 'forward', users[0], { expectedStageOrder: 1 }),
      post(id, 'forward', users[0], { expectedStageOrder: 1 }),
    ]);
    expect(statuses(responses)).toEqual([200, 409]);
    const instance = await db('workflow_instances').where({ id }).first();
    expect(instance.current_stage_order).toBe(2);
  });

  it.each(['send-back', 'reject'])('refuses a stale %s after the document has moved on', async (action) => {
    const mine = { assignee_type: 'user', assignee_user_id: users[0].id };
    const id = await start([mine, mine]);
    await post(id, 'forward', users[0]).expect(200);
    const res = await post(id, action, users[0], { expectedStageOrder: 1 });
    expect(res.status).toBe(409);
  });

  it('numbers simultaneous edits as separate versions', async () => {
    const id = await start([{ assignee_type: 'user', assignee_user_id: users[0].id }]);
    const responses = await Promise.all(
      ['a', 'b', 'c'].map((text) => post(id, 'content-versions', users[0], { content: richText(text) })),
    );
    expect(statuses(responses)).toEqual([201, 201, 201]);
    expect(responses.map((r) => r.body.version_number).sort()).toEqual([1, 2, 3]);
  });

  it('leaves nothing half-done when a step fails partway', async () => {
    const id = await start([
      { assignee_type: 'user', assignee_user_id: users[0].id },
      { assignee_type: 'user', assignee_user_id: users[1].id },
    ]);
    // Make the last write of the action (queuing the notification) fail.
    await db.raw(`
      CREATE FUNCTION test_fail_notification() RETURNS trigger AS $$
      BEGIN RAISE EXCEPTION 'simulated failure'; END; $$ LANGUAGE plpgsql;
      CREATE TRIGGER test_fail_notification BEFORE INSERT ON notifications
      FOR EACH ROW EXECUTE FUNCTION test_fail_notification();
    `);
    const errorLog = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const res = await post(id, 'forward', users[0]);
      expect(res.status).toBe(500);
    } finally {
      errorLog.mockRestore();
      await db.raw('DROP TRIGGER test_fail_notification ON notifications; DROP FUNCTION test_fail_notification();');
    }
    const instance = await db('workflow_instances').where({ id }).first();
    expect(instance.current_stage_order).toBe(1);
    expect(await actions(id, 'forward')).toHaveLength(0);
    expect(await db('instance_stage_approvals').where({ workflow_instance_id: id })).toHaveLength(0);
  });
});
