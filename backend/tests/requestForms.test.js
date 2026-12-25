const request = require('supertest');
const app = require('../src/app');
const db = require('../src/config/db');
const { createTenant, createUser, createDocumentType, removeTenants } = require('./helpers/fixtures');

let tenantId;
let admin;
let submitter;
let approver;
let workflowTemplateId;

const FIELDS = [
  { label: 'Reason', type: 'text', required: true },
  { label: 'Details', type: 'long_text' },
  { label: 'Days', type: 'number' },
  { label: 'Cost', type: 'amount', required: true, currency: 'LKR', hint: 'Including tax' },
  { label: 'First day', type: 'date', required: true },
  { label: 'Kind', type: 'choice', required: true, options: ['Annual', 'Sick'] },
  { label: 'Urgent', type: 'yes_no' },
];

beforeAll(async () => {
  tenantId = await createTenant();
  admin = await createUser(tenantId, { isAdmin: true });
  submitter = await createUser(tenantId);
  approver = await createUser(tenantId);
  ({ workflowTemplateId } = await createDocumentType(tenantId, admin.id, {
    stages: [{ assignee_type: 'user', assignee_user_id: approver.id }],
  }));
});

afterAll(async () => {
  await removeTenants(tenantId);
  await db.destroy();
});

const send = (method, path, user, body) => request(app)[method](path).set(user.auth).send(body);
const addForm = (fields, extra = {}) =>
  send('post', '/admin/document-types', admin, { name: 'Leave request', workflowTemplateId, formFields: fields, ...extra });
const editForm = (id, formFields) => send('patch', `/admin/document-types/${id}`, admin, { formFields });

async function newForm(fields = FIELDS) {
  const response = await addForm(fields);
  expect(response.status).toBe(201);
  const idOf = (label) => response.body.form_fields.find((field) => field.label === label).id;
  // Answers are written by label here and sent by field id, as the page does.
  const answers = (byLabel) => Object.fromEntries(Object.entries(byLabel).map(([label, value]) => [idOf(label), value]));
  const start = (byLabel, user = submitter) =>
    send('post', '/instances', user, { documentTypeId: response.body.id, formValues: answers(byLabel) });
  return { id: response.body.id, fields: response.body.form_fields, idOf, answers, start };
}

const GOOD = { Reason: 'Family visit', Cost: 1500.5, 'First day': '2027-02-28', Kind: 'Annual' };

describe('setting up a form', () => {
  it('needs no document', async () => {
    const response = await addForm(FIELDS);
    expect(response.status).toBe(201);
    expect(response.body.template_file_id).toBeNull();
    expect(response.body.form_fields).toHaveLength(FIELDS.length);
    expect(response.body.form_fields[3]).toEqual({
      id: expect.any(String),
      label: 'Cost',
      type: 'amount',
      required: true,
      hint: 'Including tax',
      currency: 'LKR',
    });
  });

  it('is offered to everyone who can start a document', async () => {
    const { id } = await newForm();
    const { body } = await send('get', '/document-types', submitter);
    expect(body.find((type) => type.id === id).form_fields[0].label).toBe('Reason');
  });

  it('keeps the identity of a question when it is renamed or moved', async () => {
    const { id, fields } = await newForm();
    const response = await editForm(id, [fields[1], { ...fields[0], label: 'Why' }, { label: 'New one', type: 'text' }]);
    expect(response.status).toBe(200);
    expect(response.body.form_fields.map((field) => field.id).slice(0, 2)).toEqual([fields[1].id, fields[0].id]);
    expect(new Set(response.body.form_fields.map((field) => field.id)).size).toBe(3);
  });

  it('does not take over an id it did not give out', async () => {
    const { body } = await addForm([{ id: '__proto__', label: 'A', type: 'text' }]);
    expect(body.form_fields[0].id).not.toBe('__proto__');
  });

  it('leaves the form alone when only the name changes', async () => {
    const { id, fields } = await newForm();
    const { body } = await send('patch', `/admin/document-types/${id}`, admin, { name: 'Renamed' });
    expect(body.form_fields).toEqual(fields);
  });

  it.each([
    ['not a list', 'x'],
    ['a question without a name', [{ label: ' ', type: 'text' }]],
    ['a name that is too long', [{ label: 'x'.repeat(101), type: 'text' }]],
    ['an unknown type', [{ label: 'A', type: 'file' }]],
    ['two questions with the same name', [{ label: 'A', type: 'text' }, { label: ' a ', type: 'date' }]],
    ['a choice without options', [{ label: 'A', type: 'choice', options: [] }]],
    ['the same option twice', [{ label: 'A', type: 'choice', options: ['x', ' x'] }]],
    ['an option that is not text', [{ label: 'A', type: 'choice', options: [1] }]],
    ['too many questions', Array.from({ length: 51 }, (_, i) => ({ label: `Q${i}`, type: 'text' }))],
    ['a character the database cannot store', [{ label: 'A\u0000', type: 'text' }]],
    ['half of an emoji', [{ label: 'A\ud83d', type: 'text' }]],
    ['nothing at all', [null]],
  ])('refuses %s', async (_, fields) => {
    const response = await addForm(fields);
    expect(response.status).toBe(400);
    expect(response.body.error).toBeTruthy();
  });

  it('is for administrators only', async () => {
    const { id } = await newForm();
    expect((await send('patch', `/admin/document-types/${id}`, submitter, { formFields: [] })).status).toBe(403);
  });
});

