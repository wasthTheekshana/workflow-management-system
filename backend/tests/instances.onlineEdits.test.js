const http = require('http');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const app = require('../src/app');
const db = require('../src/config/db');
const { validateEnv } = require('../src/config/env');
const { extractDocxText } = require('../src/services/documentTextService');
const { readStoredFile } = require('../src/services/fileStorageService');
const { createTenant, createUser, createDocumentType, docxBuffer, removeTenants } = require('./helpers/fixtures');

// Stands in for the OnlyOffice Document Server. Its replies follow what the
// real server (9.x) was seen to do: 0 = saving, file follows in a callback;
// 1 = no such session; 3 = busy closing; 4 = nothing new since the last
// forced save, which is ALSO the answer while that save is still on its way.
let documentServer;
let commands;
let onForceSave;
let savedFile;

// Long enough for a save to arrive on a busy computer. Tests of a save that
// never arrives use the short one, so they do not have to wait for it.
const SAVE_TIMEOUT_MS = 5000;
const SHORT_SAVE_TIMEOUT_MS = 700;
jest.setTimeout(15000);

const originalEnv = { ...process.env };

let tenantId;
let admin;
let submitter;
let editor;
let approver;

beforeAll(async () => {
  documentServer = http.createServer(async (req, res) => {
    if (req.url.startsWith('/coauthoring/CommandService.ashx')) {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const command = jwt.verify(JSON.parse(raw).token, validateEnv().onlyoffice.jwtSecret);
      commands.push(command);
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ key: command.key, error: await onForceSave(command) }));
      return;
    }
    res.end(savedFile);
  });
  await new Promise((resolve) => documentServer.listen(0, 'localhost', resolve));

  tenantId = await createTenant();
  [admin, submitter, editor, approver] = [
    await createUser(tenantId, { isAdmin: true }),
    await createUser(tenantId),
    await createUser(tenantId),
    await createUser(tenantId),
  ];
});

beforeEach(async () => {
  process.env.ONLYOFFICE_INTERNAL_URL = `http://localhost:${documentServer.address().port}`;
  process.env.ONLYOFFICE_SAVE_TIMEOUT_MS = String(SAVE_TIMEOUT_MS);
  commands = [];
  onForceSave = () => 4;
  savedFile = await docxBuffer('Edited online');
});

afterAll(async () => {
  process.env = originalEnv;
  await removeTenants(tenantId);
  await new Promise((resolve) => documentServer.close(resolve));
  await db.destroy();
});

async function startDocument(stages = [{ assignee_type: 'user', assignee_user_id: editor.id }, { assignee_type: 'user', assignee_user_id: approver.id }]) {
  const { documentTypeId } = await createDocumentType(tenantId, admin.id, { contentFormat: 'docx', stages });
  const response = await request(app).post('/instances').set(submitter.auth).send({ documentTypeId });
  return response.body.id;
}

async function openEditor(instanceId, user = editor) {
  const { body: config } = await request(app).get(`/instances/${instanceId}/edit-config`).set(user.auth);
  const { pathname, search } = new URL(config.editorConfig.callbackUrl);
  const session = {
    key: config.document.key,
    callback(payload) {
      const signed = { key: config.document.key, ...payload };
      const relay = jwt.sign({ payload: signed }, validateEnv().onlyoffice.jwtSecret, { algorithm: 'HS256' });
      return request(app).post(`${pathname}${search}`).set('Authorization', `Bearer ${relay}`).send(signed);
    },
    save(status, extra = {}) {
      const url = `${validateEnv().onlyoffice.documentServerUrl}/cache/output.docx`;
      return session.callback({ status, url, ...extra });
    },
  };
  await session.callback({ status: 1, users: [user.id] });
  return session;
}

const forward = (instanceId, user = editor) => request(app).post(`/instances/${instanceId}/forward`).set(user.auth).send({});
const getInstance = (id) => db('workflow_instances').where({ id }).first();
const getVersions = (id) => db('instance_versions').where({ workflow_instance_id: id }).orderBy('version_number');
const getActions = async (id) => (await db('stage_actions').where({ workflow_instance_id: id }).orderBy('created_at')).map((a) => a.action_type);
const versionTexts = async (id) =>
  Promise.all((await getVersions(id)).map(async (v) => extractDocxText(await readStoredFile(v.file_path))));

