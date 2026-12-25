const request = require('supertest');
const app = require('../src/app');
const db = require('../src/config/db');
const { createTenant, createUser, createDocumentType, removeTenants } = require('./helpers/fixtures');

describe('managing roles', () => {
  let tenantId;
  let otherTenantId;
  let admin;
  let member;
  let foreigner;

  const createRole = (name) => request(app).post('/admin/roles').set(admin.auth).send({ name });

  beforeAll(async () => {
    tenantId = await createTenant();
    otherTenantId = await createTenant();
    admin = await createUser(tenantId, { isAdmin: true });
    member = await createUser(tenantId);
    foreigner = await createUser(otherTenantId, { isAdmin: true });
  });

  afterAll(async () => {
    await removeTenants(tenantId, otherTenantId);
    await db.destroy();
  });

  it('creates a role, gives it to a user, and that user can then claim a role stage', async () => {
    const role = await createRole('Finance');
    expect(role.status).toBe(201);
    await request(app).post(`/admin/roles/${role.body.id}/members`).set(admin.auth).send({ userId: member.id }).expect(204);

    const detail = await request(app).get(`/admin/roles/${role.body.id}`).set(admin.auth);
    expect(detail.body.members.map((m) => m.id)).toEqual([member.id]);
    const list = await request(app).get('/admin/roles').set(admin.auth);
    expect(list.body.find((r) => r.id === role.body.id).memberCount).toBe(1);

    const { documentTypeId } = await createDocumentType(tenantId, admin.id, {
      stages: [{ assignee_type: 'role', assignee_role_id: role.body.id }],
    });
    const started = await request(app).post('/instances').set(admin.auth).send({ documentTypeId });
    await request(app).post(`/instances/${started.body.id}/claim`).set(member.auth).expect(200);
  });

  it('removes a member and renames a role', async () => {
    const role = await createRole('Legal');
    await request(app).post(`/admin/roles/${role.body.id}/members`).set(admin.auth).send({ userId: member.id }).expect(204);
    await request(app).delete(`/admin/roles/${role.body.id}/members/${member.id}`).set(admin.auth).expect(204);
    const renamed = await request(app).put(`/admin/roles/${role.body.id}`).set(admin.auth).send({ name: 'Legal team' });
    expect(renamed.body.name).toBe('Legal team');
    const detail = await request(app).get(`/admin/roles/${role.body.id}`).set(admin.auth);
    expect(detail.body.members).toEqual([]);
  });

  it('refuses a duplicate name, and blank names', async () => {
    await createRole('Procurement').expect(201);
    await createRole('Procurement').expect(400);
    await createRole('  ').expect(400);
  });

  it('deletes an unused role but not one a workflow stage needs', async () => {
    const unused = await createRole('Temporary');
    await request(app).delete(`/admin/roles/${unused.body.id}`).set(admin.auth).expect(204);

    const used = await createRole('Director');
    await createDocumentType(tenantId, admin.id, {
      stages: [{ assignee_type: 'role', assignee_role_id: used.body.id }],
    });
    await request(app).delete(`/admin/roles/${used.body.id}`).set(admin.auth).expect(409);
  });

  it('is limited to admins of the same company', async () => {
    const role = await createRole('Private');
    await request(app).post('/admin/roles').set(member.auth).send({ name: 'Nope' }).expect(403);
    await request(app).get(`/admin/roles/${role.body.id}`).set(foreigner.auth).expect(404);
    await request(app)
      .post(`/admin/roles/${role.body.id}/members`)
      .set(admin.auth)
      .send({ userId: foreigner.id })
      .expect(400);
  });
});