describe('sending a request', () => {
  it('stores the answers with the questions', async () => {
    const form = await newForm();
    const started = await form.start({ ...GOOD, Reason: '  Family visit ', Days: 2, Urgent: false, Details: '' });
    expect(started.status).toBe(201);

    const { status, body } = await send('get', `/instances/${started.body.id}`, approver);
    expect(status).toBe(200);
    expect(body.contentFormat).toBeNull();
    expect(body.form_fields).toEqual(form.fields);
    // An empty answer is left out; "no" is an answer.
    expect(body.form_values).toEqual(form.answers({ ...GOOD, Days: 2, Urgent: false }));
  });

  it.each([
    ['a missing answer', { Reason: undefined }, /Reason/],
    ['an answer of only spaces', { Reason: '   ' }, /Reason/],
    ['a text that is too long', { Reason: 'x'.repeat(501) }, /Reason/],
    ['a number sent as text', { Days: '2' }, /Days/],
    ['a number too large to be exact', { Days: 1e15 }, /Days/],
    ['an amount below zero', { Cost: -1 }, /Cost/],
    ['an amount with three decimals', { Cost: 1.005 }, /Cost/],
    ['a day that does not exist', { 'First day': '2027-02-30' }, /First day/],
    ['a date in another form', { 'First day': '28/02/2027' }, /First day/],
    ['an option that is not offered', { Kind: 'Study' }, /Kind/],
    ['yes or no sent as text', { Urgent: 'yes' }, /Urgent/],
    ['a character the database cannot store', { Reason: 'a\u0000b' }, /Reason/],
    ['a list instead of a text', { Reason: ['x'] }, /Reason/],
  ])('refuses %s and names the question', async (_, change, message) => {
    const form = await newForm();
    const response = await form.start({ ...GOOD, ...change });
    expect(response.status).toBe(400);
    expect(response.body.error).toMatch(message);
  });

  it.each([1.1, 0.07, 19.99, 0, 999999999999.99])('accepts an amount of %d', async (Cost) => {
    expect((await (await newForm()).start({ ...GOOD, Cost })).status).toBe(201);
  });

  it('refuses answers that are not answers', async () => {
    const { id } = await newForm();
    for (const formValues of [undefined, null, [], 'x']) {
      // eslint-disable-next-line no-await-in-loop
      expect((await send('post', '/instances', submitter, { documentTypeId: id, formValues })).status).toBe(400);
    }
  });

  it('says so when a question was removed in the meantime', async () => {
    const form = await newForm();
    await editForm(form.id, form.fields.filter((field) => field.label !== 'Days'));
    const response = await form.start({ ...GOOD, Days: 3 });
    expect(response.status).toBe(409);
    expect(response.body.error).toMatch(/form has changed/i);
  });

  it('says so first when a question was also added', async () => {
    const form = await newForm();
    const kept = form.fields.filter((field) => field.label !== 'Days');
    await editForm(form.id, [...kept, { label: 'Cost centre', type: 'text', required: true }]);
    const response = await form.start({ ...GOOD, Days: 3 });
    expect(response.status).toBe(409);
    expect(response.body.error).toMatch(/form has changed/i);
  });

  it('cannot start without any question or document', async () => {
    const { body } = await addForm([]);
    const response = await send('post', '/instances', submitter, { documentTypeId: body.id });
    expect(response.status).toBe(400);
    expect(response.body.error).toMatch(/no questions yet/i);
  });

  it('works together with a document', async () => {
    const { documentTypeId } = await createDocumentType(tenantId, admin.id, {
      stages: [{ assignee_type: 'user', assignee_user_id: approver.id }],
    });
    const { body: type } = await editForm(documentTypeId, [{ label: 'Cost', type: 'amount', required: true }]);
    expect((await send('post', '/instances', submitter, { documentTypeId })).status).toBe(400);

    const started = await send('post', '/instances', submitter, { documentTypeId, formValues: { [type.form_fields[0].id]: 5 } });
    expect(started.status).toBe(201);
    const { body } = await send('get', `/instances/${started.body.id}`, submitter);
    expect(body.contentFormat).toBe('richtext');
    expect((await send('get', `/instances/${started.body.id}/current-content`, submitter)).status).toBe(200);
  });

  it('leaves document types without a form as they were', async () => {
    const { documentTypeId } = await createDocumentType(tenantId, admin.id, {
      stages: [{ assignee_type: 'user', assignee_user_id: approver.id }],
    });
    const started = await send('post', '/instances', submitter, { documentTypeId });
    expect(started.status).toBe(201);
    expect(started.body).toMatchObject({ form_fields: [], form_values: {} });
  });
});

