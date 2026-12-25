const bcrypt = require('bcryptjs');
const request = require('supertest');
const app = require('../src/app');
const db = require('../src/config/db');
const { createTenant, createUser, createDocumentType, removeTenants } = require('./helpers/fixtures');
const { png, dataUrl } = require('./helpers/png');
const { describeCertificate } = require('../src/services/certificateService');

const PASSWORD = 'correct horse battery';

describe('approval certificate', () => {
  let tenantId;
  let admin;
  let sender;
  let manager;
  let director;
  let outsider;
  let workflow;
  let type;
  let cost;

  const send = (method, url, user, body) => request(app)[method](url).set(user.auth).send(body);
  const act = (id, action, user, body = {}) => send('post', `/instances/${id}/${action}`, user, body);
  const certificate = (id, user, query = 'timeZone=Asia/Colombo') =>
    request(app)
      .get(`/instances/${id}/certificate?${query}`)
      .set(user.auth)
      .buffer()
      .parse((res, done) => {
        const parts = [];
        res.on('data', (part) => parts.push(part));
        res.on('end', () => done(null, Buffer.concat(parts)));
      });

  beforeAll(async () => {
    tenantId = await createTenant();
    admin = await createUser(tenantId, { isAdmin: true });
    [sender, manager, director, outsider] = await Promise.all([1, 2, 3, 4].map(() => createUser(tenantId)));
    await db('users').where({ tenant_id: tenantId }).update({ password_hash: bcrypt.hashSync(PASSWORD, 4) });
    await db('users').where({ id: manager.id }).update({ full_name: 'නිමාලි පෙරේරා' });
    workflow = (await send('post', '/admin/workflow-templates', admin, { name: 'Purchases' })).body;
    type = (
      await send('post', '/admin/document-types', admin, {
        name: 'Purchase request',
        workflowTemplateId: workflow.id,
        formFields: [
          { label: 'Cost', type: 'amount', currency: 'LKR' },
          { label: 'Reason', type: 'long_text' },
        ],
      })
    ).body;
    cost = type.form_fields[0].id;
    await send('put', `/admin/workflow-templates/${workflow.id}/stages`, admin, {
      stages: [
        { name: 'Manager', assigneeType: 'user', assigneeUserId: manager.id, requireSignature: true },
        { name: 'Finance', assigneeType: 'user', assigneeUserId: outsider.id, conditions: { match: 'all', rules: [{ fieldId: cost, operator: 'gt', value: 1000 }] } },
        { name: 'Director', assigneeType: 'user', assigneeUserId: director.id },
      ],
    }).expect(200);
  });

  afterAll(async () => {
    await removeTenants(tenantId);
    await db.destroy();
  });

  async function start(formValues = { [cost]: 10 }) {
    return (await send('post', '/instances', sender, { documentTypeId: type.id, formValues }).expect(201)).body.id;
  }
  const sign = (id) => act(id, 'forward', manager, { comment: 'Fine', signature: { password: PASSWORD, image: dataUrl(png()) } }).expect(200);

  it('says who approved what and when', async () => {
    const id = await start();
    await sign(id);
    await act(id, 'forward', director).expect(200);
    const details = await describeCertificate(tenantId, id);
    expect(details).toMatchObject({ documentTypeName: 'Purchase request', senderName: sender.email });
    expect(details.finishedAt).toBeInstanceOf(Date);
    expect(details.stages).toEqual([
      expect.objectContaining({
        name: 'Manager',
        applies: true,
        approvals: [
          expect.objectContaining({ name: 'නිමාලි පෙරේරා', email: manager.email, comment: 'Fine', onBehalfOfName: null, signature: expect.objectContaining({ isUnchanged: true }) }),
        ],
      }),
      expect.objectContaining({ name: 'Finance', applies: false, approvals: [] }),
      expect.objectContaining({ name: 'Director', applies: true, approvals: [expect.objectContaining({ email: director.email, signature: null })] }),
    ]);
  });

  it('is a PDF everyone involved can download', async () => {
    const id = await start({ [cost]: 10, [type.form_fields[1].id]: 'ශ්‍රී ලංකා தமிழ் 😀 漢字 '.repeat(200) });
    await sign(id);
    await act(id, 'forward', director).expect(200);
    for (const user of [sender, director, admin]) {
      const response = await certificate(id, user);
      expect(response.status).toBe(200);
      expect(response.headers['content-type']).toBe('application/pdf');
      expect(response.headers['content-disposition']).toMatch(/WF-\d{6}\.pdf/);
      expect(response.body.subarray(0, 5).toString()).toBe('%PDF-');
      expect(response.body.length).toBeGreaterThan(5000);
    }
    expect((await certificate(id, outsider)).status).toBe(403);
    expect((await certificate(id, sender, 'timeZone=Mars')).status).toBe(400);
    // Three PDFs with long answers take a while on a busy computer.
  }, 20000);

  it('exists only once everything is approved', async () => {
    const id = await start();
    expect((await certificate(id, sender)).status).toBe(400);
    await act(id, 'reject', manager).expect(200);
    expect((await certificate(id, sender)).status).toBe(400);
  });

  it('leaves out approvals from before the request was sent back', async () => {
    const id = await start();
    await sign(id);
    await act(id, 'send-back', director).expect(200);
    await sign(id);
    await act(id, 'forward', director).expect(200);
    const { stages } = await describeCertificate(tenantId, id);
    expect(stages[0].approvals).toHaveLength(1);
  });

  it('tells when the document was changed after it was signed', async () => {
    const flow = await createDocumentType(tenantId, admin.id, {
      stages: [
        { assignee_type: 'user', assignee_user_id: manager.id, require_signature: true },
        { assignee_type: 'user', assignee_user_id: director.id },
      ],
    });
    const { body } = await send('post', '/instances', sender, { documentTypeId: flow.documentTypeId }).expect(201);
    await sign(body.id);
    await send('post', `/instances/${body.id}/content-versions`, director, { content: { type: 'doc', content: [] } }).expect(201);
    await act(body.id, 'forward', director).expect(200);
    const details = await describeCertificate(tenantId, body.id);
    expect(details.stages[0].approvals[0].signature).toMatchObject({ isUnchanged: false });
    expect(details.document).toEqual({ versionNumber: 1, sha256: expect.stringMatching(/^[0-9a-f]{64}$/) });
  });

  it('uses the history for documents approved before approvals were kept', async () => {
    const id = await start();
    await sign(id);
    await act(id, 'forward', director).expect(200);
    await db('instance_stage_approvals').where({ workflow_instance_id: id }).del();
    const { stages } = await describeCertificate(tenantId, id);
    expect(stages[2].approvals).toEqual([expect.objectContaining({ email: director.email })]);
  });
});
