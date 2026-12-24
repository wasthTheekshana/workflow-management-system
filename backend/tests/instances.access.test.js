const request = require('supertest');
const app = require('../src/app');
const db = require('../src/config/db');
const { createTenant, createUser, createDocumentType, removeTenants } = require('./helpers/fixtures');

// Every way of reading an instance or its files. An uninvolved colleague must
// be refused by all of them, not just by the comments endpoint.
const READ_PATHS = [
  '',
  '/history',
  '/versions',
  '/diff',
  '/stage-approvals',
  '/current-content',
  '/current-file',
  '/edit-config',
  '/attachments',
  '/attachments/00000000-0000-4000-8000-000000000000/download',
  '/comments',
];

describe('who can open a workflow instance', () => {
  let tenantId;
  let admin;
  let creator;
  let approver;
  let laterApprover;
  let outsider;
  let instanceId;

  beforeAll(async () => {
    tenantId = await createTenant();
    admin = await createUser(tenantId, { isAdmin: true });
    creator = await createUser(tenantId);
    approver = await createUser(tenantId);
    laterApprover = await createUser(tenantId);
    outsider = await createUser(tenantId);
    const { documentTypeId } = await createDocumentType(tenantId, admin.id, {
      stages: [
        { assignee_type: 'user', assignee_user_id: approver.id },
        { assignee_type: 'user', assignee_user_id: laterApprover.id },
      ],
    });
    const started = await request(app).post('/instances').set(creator.auth).send({ documentTypeId });
    instanceId = started.body.id;
  });

  afterAll(() => removeTenants(tenantId));

  it.each(READ_PATHS)('refuses an uninvolved colleague: GET /instances/:id%s', async (path) => {
    const res = await request(app).get(`/instances/${instanceId}${path}`).set(outsider.auth);
    expect(res.status).toBe(403);
  });

  it('refuses an attachment upload from an uninvolved colleague', async () => {
    const res = await request(app)
      .post(`/instances/${instanceId}/attachments`)
      .set(outsider.auth)
      .attach('file', Buffer.from('hello'), 'note.txt');
    expect(res.status).toBe(403);
    expect(await db('instance_attachments').where({ workflow_instance_id: instanceId })).toHaveLength(0);
  });

  it('allows the submitter, the current approver and an admin', async () => {
    for (const user of [creator, approver, admin]) {
      const res = await request(app).get(`/instances/${instanceId}`).set(user.auth);
      expect(res.status).toBe(200);
    }
  });

  it('opens to the next approver only when the document reaches them, and stays open to those who acted', async () => {
    const before = await request(app).get(`/instances/${instanceId}`).set(laterApprover.auth);
    expect(before.status).toBe(403);

    await request(app).post(`/instances/${instanceId}/forward`).set(approver.auth).expect(200);

    const after = await request(app).get(`/instances/${instanceId}`).set(laterApprover.auth);
    expect(after.status).toBe(200);
    const pastApprover = await request(app).get(`/instances/${instanceId}`).set(approver.auth);
    expect(pastApprover.status).toBe(200);
  });
});

describe('access through a group-assigned stage', () => {
  let tenantId;
  let senior;
  let otherSenior;
  let junior;
  let instanceId;

  beforeAll(async () => {
    tenantId = await createTenant();
    const creator = await createUser(tenantId);
    senior = await createUser(tenantId);
    otherSenior = await createUser(tenantId);
    junior = await createUser(tenantId);
    const [group] = await db('groups').insert({ tenant_id: tenantId, name: 'HR' }).returning('*');
    await db('user_groups').insert([
      { tenant_id: tenantId, group_id: group.id, user_id: senior.id, level: 2 },
      { tenant_id: tenantId, group_id: group.id, user_id: otherSenior.id, level: 2 },
      { tenant_id: tenantId, group_id: group.id, user_id: junior.id, level: 1 },
    ]);
    const { documentTypeId } = await createDocumentType(tenantId, creator.id, {
      stages: [{ assignee_type: 'group', assignee_group_id: group.id, assignee_group_level: 2 }],
    });
    const started = await request(app).post('/instances').set(creator.auth).send({ documentTypeId });
    instanceId = started.body.id;
  });

  afterAll(async () => {
    await removeTenants(tenantId);
    await db.destroy();
  });

  it('refuses a group member below the level the stage requires', async () => {
    const res = await request(app).get(`/instances/${instanceId}`).set(junior.auth);
    expect(res.status).toBe(403);
  });

  it('keeps the document readable for the rest of the pool after one member claims it', async () => {
    await request(app).post(`/instances/${instanceId}/claim`).set(senior.auth).expect(200);
    const res = await request(app).get(`/instances/${instanceId}`).set(otherSenior.auth);
    expect(res.status).toBe(200);
  });
});
