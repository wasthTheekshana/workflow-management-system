const request = require('supertest');
const app = require('../src/app');
const db = require('../src/config/db');
const { createTenant, createUser, createDocumentType, removeTenants } = require('./helpers/fixtures');

// Someone who leaves a role or group must not keep deciding documents they
// had claimed as a member of it.
describe('leaving a role or group', () => {
  let tenantId;
  let admin;
  let member;

  beforeAll(async () => {
    tenantId = await createTenant();
    admin = await createUser(tenantId, { isAdmin: true });
  });

  beforeEach(async () => {
    member = await createUser(tenantId);
  });

  afterAll(async () => {
    await removeTenants(tenantId);
    await db.destroy();
  });

  async function setUp(kind, stage = {}) {
    const [team] = await db(`${kind}s`).insert({ tenant_id: tenantId, name: `${kind} ${member.id}` }).returning('*');
    await db(`user_${kind}s`).insert({ tenant_id: tenantId, user_id: member.id, [`${kind}_id`]: team.id });
    const { documentTypeId } = await createDocumentType(tenantId, admin.id, {
      stages: [{ assignee_type: kind, [`assignee_${kind}_id`]: team.id, ...stage }],
    });
    const { body } = await request(app).post('/instances').set(admin.auth).send({ documentTypeId });
    return { instanceId: body.id, memberUrl: `/admin/${kind}s/${team.id}/members/${member.id}` };
  }

  const act = (instanceId, action) => request(app).post(`/instances/${instanceId}/${action}`).set(member.auth).send({});
  const claimant = async (id) => (await db('workflow_instances').where({ id }).first()).claimed_by;

  it.each(['role', 'group'])('returns what they had claimed to the %s', async (kind) => {
    const { instanceId, memberUrl } = await setUp(kind);
    expect((await act(instanceId, 'claim')).status).toBe(200);

    expect((await request(app).delete(memberUrl).set(admin.auth)).status).toBe(204);

    expect(await claimant(instanceId)).toBeNull();
    expect((await act(instanceId, 'forward')).status).toBe(403);
    const release = await db('stage_actions').where({ workflow_instance_id: instanceId, action_type: 'unclaim' }).first();
    expect(release.actor_id).toBe(admin.id);
  });

  it('does the same when their level in the group no longer matches the stage', async () => {
    const { instanceId, memberUrl } = await setUp('group', { assignee_group_level: 1 });
    await act(instanceId, 'claim');
    await request(app).put(memberUrl).set(admin.auth).send({ level: 2 }).expect(204);
    expect(await claimant(instanceId)).toBeNull();
  });

  it('cannot claim a document while they are being removed', async () => {
    const { instanceId } = await setUp('group');
    const removal = await db.transaction();
    await removal('user_groups').where({ user_id: member.id }).del();

    const claim = act(instanceId, 'claim').then((response) => response);
    await new Promise((resolve) => setTimeout(resolve, 300));
    await removal.commit();

    expect((await claim).status).toBe(403);
    expect(await claimant(instanceId)).toBeNull();
  });

  it('cannot claim a document while they are being deactivated', async () => {
    const { instanceId } = await setUp('group');
    const deactivation = await db.transaction();
    await deactivation('users').where({ id: member.id }).update({ is_active: false });

    const claim = act(instanceId, 'claim').then((response) => response);
    await new Promise((resolve) => setTimeout(resolve, 300));
    await deactivation.commit();

    expect((await claim).status).toBe(403);
    expect(await claimant(instanceId)).toBeNull();
  });

  it('leaves a document alone that an admin gave them in person', async () => {
    const { instanceId, memberUrl } = await setUp('role');
    await request(app).post(`/admin/instances/${instanceId}/reassign`).set(admin.auth).send({ userId: member.id });
    await request(app).delete(memberUrl).set(admin.auth);
    expect(await claimant(instanceId)).toBe(member.id);
  });
});
