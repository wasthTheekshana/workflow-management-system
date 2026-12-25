const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const request = require('supertest');
const app = require('../src/app');
const db = require('../src/config/db');
const { createTenant, createUser, createDocumentType, docxBuffer, removeTenants } = require('./helpers/fixtures');
const { png, dataUrl } = require('./helpers/png');

const PASSWORD = 'correct horse battery';

describe('signing an approval', () => {
  let tenantId;
  let admin;
  let sender;
  let first;
  let second;
  let cover;

  const send = (method, url, user, body) => request(app)[method](url).set(user.auth).send(body);
  const act = (id, action, user, body = {}) => send('post', `/instances/${id}/${action}`, user, body);
  const open = async (id, user = admin) => (await send('get', `/instances/${id}`, user).expect(200)).body;
  const signature = (extra = {}) => ({ password: PASSWORD, image: dataUrl(png()), ...extra });
  const by = (user, extra = {}) => ({ assignee_type: 'user', assignee_user_id: user.id, ...extra });

  async function start(stages, options = {}) {
    const { documentTypeId } = await createDocumentType(tenantId, admin.id, { stages, ...options });
    return (await send('post', '/instances', sender, { documentTypeId }).expect(201)).body;
  }

  beforeAll(async () => {
    tenantId = await createTenant();
    admin = await createUser(tenantId, { isAdmin: true });
    [sender, first, second, cover] = await Promise.all([1, 2, 3, 4].map(() => createUser(tenantId)));
    await db('users').where({ tenant_id: tenantId }).update({ password_hash: bcrypt.hashSync(PASSWORD, 4) });
    await db('users').where({ id: first.id }).update({ full_name: 'Nimali Perera' });
  });

  afterAll(async () => {
    await removeTenants(tenantId);
    await db.destroy();
  });

  it('is needed only at stages that ask for it', async () => {
    const { id } = await start([by(first), by(second, { require_signature: true })]);
    await act(id, 'forward', first).expect(200);
    const refused = await act(id, 'forward', second);
    expect(refused.status).toBe(400);
    expect(refused.body.error).toMatch(/signature/i);
    expect((await open(id)).status).toBe('in_progress');
    await act(id, 'forward', second, { signature: signature() }).expect(200);
    expect((await open(id)).status).toBe('completed');
  });

  it('refuses a wrong password, without signing the person out', async () => {
    const { id } = await start([by(first, { require_signature: true })]);
    const refused = await act(id, 'forward', first, { signature: signature({ password: 'wrong' }) });
    expect(refused.status).toBe(400);
    expect(refused.body.error).toMatch(/password/i);
    await act(id, 'forward', first, { signature: signature({ password: undefined }) }).expect(400);
    expect(await db('signatures').where({ workflow_instance_id: id })).toEqual([]);
    expect((await open(id)).status).toBe('in_progress');
  });

  it('stops guessing after ten wrong passwords', async () => {
    const guesser = await createUser(tenantId);
    await db('users').where({ id: guesser.id }).update({ password_hash: bcrypt.hashSync(PASSWORD, 4) });
    const { id } = await start([by(guesser, { require_signature: true })]);
    for (let i = 0; i < 10; i += 1) {
      await act(id, 'forward', guesser, { signature: signature({ password: `guess ${i}` }) }).expect(400);
    }
    await act(id, 'forward', guesser, { signature: signature() }).expect(429);
    // Nor can the guessing go on where the password is changed.
    const change = (body) => request(app).patch('/users/me').set(guesser.auth).send(body);
    await change({ newPassword: 'BrandNewPassword2', currentPassword: PASSWORD }).expect(429);
    await change({ fullName: 'Still Allowed' }).expect(200);
    // Others are not affected.
    const other = await start([by(first, { require_signature: true })]);
    await act(other.id, 'forward', first, { signature: signature() }).expect(200);
  });

  it('records who signed what, and when', async () => {
    const file = await docxBuffer('Contract');
    const { id } = await start([by(first, { name: 'Sign off', require_signature: true })], {
      contentFormat: 'docx',
      templatePayload: { file_path: 'unused.docx' },
    });
    await request(app).post(`/instances/${id}/versions`).set(first.auth).attach('file', file, 'contract.docx').expect(201);
    await act(id, 'forward', first, { signature: signature() }).expect(200);

    const [row] = await db('signatures').where({ workflow_instance_id: id });
    expect(row).toMatchObject({
      stage_order: 1,
      stage_name: 'Sign off',
      signer_id: first.id,
      signer_name: 'Nimali Perera',
      signer_email: first.email,
      on_behalf_of_id: null,
      version_number: 1,
      document_sha256: crypto.createHash('sha256').update(file).digest('hex'),
      voided_at: null,
    });
    expect(row.image.equals(png())).toBe(true);
    expect(row.ip_address).toBeTruthy();

    const { signatures } = await open(id, sender);
    expect(signatures).toEqual([
      expect.objectContaining({ stageOrder: 1, stageName: 'Sign off', signerName: 'Nimali Perera', isVoided: false, image: dataUrl(png()) }),
    ]);
    expect(JSON.stringify(signatures)).not.toContain(row.ip_address);
  });

  it('keeps the signature of someone who signs for a colleague on leave in their own name', async () => {
    const { id } = await start([by(second, { require_signature: true })]);
    await db('leave_covers').insert({
      tenant_id: tenantId,
      user_id: second.id,
      delegate_id: cover.id,
      starts_at: new Date(Date.now() - 1000),
      ends_at: new Date(Date.now() + 60000),
      created_by: admin.id,
    });
    await act(id, 'forward', cover, { signature: signature() }).expect(200);
    await db('leave_covers').where({ user_id: second.id }).del();
    const [row] = await db('signatures').where({ workflow_instance_id: id });
    expect(row).toMatchObject({ signer_id: cover.id, on_behalf_of_id: second.id });
  });

  it('no longer counts after the request is sent back', async () => {
    const { id } = await start([by(first, { require_signature: true }), by(second)]);
    await act(id, 'forward', first, { signature: signature() }).expect(200);
    await act(id, 'send-back', second).expect(200);
    expect((await open(id)).signatures.map((entry) => entry.isVoided)).toEqual([true]);
    await act(id, 'forward', first, { signature: signature() }).expect(200);
    expect((await open(id)).signatures.map((entry) => entry.isVoided)).toEqual([true, false]);
  });

  it('is asked of everyone where everyone must approve', async () => {
    const [group] = await db('groups').insert({ tenant_id: tenantId, name: 'Board' }).returning('id');
    await db('user_groups').insert([first, second].map((user) => ({ tenant_id: tenantId, user_id: user.id, group_id: group.id })));
    const { id } = await start([{ assignee_type: 'group', assignee_group_id: group.id, consensus_type: 'all', require_signature: true }]);
    await act(id, 'forward', first, { signature: signature() }).expect(200);
    await act(id, 'forward', second).expect(400);
    await act(id, 'forward', second, { signature: signature() }).expect(200);
    expect(await db('signatures').where({ workflow_instance_id: id })).toHaveLength(2);
  });

  describe('a saved signature', () => {
    it('can be saved, used and removed', async () => {
      const { id } = await start([by(first, { require_signature: true })]);
      const own = () => send('get', '/users/me/signature', first);
      expect((await own()).body).toEqual({ image: null });
      const withoutImage = await act(id, 'forward', first, { signature: { password: PASSWORD } });
      expect(withoutImage.status).toBe(400);
      await send('put', '/users/me/signature', first, { image: dataUrl(png()) }).expect(200);
      expect((await own()).body).toEqual({ image: dataUrl(png()) });
      expect((await send('get', '/users/me/signature', second)).body).toEqual({ image: null });
      await act(id, 'forward', first, { signature: { password: PASSWORD } }).expect(200);
      await send('delete', '/users/me/signature', first).expect(204);
      expect((await own()).body).toEqual({ image: null });
      expect(await db('signatures').where({ workflow_instance_id: id })).toHaveLength(1);
    });

    it.each([
      ['nothing', undefined],
      ['text', 'hello'],
      ['another kind of file', 'data:image/svg+xml;base64,PHN2Zy8+'],
      ['a file that only claims to be a PNG', dataUrl(Buffer.from('not a png at all, really not'))],
      ['a picture that is too large', dataUrl(png({ width: 5000, height: 10 }))],
      ['a picture that unpacks to more than it says', dataUrl(png({ pixels: Buffer.alloc(5_000_000) }))],
      ['a picture with missing lines', dataUrl(png({ pixels: Buffer.alloc(10) }))],
      ['an unusual kind of PNG', dataUrl(png({ interlace: 1 }))],
    ])('refuses %s', async (_what, image) => {
      await send('put', '/users/me/signature', first, { image }).expect(400);
    });
  });

  it('can be switched on in the workflow designer and for one-off steps', async () => {
    const { body: workflow } = await send('post', '/admin/workflow-templates', admin, { name: 'Contracts' });
    const stage = { name: 'Sign', assigneeType: 'user', assigneeUserId: first.id };
    const save = (stages) => send('put', `/admin/workflow-templates/${workflow.id}/stages`, admin, { stages });
    const { body } = await save([{ ...stage, requireSignature: true }, stage]).expect(200);
    expect(body.stages.map((row) => row.require_signature)).toEqual([true, false]);

    const created = await send('post', '/instances/from-document', admin, {
      name: 'Letter',
      contentFormat: 'richtext',
      content: JSON.stringify({ type: 'doc', content: [] }),
      stages: JSON.stringify([{ name: 'Sign', assigneeType: 'user', assigneeId: first.id, requireSignature: true }]),
    }).expect(201);
    expect((await open(created.body.id)).currentStage.require_signature).toBe(true);
  });
});
