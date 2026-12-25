const request = require('supertest');
const app = require('../src/app');
const db = require('../src/config/db');
const { createTenant, createUser, removeTenants } = require('./helpers/fixtures');

// Stages that a request only passes when its answers ask for it.
describe('routing by answers', () => {
  let tenantId;
  let admin;
  let submitter;
  let manager;
  let finance;
  let director;

  beforeAll(async () => {
    tenantId = await createTenant();
    admin = await createUser(tenantId, { isAdmin: true });
    [submitter, manager, finance, director] = await Promise.all([1, 2, 3, 4].map(() => createUser(tenantId)));
  });

  afterAll(async () => {
    await removeTenants(tenantId);
    await db.destroy();
  });

  const send = (method, url, user, body) => request(app)[method](url).set(user.auth).send(body);
  const open = async (id) => (await send('get', `/instances/${id}`, admin)).body;
  const act = (id, action, user, body = {}) => send('post', `/instances/${id}/${action}`, user, body);
  const stageOf = (user, name, conditions = null) => ({ name, assigneeType: 'user', assigneeUserId: user.id, conditions });

  // A purchase form and an empty workflow. `rule` makes a condition on one of
  // its questions.
  async function createForm(extraFields = []) {
    const { body: workflow } = await send('post', '/admin/workflow-templates', admin, { name: 'Purchase' });
    const { body: type } = await send('post', '/admin/document-types', admin, {
      name: 'Purchase request',
      workflowTemplateId: workflow.id,
      formFields: [
        { label: 'Cost', type: 'amount', currency: 'LKR' },
        { label: 'Kind', type: 'choice', options: ['Goods', 'Service'] },
        { label: 'Urgent', type: 'yes_no' },
        { label: 'Reason', type: 'text' },
        ...extraFields,
      ],
    });
    const idOf = (label) => type.form_fields.find((field) => field.label === label).id;
    const rule = (label, operator, value) => ({ fieldId: idOf(label), operator, value });
    const saveStages = (stages) => send('put', `/admin/workflow-templates/${workflow.id}/stages`, admin, { stages });
    const start = async (answers) =>
      send('post', '/instances', submitter, {
        documentTypeId: type.id,
        formValues: Object.fromEntries(Object.entries(answers).map(([label, value]) => [idOf(label), value])),
      });
    return { workflow, type, rule, saveStages, start };
  }

  const when = (...rules) => ({ match: 'all', rules });

  async function purchaseForm() {
    const form = await createForm();
    const { status } = await form.saveStages([
      stageOf(manager, 'Manager'),
      stageOf(finance, 'Finance', when(form.rule('Cost', 'gt', 50000))),
      stageOf(director, 'Director', when(form.rule('Cost', 'gte', 100000))),
    ]);
    expect(status).toBe(200);
    return form;
  }

  it.each([
    [10000, []],
    [50000, []],
    [50001, ['Finance']],
    [100000, ['Finance', 'Director']],
  ])('sends %i only to the stages it needs', async (Cost, expected) => {
    const { start } = await purchaseForm();
    const { body } = await start({ Cost });
    const people = { Finance: finance, Director: director };
    let current = (await act(body.id, 'forward', manager).expect(200)).body;
    for (const name of expected) {
      const detail = await open(body.id);
      expect(detail.currentStage.name).toBe(name);
      current = (await act(body.id, 'forward', people[name]).expect(200)).body;
    }
    expect(current.status).toBe('completed');
  });

  it('skips a stage in the middle, says so in the history, and tells the next approver', async () => {
    const form = await createForm();
    await form.saveStages([
      stageOf(manager, 'Manager'),
      stageOf(finance, 'Finance', when(form.rule('Kind', 'is', 'Service'))),
      stageOf(director, 'Director'),
    ]);
    const { body } = await form.start({ Kind: 'Goods' });
    await act(body.id, 'forward', manager);

    const { auditLog } = (await send('get', `/instances/${body.id}/history`, admin)).body;
    const skipped = auditLog.filter((entry) => entry.action_type === 'stage_skipped');
    expect(skipped).toHaveLength(1);
    expect(skipped[0]).toMatchObject({ from_stage_order: 2, comment: expect.stringContaining('Finance') });
    const told = await db('notifications').where({ workflow_instance_id: body.id }).pluck('recipient_user_id');
    expect(told).toContain(director.id);
    expect(told).not.toContain(finance.id);
    expect((await open(body.id)).workflowStages.map((stage) => stage.applies)).toEqual([true, false, true]);
  });

  it('starts at the first stage that applies', async () => {
    const form = await createForm();
    await form.saveStages([stageOf(manager, 'Manager', when(form.rule('Urgent', 'is', false))), stageOf(director, 'Director')]);
    const { body } = await form.start({ Urgent: true });
    expect((await open(body.id)).currentStage.name).toBe('Director');
    expect((await act(body.id, 'send-back', director)).status).toBe(400);
  });

  it('refuses to start when no stage applies', async () => {
    const form = await createForm();
    await form.saveStages([stageOf(manager, 'Manager', when(form.rule('Cost', 'gt', 100)))]);
    const answer = await form.start({ Cost: 5 });
    expect(answer.status).toBe(400);
    expect(answer.body.error).toMatch(/no approval stage/i);
  });

  it('sends back to the last stage that applied, never to a skipped one', async () => {
    const form = await createForm();
    await form.saveStages([
      stageOf(manager, 'Manager'),
      stageOf(finance, 'Finance', when(form.rule('Cost', 'gt', 100))),
      stageOf(director, 'Director'),
    ]);
    const { body } = await form.start({ Cost: 5 });
    await act(body.id, 'forward', manager);
    expect((await act(body.id, 'send-back', director, { targetStageOrder: 2 })).status).toBe(400);
    expect((await act(body.id, 'send-back', director).expect(200)).body.current_stage_order).toBe(1);
  });

  it('keeps the stage when the question was not answered', async () => {
    const { start } = await purchaseForm();
    const { body } = await start({});
    await act(body.id, 'forward', manager);
    expect((await open(body.id)).currentStage.name).toBe('Finance');
  });

  it('keeps the stage when the question is gone from the form', async () => {
    const { type, start } = await purchaseForm();
    await send('patch', `/admin/document-types/${type.id}`, admin, { formFields: [{ label: 'Other', type: 'text' }] }).expect(200);
    const { body } = await send('post', '/instances', submitter, { documentTypeId: type.id, formValues: {} });
    await act(body.id, 'forward', manager);
    expect((await open(body.id)).currentStage.name).toBe('Finance');
    expect(start).toBeDefined();
  });

  it('keeps the stage when the option it asks about was renamed', async () => {
    const form = await createForm();
    await form.saveStages([stageOf(manager, 'Manager'), stageOf(finance, 'Finance', when(form.rule('Kind', 'is', 'Service')))]);
    const formFields = form.type.form_fields.map((field) => (field.label === 'Kind' ? { ...field, options: ['Goods', 'Services'] } : field));
    await send('patch', `/admin/document-types/${form.type.id}`, admin, { formFields }).expect(200);
    const { body } = await form.start({ Kind: 'Services' });
    expect((await act(body.id, 'forward', manager)).body.status).toBe('in_progress');
  });

  it('can ask for any of several conditions', async () => {
    const form = await createForm();
    const rules = [form.rule('Cost', 'gt', 1000), form.rule('Urgent', 'is', true)];
    const stages = (match) => [stageOf(manager, 'Manager'), stageOf(director, 'Director', { match, rules })];
    const statusAfterManager = async () => {
      const { body } = await form.start({ Cost: 5, Urgent: true });
      return (await act(body.id, 'forward', manager)).body.status;
    };
    await form.saveStages(stages('any'));
    expect(await statusAfterManager()).toBe('in_progress');
    await form.saveStages(stages('all'));
    expect(await statusAfterManager()).toBe('completed');
  });

  it('applies only the conditions on the form of that request', async () => {
    const form = await purchaseForm();
    const { body: other } = await send('post', '/admin/document-types', admin, {
      name: 'Travel request',
      workflowTemplateId: form.workflow.id,
      formFields: [{ label: 'Where', type: 'text' }],
    });
    const { body } = await send('post', '/instances', submitter, { documentTypeId: other.id, formValues: {} });
    await act(body.id, 'forward', manager);
    expect((await open(body.id)).currentStage.name).toBe('Finance');
  });

  it('follows the new answers after resubmitting', async () => {
    const form = await purchaseForm();
    const { body } = await form.start({ Cost: 500000 });
    await act(body.id, 'reject', manager);
    const formValues = { [form.type.form_fields[0].id]: 10 };
    const { body: again } = await act(body.id, 'resubmit', submitter, { formValues }).expect(201);
    expect((await act(again.id, 'forward', manager)).body.status).toBe('completed');
  });

  describe('saving the stages of a workflow', () => {
    it('replaces, reorders and removes stages at once', async () => {
      const form = await createForm();
      await form.saveStages([stageOf(manager, 'A'), stageOf(finance, 'B'), stageOf(director, 'C')]).then((r) => expect(r.status).toBe(200));
      const { body } = await form.saveStages([stageOf(director, 'C'), stageOf(manager, 'A')]);
      expect(body.stages.map((stage) => [stage.stage_order, stage.name])).toEqual([[1, 'C'], [2, 'A']]);
    });

    it('does not change documents already running', async () => {
      const form = await createForm();
      await form.saveStages([stageOf(manager, 'Manager'), stageOf(director, 'Director')]);
      const { body } = await form.start({});
      await form.saveStages([stageOf(finance, 'Finance')]);
      expect((await act(body.id, 'forward', manager)).body.status).toBe('in_progress');
      expect((await open(body.id)).currentStage.name).toBe('Director');
    });

    it('keeps the statistics of a stage that moves', async () => {
      const form = await createForm();
      const { body: saved } = await form.saveStages([stageOf(manager, 'Manager'), stageOf(director, 'Director')]);
      const { body } = await form.start({});
      await act(body.id, 'forward', manager).expect(200);
      await form.saveStages([
        stageOf(finance, 'Finance'),
        { ...stageOf(director, 'Director'), id: saved.stages[1].id },
        { ...stageOf(manager, 'Manager'), id: saved.stages[0].id },
      ]);
      const { stageMetrics } = (await send('get', `/admin/analytics?workflowTemplateId=${form.workflow.id}`, admin)).body;
      const numbers = Object.fromEntries(
        stageMetrics.map((stage) => [stage.stageName, [stage.completedTransitionsCount, stage.activeQueueCount]]),
      );
      expect(numbers).toEqual({ Finance: [0, 0], Director: [0, 1], Manager: [1, 0] });
    });

    it('lists the questions conditions can use', async () => {
      const { workflow } = await createForm();
      const { body } = await send('get', `/admin/workflow-templates/${workflow.id}`, admin);
      expect(body.questions.map((question) => question.label)).toEqual(['Cost', 'Kind', 'Urgent']);
      expect(body.questions[0]).toMatchObject({ documentTypeName: 'Purchase request', type: 'amount', currency: 'LKR' });
    });

    it('refuses to overwrite what another administrator saved meanwhile', async () => {
      const form = await createForm();
      const url = `/admin/workflow-templates/${form.workflow.id}`;
      const { body: opened } = await send('get', url, admin);
      await form.saveStages([stageOf(manager, 'Theirs')]);
      const late = await send('put', `${url}/stages`, admin, { stages: [stageOf(finance, 'Mine')], expectedUpdatedAt: opened.updated_at });
      expect(late.status).toBe(409);
      const { body: now } = await send('get', url, admin);
      expect(now.stages[0].name).toBe('Theirs');
      await send('put', `${url}/stages`, admin, { stages: [stageOf(finance, 'Mine')], expectedUpdatedAt: now.updated_at }).expect(200);
    });

    it.each([
      ['an unknown question', () => ({ fieldId: '11111111-1111-4111-8111-111111111111', operator: 'gt', value: 5 })],
      ['a question that cannot be compared', (form) => form.rule('Reason', 'is', 'x')],
      ['a comparison that does not fit the question', (form) => form.rule('Kind', 'gt', 'Goods')],
      ['an amount that is text', (form) => form.rule('Cost', 'gt', '5000')],
      ['an option that does not exist', (form) => form.rule('Kind', 'is', 'Rent')],
    ])('refuses a condition with %s', async (_what, makeRule) => {
      const form = await createForm();
      const { status } = await form.saveStages([stageOf(manager, 'Manager', when(makeRule(form)))]);
      expect(status).toBe(400);
    });

    it('is for administrators only, and only for their own company', async () => {
      const { workflow } = await createForm();
      const url = `/admin/workflow-templates/${workflow.id}/stages`;
      expect((await send('put', url, submitter, { stages: [] })).status).toBe(403);
      const otherTenant = await createTenant();
      const stranger = await createUser(otherTenant, { isAdmin: true });
      expect((await send('put', url, stranger, { stages: [] })).status).toBe(404);
      await removeTenants(otherTenant);
    });
  });
});