describe('a request that was sent', () => {
  it('keeps its questions when the form changes', async () => {
    const form = await newForm();
    const { body: started } = await form.start(GOOD);
    await editForm(form.id, [{ label: 'Something else', type: 'text' }]);

    const { body } = await send('get', `/instances/${started.id}`, approver);
    expect(body.form_fields).toEqual(form.fields);
    expect(body.form_values).toEqual(form.answers(GOOD));
  });

  it('goes through its workflow without a document', async () => {
    const { body: started } = await (await newForm()).start(GOOD);
    const { body: tasks } = await send('get', '/instances/my-tasks', approver);
    expect(tasks.assignedToMe.find((task) => task.id === started.id).form_values).toEqual(started.form_values);

    expect((await send('get', `/instances/${started.id}/history`, approver)).status).toBe(200);
    expect((await send('get', '/admin/instances', admin)).status).toBe(200);
    const done = await send('post', `/instances/${started.id}/forward`, approver, { expectedStageOrder: 1, expectedVersionNumber: 0 });
    expect(done.body.status).toBe('completed');
  });

  it.each([
    ['get', 'current-content'],
    ['get', 'current-file'],
    ['get', 'edit-config'],
    ['get', 'diff'],
    ['post', 'content-versions'],
  ])('says there is no document for %s %s', async (method, path) => {
    const { body: started } = await (await newForm()).start(GOOD);
    const response = await send(method, `/instances/${started.id}/${path}`, approver, method === 'post' ? { content: {} } : undefined);
    expect(response.status).toBe(400);
    expect(response.body.error).toMatch(/has no document/i);
  });

  it('is private to the people involved', async () => {
    const { body: started } = await (await newForm()).start(GOOD);
    const outsider = await createUser(tenantId);
    expect((await send('get', `/instances/${started.id}`, outsider)).status).toBe(403);
  });
});

describe('sending a rejected request again', () => {
  async function rejected(form, answers = GOOD) {
    const { body } = await form.start(answers);
    await send('post', `/instances/${body.id}/reject`, approver, {});
    return body.id;
  }

  it('takes corrected answers and leaves the first request as it was', async () => {
    const form = await newForm();
    const id = await rejected(form);
    const again = await send('post', `/instances/${id}/resubmit`, submitter, { formValues: form.answers({ ...GOOD, Cost: 900 }) });

    expect(again.status).toBe(201);
    expect(again.body.form_values[form.idOf('Cost')]).toBe(900);
    const { body: first } = await send('get', `/instances/${id}`, submitter);
    expect(first.form_values[form.idOf('Cost')]).toBe(1500.5);
  });

  it('follows the form as it is now', async () => {
    const form = await newForm();
    const id = await rejected(form);
    await editForm(form.id, [...form.fields.filter((field) => field.label !== 'Kind'), { label: 'Project', type: 'text', required: true }]);

    const refused = await send('post', `/instances/${id}/resubmit`, submitter, {});
    expect(refused.status).toBe(400);
    expect(refused.body.error).toMatch(/Project/);
  });

  it('uses the old answers when none are sent', async () => {
    const form = await newForm();
    const again = await send('post', `/instances/${await rejected(form)}/resubmit`, submitter, {});
    expect(again.status).toBe(201);
    expect(again.body.form_values).toEqual(form.answers(GOOD));
  });

  it('tells the first approver', async () => {
    const id = await rejected(await newForm());
    const { body: again } = await send('post', `/instances/${id}/resubmit`, submitter, {});
    const told = await db('notifications').where({ workflow_instance_id: again.id }).pluck('recipient_user_id');
    expect(told).toEqual([approver.id]);
  });
});
