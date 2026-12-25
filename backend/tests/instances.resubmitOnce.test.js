const request = require('supertest');
const app = require('../src/app');
const db = require('../src/config/db');
const { createTenant, createUser, createDocumentType, removeTenants } = require('./helpers/fixtures');

describe('resubmitting a document only once', () => {
  let tenantId;
  let submitter;
  let approver;
  let documentTypeId;

  beforeAll(async () => {
    tenantId = await createTenant();
    submitter = await createUser(tenantId);
    approver = await createUser(tenantId);
    ({ documentTypeId } = await createDocumentType(tenantId, submitter.id, {
      stages: [{ assignee_type: 'user', assignee_user_id: approver.id }],
    }));
  });

  afterAll(async () => {
    await removeTenants(tenantId);
    await db.destroy();
  });

  const send = (method, url, user, body = {}) => request(app)[method](url).set(user.auth).send(body);
  const reject = (id) => send('post', `/instances/${id}/reject`, approver).expect(200);
  const resubmit = (id) => send('post', `/instances/${id}/resubmit`, submitter);

  async function startRejected() {
    const { body } = await send('post', '/instances', submitter, { documentTypeId });
    await reject(body.id);
    return body.id;
  }

  it('refuses the second time and names the new one', async () => {
    const id = await startRejected();
    const { body: created } = await resubmit(id).expect(201);
    const second = await resubmit(id);
    expect(second.status).toBe(409);
    expect(second.body.error).toContain(`WF-${String(created.ticket_number).padStart(6, '0')}`);
  });

  it('makes one new document when the button is pressed twice', async () => {
    const id = await startRejected();
    const answers = await Promise.all([resubmit(id), resubmit(id)]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([201, 409]);
  });

  it('shows on each document where the other is', async () => {
    const id = await startRejected();
    expect((await send('get', `/instances/${id}`, submitter)).body).toMatchObject({ resubmittedAs: null, resubmittedFrom: null });
    const { body: created } = await resubmit(id);

    const before = await send('get', `/instances/${id}`, submitter);
    expect(before.body.resubmittedAs).toEqual({ id: created.id, ticket_number: created.ticket_number });
    const after = await send('get', `/instances/${created.id}`, submitter);
    expect(after.body.resubmittedFrom).toEqual({ id, ticket_number: before.body.ticket_number });
  });

  it('allows the new one to be resubmitted when it is rejected too', async () => {
    const { body: created } = await resubmit(await startRejected());
    await reject(created.id);
    await resubmit(created.id).expect(201);
  });
});