// Replies "saving", then delivers the file a moment later like the real server.
function savesShortlyAfter(session, status = 6) {
  onForceSave = ({ userdata }) => {
    setTimeout(() => session.save(status, status === 6 ? { userdata } : { notmodified: false }).then(() => {}), 150);
    return 0;
  };
}

function giveUpQuickly() {
  process.env.ONLYOFFICE_SAVE_TIMEOUT_MS = String(SHORT_SAVE_TIMEOUT_MS);
}

describe('unsaved online edits when a decision is made', () => {
  it('saves them first, so the approved document contains them', async () => {
    const id = await startDocument();
    savesShortlyAfter(await openEditor(id));

    const response = await forward(id);

    expect(response.status).toBe(200);
    expect(response.body.current_stage_order).toBe(2);
    expect(await versionTexts(id)).toEqual(['Edited online']);
    const [version] = await getVersions(id);
    const approval = await db('stage_actions').where({ workflow_instance_id: id, action_type: 'forward' }).first();
    expect(version.created_at.getTime()).toBeLessThanOrEqual(approval.created_at.getTime());
  });

  it('waits for the closing save when the editor was closed a moment ago', async () => {
    const id = await startDocument();
    const session = await openEditor(id);
    onForceSave = () => {
      if (commands.length === 1) return 3;
      setTimeout(() => session.save(2, { notmodified: false }).then(() => {}), 100);
      return 0;
    };

    expect((await forward(id)).status).toBe(200);
    expect(await versionTexts(id)).toEqual(['Edited online']);
  });

  it('refuses the approval while the save has not arrived, and accepts it once it has', async () => {
    giveUpQuickly();
    const id = await startDocument();
    const session = await openEditor(id);
    onForceSave = () => (commands.length === 1 ? 0 : 4);

    const first = await forward(id);
    expect(first.status).toBe(409);
    expect(first.body.error).toMatch(/still being saved/i);

    // "Nothing new" does not mean "saved": the first save is still on its way.
    expect((await forward(id)).status).toBe(409);
    expect((await getInstance(id)).current_stage_order).toBe(1);

    await session.save(6, { userdata: commands[0].userdata });
    expect((await forward(id)).status).toBe(200);
    expect(await versionTexts(id)).toEqual(['Edited online']);
  });

  it('refuses the approval when the document server cannot be reached', async () => {
    const id = await startDocument();
    await openEditor(id);
    process.env.ONLYOFFICE_INTERNAL_URL = 'http://localhost:1';
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});

    const response = await forward(id);
    log.mockRestore();

    expect(response.status).toBe(503);
    expect((await getInstance(id)).current_stage_order).toBe(1);
  });

  it('says once that edits were lost when the file could not be saved, then lets the user decide', async () => {
    const id = await startDocument();
    const session = await openEditor(id);
    savedFile = Buffer.from('not a word file');
    savesShortlyAfter(session);

    const refused = await forward(id);
    expect(refused.status).toBe(409);
    expect(refused.body.error).toMatch(/could not be saved/i);

    onForceSave = () => 4;
    expect((await forward(id)).status).toBe(200);
    expect(await getVersions(id)).toHaveLength(0);
  });

  it.each([4, 1])('goes ahead without a new version when there is nothing to save (answer %i)', async (answer) => {
    const id = await startDocument();
    await openEditor(id);
    onForceSave = () => answer;

    expect((await forward(id)).status).toBe(200);
    expect(await getVersions(id)).toHaveLength(0);
  });

  it('does not contact the document server when nobody edited online', async () => {
    const id = await startDocument();
    expect((await forward(id)).status).toBe(200);
    expect(commands).toHaveLength(0);
  });

  it('does not contact the document server once the editor was closed', async () => {
    const id = await startDocument();
    await (await openEditor(id)).callback({ status: 4 });
    expect((await forward(id)).status).toBe(200);
    expect(commands).toHaveLength(0);
  });

  it('does not save on behalf of someone who may not decide', async () => {
    const id = await startDocument();
    await openEditor(id);
    expect((await forward(id, submitter)).status).toBe(403);
    expect(commands).toHaveLength(0);
  });

  it.each([
    ['send-back', () => editor, {}],
    ['reject', () => editor, {}],
  ])('also saves them before %s', async (action, user, body) => {
    const id = await startDocument([
      { assignee_type: 'user', assignee_user_id: approver.id },
      { assignee_type: 'user', assignee_user_id: editor.id },
    ]);
    await forward(id, approver);
    savesShortlyAfter(await openEditor(id));

    const response = await request(app).post(`/instances/${id}/${action}`).set(user().auth).send(body);

    expect(response.status).toBe(200);
    expect(await versionTexts(id)).toEqual(['Edited online']);
  });

  it('also saves them before the document goes to someone else at the same stage', async () => {
    const id = await startDocument();
    savesShortlyAfter(await openEditor(id));

    const response = await request(app).post(`/admin/instances/${id}/reassign`).set(admin.auth).send({ userId: approver.id });

    expect(response.status).toBe(200);
    expect(await versionTexts(id)).toEqual(['Edited online']);
  });

  it('also saves them before a claimed document is released', async () => {
    const [group] = await db('groups').insert({ tenant_id: tenantId, name: `G ${Date.now()}` }).returning('*');
    await db('user_groups').insert({ tenant_id: tenantId, group_id: group.id, user_id: editor.id });
    const id = await startDocument([{ assignee_type: 'group', assignee_group_id: group.id }]);
    await request(app).post(`/instances/${id}/claim`).set(editor.auth);
    savesShortlyAfter(await openEditor(id));

    expect((await request(app).post(`/instances/${id}/unclaim`).set(editor.auth)).status).toBe(200);
    expect(await versionTexts(id)).toEqual(['Edited online']);
  });

  it('saves them before an uploaded file, so the upload stays the current version', async () => {
    const id = await startDocument();
    savesShortlyAfter(await openEditor(id));

    const response = await request(app)
      .post(`/instances/${id}/versions`)
      .set(editor.auth)
      .attach('file', await docxBuffer('Uploaded'), 'new.docx');

    expect(response.status).toBe(201);
    expect(await versionTexts(id)).toEqual(['Edited online', 'Uploaded']);
  });
});

