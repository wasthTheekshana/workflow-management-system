const bcrypt = require('bcryptjs');
const request = require('supertest');
const app = require('../src/app');
const db = require('../src/config/db');
const { requestPasswordReset } = require('../src/services/authService');
const { createTenant, createUser, createDocumentType, removeTenants } = require('./helpers/fixtures');

describe('deactivating a user who has left', () => {
  let tenantId;
  let admin;
  let leaver;
  let colleague;

  const setActive = (user, isActive, as = admin) =>
    request(app).patch(`/admin/users/${user.id}`).set(as.auth).send({ isActive });
  const groupOf = async (...members) => {
    const [group] = await db('groups').insert({ tenant_id: tenantId, name: 'Team' }).returning('*');
    await db('user_groups').insert(members.map((u) => ({ tenant_id: tenantId, group_id: group.id, user_id: u.id })));
    return group.id;
  };
  const start = async (stages) => {
    const { documentTypeId } = await createDocumentType(tenantId, admin.id, { stages });
    return (await request(app).post('/instances').set(admin.auth).send({ documentTypeId })).body.id;
  };

  beforeEach(async () => {
    tenantId = await createTenant();
    admin = await createUser(tenantId, { isAdmin: true });
    leaver = await createUser(tenantId);
    colleague = await createUser(tenantId);
  });

  afterEach(() => removeTenants(tenantId));
  afterAll(() => db.destroy());

  it('ends their existing session immediately and blocks login until reactivated', async () => {
    const password_hash = await bcrypt.hash('password123', 4);
    await db('users').where({ id: leaver.id }).update({ password_hash });
    const login = () => request(app).post('/auth/login').send({ email: leaver.email, password: 'password123' });
    await login().expect(200);
    await request(app).get('/instances/my-tasks').set(leaver.auth).expect(200);

    const res = await setActive(leaver, false);
    expect(res.status).toBe(200);
    expect(res.body.is_active).toBe(false);

    await request(app).get('/instances/my-tasks').set(leaver.auth).expect(401);
    await login().expect(401);

    await setActive(leaver, true).expect(200);
    await login().expect(200);
  });

  it('sends them no password reset email', async () => {
    await setActive(leaver, false).expect(200);
    const sendMail = jest.fn().mockResolvedValue();
    await requestPasswordReset(leaver.email, sendMail);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('does not let an admin lock themselves out, or a non-admin do this', async () => {
    await setActive(admin, false).expect(400);
    await setActive(colleague, false, leaver).expect(403);
  });

  it('returns a document they had claimed to the pool', async () => {
    const groupId = await groupOf(leaver, colleague);
    const id = await start([{ assignee_type: 'group', assignee_group_id: groupId }]);
    await request(app).post(`/instances/${id}/claim`).set(leaver.auth).expect(200);
    await setActive(leaver, false).expect(200);
    await request(app).post(`/instances/${id}/claim`).set(colleague.auth).expect(200);
  });

  it('no longer waits for them on an everyone-must-approve stage', async () => {
    const groupId = await groupOf(leaver, colleague);
    const id = await start([{ assignee_type: 'group', assignee_group_id: groupId, consensus_type: 'all' }]);
    await setActive(leaver, false).expect(200);
    const res = await request(app).post(`/instances/${id}/forward`).set(colleague.auth);
    expect(res.body.status).toBe('completed');
  });

  it('moves a document on when everyone else had already approved', async () => {
    const groupId = await groupOf(leaver, colleague);
    const id = await start([{ assignee_type: 'group', assignee_group_id: groupId, consensus_type: 'all' }]);
    await request(app).post(`/instances/${id}/forward`).set(colleague.auth).expect(200);
    await setActive(leaver, false).expect(200);
    const instance = await db('workflow_instances').where({ id }).first();
    expect(instance.status).toBe('completed');
  });

  it('tells the admin how many running documents only they could act on', async () => {
    await start([{ assignee_type: 'user', assignee_user_id: leaver.id }]);
    const res = await setActive(leaver, false);
    expect(res.body.blockedInstanceCount).toBe(1);
  });

  it('counts an unclaimed group document when they were the only member who could take it', async () => {
    await start([{ assignee_type: 'group', assignee_group_id: await groupOf(leaver) }]);
    const res = await setActive(leaver, false);
    expect(res.body.blockedInstanceCount).toBe(1);
  });

  it('counts nothing when colleagues in the group can still act', async () => {
    await start([{ assignee_type: 'group', assignee_group_id: await groupOf(leaver, colleague) }]);
    const res = await setActive(leaver, false);
    expect(res.body.blockedInstanceCount).toBe(0);
  });

  it('cannot be given new work', async () => {
    const id = await start([{ assignee_type: 'user', assignee_user_id: colleague.id }]);
    await setActive(leaver, false).expect(200);
    await request(app).post(`/admin/instances/${id}/reassign`).set(admin.auth).send({ userId: leaver.id }).expect(400);

    const template = await request(app).post('/admin/workflow-templates').set(admin.auth).send({ name: 'New' });
    await request(app)
      .post(`/admin/workflow-templates/${template.body.id}/stages`)
      .set(admin.auth)
      .send({ stageOrder: 1, name: 'S', assigneeType: 'user', assigneeUserId: leaver.id })
      .expect(400);

    const visible = await request(app).get('/users/visible').set(admin.auth);
    expect(visible.body.map((u) => u.id)).not.toContain(leaver.id);
  });
});
