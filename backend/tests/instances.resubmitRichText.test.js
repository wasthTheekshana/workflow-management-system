const request = require('supertest');
const app = require('../src/app');
const db = require('../src/config/db');
const { createTenant, createUser, createDocumentType, richText, removeTenants } = require('./helpers/fixtures');

describe('resubmitting an edited rich-text document', () => {
  let tenantId;

  afterAll(async () => {
    await removeTenants(tenantId);
    await db.destroy();
  });

  it('carries the latest edited content into the new instance', async () => {
    tenantId = await createTenant();
    const creator = await createUser(tenantId);
    const approver = await createUser(tenantId);
    const { documentTypeId } = await createDocumentType(tenantId, creator.id, {
      stages: [{ assignee_type: 'user', assignee_user_id: approver.id }],
    });
    const started = await request(app).post('/instances').set(creator.auth).send({ documentTypeId });
    const edited = richText('Edited by the approver');
    await request(app)
      .post(`/instances/${started.body.id}/content-versions`)
      .set(approver.auth)
      .send({ content: edited })
      .expect(201);
    await request(app).post(`/instances/${started.body.id}/reject`).set(approver.auth).send({}).expect(200);

    const resubmitted = await request(app).post(`/instances/${started.body.id}/resubmit`).set(creator.auth);

    expect(resubmitted.status).toBe(201);
    const content = await request(app).get(`/instances/${resubmitted.body.id}/current-content`).set(creator.auth);
    expect(content.body.content).toEqual(edited);
  });
});