describe('taking a document away from someone', () => {
  const quietly = async (work) => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      return await work();
    } finally {
      log.mockRestore();
    }
  };

  it('is not blocked by edits of theirs that cannot be saved', async () => {
    giveUpQuickly();
    const id = await startDocument();
    const session = await openEditor(id);
    onForceSave = () => 0; // and the file never comes

    const response = await quietly(() =>
      request(app).post(`/admin/instances/${id}/reassign`).set(admin.auth).send({ userId: approver.id }),
    );

    expect(response.status).toBe(200);
    expect((await getInstance(id)).claimed_by).toBe(approver.id);
    await session.save(6, {});
    expect(await getVersions(id)).toHaveLength(0);
  });

  it('does not leave the next person waiting for those edits', async () => {
    giveUpQuickly();
    const id = await startDocument();
    await openEditor(id);
    onForceSave = () => 0;
    await quietly(() => request(app).post(`/admin/instances/${id}/reassign`).set(admin.auth).send({ userId: approver.id }));

    expect((await forward(id, approver)).status).toBe(200);
  });

  it('is not blocked for an admin who releases it, but is for the person themselves', async () => {
    giveUpQuickly();
    const [group] = await db('groups').insert({ tenant_id: tenantId, name: `Release ${Date.now()}` }).returning('*');
    await db('user_groups').insert({ tenant_id: tenantId, group_id: group.id, user_id: editor.id });
    const id = await startDocument([{ assignee_type: 'group', assignee_group_id: group.id }]);
    await request(app).post(`/instances/${id}/claim`).set(editor.auth);
    await openEditor(id);
    onForceSave = () => 0;

    expect((await request(app).post(`/instances/${id}/unclaim`).set(editor.auth)).status).toBe(409);
    expect((await quietly(() => request(app).post(`/instances/${id}/unclaim`).set(admin.auth))).status).toBe(200);
  });
});

