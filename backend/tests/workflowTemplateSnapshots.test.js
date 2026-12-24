const request = require('supertest');
const app = require('../src/app');
const db = require('../src/config/db');
const { createTenant, createUser, createDocumentType, removeTenants } = require('./helpers/fixtures');

describe('editing a workflow while documents are running', () => {
  let tenantId;
  let admin;
  let creator;
  let original;
  let replacement;
  let documentTypeId;
  let templateId;
  let runningId;

  const start = async () =>
    (await request(app).post('/instances').set(creator.auth).send({ documentTypeId }).expect(201)).body.id;
  const editStage1 = (assignee, extra = {}) =>
    request(app)
      .patch(`/admin/workflow-templates/${templateId}/stages/1`)
      .set(admin.auth)
      .send({ name: 'Renamed', assigneeType: 'user', assigneeUserId: assignee.id, ...extra });

  beforeEach(async () => {
    tenantId = await createTenant();
    admin = await createUser(tenantId, { isAdmin: true });
    creator = await createUser(tenantId);
    original = await createUser(tenantId);
    replacement = await createUser(tenantId);
    const created = await createDocumentType(tenantId, admin.id, {
      stages: [{ assignee_type: 'user', assignee_user_id: original.id }],
    });
    documentTypeId = created.documentTypeId;
    templateId = created.workflowTemplateId;
    runningId = await start();
  });

  afterEach(() => removeTenants(tenantId));
  afterAll(() => db.destroy());

  it('keeps the approver and stage a running document started with', async () => {
    await editStage1(replacement).expect(200);
    const running = await request(app).get(`/instances/${runningId}`).set(creator.auth);
    expect(running.body.currentStage.name).toBe('Stage 1');
    expect(running.body.currentStage.assignee_user_id).toBe(original.id);
    await request(app).post(`/instances/${runningId}/forward`).set(replacement.auth).expect(403);
    await request(app).post(`/instances/${runningId}/forward`).set(original.auth).expect(200);
  });

  it('uses the edited workflow for documents started afterwards', async () => {
    await editStage1(replacement).expect(200);
    const newId = await start();
    const res = await request(app).get(`/instances/${newId}`).set(creator.auth);
    expect(res.body.currentStage.name).toBe('Renamed');
    expect(res.body.currentStage.assignee_user_id).toBe(replacement.id);
  });

  it('does not lengthen a running document when a stage is added', async () => {
    await request(app)
      .post(`/admin/workflow-templates/${templateId}/stages`)
      .set(admin.auth)
      .send({ stageOrder: 2, name: 'Extra', assigneeType: 'user', assigneeUserId: replacement.id })
      .expect(201);
    const res = await request(app).post(`/instances/${runningId}/forward`).set(original.auth);
    expect(res.body.status).toBe('completed');
  });

  it('restarts a rejected document under the current workflow', async () => {
    await editStage1(replacement).expect(200);
    await request(app).post(`/instances/${runningId}/reject`).set(original.auth).expect(200);
    const resubmitted = await request(app).post(`/instances/${runningId}/resubmit`).set(creator.auth).expect(201);
    const res = await request(app).get(`/instances/${resubmitted.body.id}`).set(creator.auth);
    expect(res.body.currentStage.assignee_user_id).toBe(replacement.id);
  });

  it('shows admins one workflow, not its internal copies', async () => {
    await editStage1(replacement).expect(200);
    const list = await request(app).get('/admin/workflow-templates').set(admin.auth);
    expect(list.body.map((t) => t.id)).toEqual([templateId]);

    const { workflow_template_id: copyId } = await db('workflow_instances').where({ id: runningId }).first();
    expect(copyId).not.toBe(templateId);
    await request(app)
      .patch(`/admin/workflow-templates/${copyId}/stages/1`)
      .set(admin.auth)
      .send({ name: 'Tampered', assigneeType: 'user', assigneeUserId: replacement.id })
      .expect(404);
  });

  it('counts documents from before and after an edit under the same workflow in analytics', async () => {
    await editStage1(replacement).expect(200);
    await start();
    for (const query of ['', `?workflowTemplateId=${templateId}`]) {
      const res = await request(app).get(`/admin/analytics${query}`).set(admin.auth);
      expect(res.body.templateMetrics).toHaveLength(1);
      expect(res.body.templateMetrics[0].totalInstances).toBe(2);
      expect(res.body.stageMetrics).toHaveLength(1);
      expect(res.body.stageMetrics[0].activeQueueCount).toBe(2);
    }
  });

  it('still allows deleting a group that only finished documents used', async () => {
    const [group] = await db('groups').insert({ tenant_id: tenantId, name: 'Old team' }).returning('*');
    await db('user_groups').insert({ tenant_id: tenantId, group_id: group.id, user_id: original.id });
    await editStage1(original, { assigneeType: 'group', assigneeGroupId: group.id }).expect(200);
    const id = await start();
    await request(app).post(`/instances/${id}/claim`).set(original.auth).expect(200);
    await request(app).post(`/instances/${id}/forward`).set(original.auth).expect(200);
    await editStage1(replacement).expect(200);

    await request(app).delete(`/admin/groups/${group.id}`).set(admin.auth).expect(204);
  });
});