describe('deciding on a version nobody has looked at', () => {
  const decide = (id, action, body) => request(app).post(`/instances/${id}/${action}`).set(editor.auth).send(body);
  const addVersion = async (id, uploader, versionNumber) =>
    db('instance_versions').insert({
      tenant_id: tenantId,
      workflow_instance_id: id,
      version_number: versionNumber,
      uploaded_by: uploader.id,
      file_path: 'x/y.docx',
    });

  it.each(['forward', 'reject'])('refuses to %s when someone else added a version since', async (action) => {
    const id = await startDocument();
    await addVersion(id, approver, 1);

    const response = await decide(id, action, { expectedVersionNumber: 0 });

    expect(response.status).toBe(409);
    expect(response.body.error).toMatch(/changed/i);
    expect((await decide(id, action, { expectedVersionNumber: 1 })).status).toBe(200);
  });

  it('accepts versions the person added themselves', async () => {
    const id = await startDocument();
    savesShortlyAfter(await openEditor(id));
    expect((await decide(id, 'forward', { expectedVersionNumber: 0 })).status).toBe(200);
  });
});

describe('a save that arrives after the decision', () => {
  it('ignores the closing copy of edits that were already saved', async () => {
    const id = await startDocument();
    const session = await openEditor(id);
    savesShortlyAfter(session);
    await forward(id);
    const before = await getActions(id);

    const response = await session.save(2, { notmodified: true });

    expect(response.body).toEqual({ error: 0 });
    expect(await getVersions(id)).toHaveLength(1);
    expect(await getActions(id)).toEqual(before);
  });

  it('keeps the closing copy when the forced save before it never arrived', async () => {
    giveUpQuickly();
    const id = await startDocument();
    const session = await openEditor(id);
    onForceSave = () => 0;
    await forward(id);

    await session.save(2, { notmodified: true });

    expect(await versionTexts(id)).toEqual(['Edited online']);
  });

  it('never changes the approved document, and tells the person who typed', async () => {
    const id = await startDocument();
    const session = await openEditor(id);
    await forward(id);

    const response = await session.save(2, { notmodified: false });

    expect(response.body).toEqual({ error: 0 });
    expect(await getVersions(id)).toHaveLength(0);
    expect(await getActions(id)).toContain('late_edit_refused');
    const notices = await db('notifications').where({ workflow_instance_id: id, recipient_user_id: editor.id });
    expect(notices.some((n) => /not saved/i.test(n.subject))).toBe(true);
    // Nor does the leftover session hold up the next approver.
    commands = [];
    expect((await forward(id, approver)).status).toBe(200);
    expect(commands).toHaveLength(0);
  });

  it('never changes a cancelled document', async () => {
    const id = await startDocument();
    const session = await openEditor(id);
    await request(app).post(`/instances/${id}/cancel`).set(submitter.auth).send({});
    await session.save(2, { notmodified: false });
    expect(await getVersions(id)).toHaveLength(0);
  });

  it('is refused even when the document has come back to the same stage', async () => {
    const id = await startDocument();
    const session = await openEditor(id);
    await forward(id);
    await request(app).post(`/instances/${id}/send-back`).set(approver.auth).send({});
    expect((await getInstance(id)).current_stage_order).toBe(1);

    await session.save(2, { notmodified: false });

    expect(await getVersions(id)).toHaveLength(0);
  });

  it('is refused from someone who has been deactivated', async () => {
    const leaver = await createUser(tenantId);
    const id = await startDocument([{ assignee_type: 'user', assignee_user_id: leaver.id }]);
    const session = await openEditor(id, leaver);
    await db('users').where({ id: leaver.id }).update({ is_active: false });

    await session.save(2, { notmodified: false });

    expect(await getVersions(id)).toHaveLength(0);
  });
});

describe('editing session keys', () => {
  const configFor = async (id, user) => (await request(app).get(`/instances/${id}/edit-config`).set(user.auth)).body;

  it('does not share an editing session between stages, or between editing and viewing', async () => {
    const id = await startDocument();
    const editing = await configFor(id, editor);
    const viewing = await configFor(id, submitter);
    await forward(id);
    const nextStage = await configFor(id, approver);

    expect(new Set([editing, viewing, nextStage].map((c) => c.document.key)).size).toBe(3);
    // OnlyOffice accepts at most 128 characters from this set.
    expect(editing.document.key).toMatch(/^[0-9a-zA-Z._=-]{1,128}$/);
  });

  it('keeps the same key while the document is unchanged, so reopening rejoins unsaved edits', async () => {
    const id = await startDocument();
    expect((await configFor(id, editor)).document.key).toBe((await configFor(id, editor)).document.key);
  });
});
