const JSZip = require('jszip');
const request = require('supertest');
const app = require('../src/app');
const db = require('../src/config/db');
const { createTenant, createUser, createDocumentType, removeTenants } = require('./helpers/fixtures');

const HOUR = 3600 * 1000;

describe('searching requests', () => {
  let tenantId;
  let otherTenantId;
  let admin;
  let sender;
  let approver;
  let outsider;
  let member;
  let type;
  let fieldIds;
  let secretType;
  const ids = {};

  const send = (method, url, user, body) => request(app)[method](url).set(user.auth).send(body);
  const search = async (user, query = {}) => (await send('get', `/instances/search?${new URLSearchParams(query)}`, user).expect(200)).body;
  const found = async (user, query) => (await search(user, query)).items.map((item) => Object.keys(ids).find((name) => ids[name] === item.id));

  beforeAll(async () => {
    [tenantId, otherTenantId] = [await createTenant(), await createTenant()];
    admin = await createUser(tenantId, { isAdmin: true });
    [sender, approver, outsider, member] = await Promise.all([1, 2, 3, 4].map(() => createUser(tenantId)));
    await db('users').where({ id: sender.id }).update({ full_name: 'Nimali Perera' });
    const [group] = await db('groups').insert({ tenant_id: tenantId, name: 'Legal' }).returning('id');
    await db('user_groups').insert({ tenant_id: tenantId, user_id: member.id, group_id: group.id, level: 2 });

    const flow = await createDocumentType(tenantId, admin.id, { stages: [{ name: 'Finance check', assignee_type: 'user', assignee_user_id: approver.id }] });
    type = (
      await send('post', '/admin/document-types', admin, {
        name: 'Purchase request',
        workflowTemplateId: flow.workflowTemplateId,
        formFields: [
          { label: 'Supplier', type: 'text' },
          { label: 'Cost', type: 'amount', currency: 'LKR' },
          { label: 'Needed by', type: 'date' },
          { label: 'Urgent', type: 'yes_no' },
        ],
      })
    ).body;
    fieldIds = type.form_fields.map((field) => field.id);
    secretType = await createDocumentType(tenantId, admin.id, {
      stages: [{ name: 'Legal review', assignee_type: 'group', assignee_group_id: group.id, assignee_group_level: 2 }],
    });

    const start = async (name, user, documentTypeId, answers) => {
      const formValues = answers && Object.fromEntries(answers.map((value, index) => [fieldIds[index], value]).filter(([, value]) => value !== undefined));
      ids[name] = (await send('post', '/instances', user, { documentTypeId, formValues }).expect(201)).body.id;
    };
    await start('paper', sender, type.id, ['Office World', 1500.5, '2027-01-31', true]);
    await start('chairs', sender, type.id, ['Damro 50% off', 250000]);
    await start('contract', admin, secretType.documentTypeId);
    await start('rejected', sender, type.id, ['=1+1', 10]);
    await start('done', sender, type.id, ['Singer', 20]);
    await send('post', `/instances/${ids.rejected}/reject`, approver, {}).expect(200);
    await send('post', `/instances/${ids.done}/forward`, approver, {}).expect(200);
    await db('workflow_instances').where({ id: ids.chairs }).update({ stage_due_at: new Date(Date.now() - HOUR) });
    await db('workflow_instances').where({ id: ids.paper }).update({ created_at: '2026-01-10T12:00:00Z', stage_due_at: new Date(Date.now() + HOUR) });

    const stranger = await createUser(otherTenantId, { isAdmin: true });
    const foreign = await createDocumentType(otherTenantId, stranger.id, { stages: [{ assignee_type: 'user', assignee_user_id: stranger.id }] });
    await send('post', '/instances', stranger, { documentTypeId: foreign.documentTypeId }).expect(201);
  });

  afterAll(async () => {
    await removeTenants(tenantId, otherTenantId);
    await db.destroy();
  });

  it('shows administrators every request of their company, newest first', async () => {
    expect(await found(admin)).toEqual(['done', 'rejected', 'contract', 'chairs', 'paper']);
  });

  it('shows everyone else only what they can open', async () => {
    expect(await found(outsider)).toEqual([]);
    expect(await found(sender)).toEqual(['done', 'rejected', 'chairs', 'paper']);
    expect(await found(approver)).toEqual(['done', 'rejected', 'chairs', 'paper']);
    expect(await found(member)).toEqual(['contract']);
    await send('get', `/instances/${ids.contract}`, member).expect(200);
  });

  it('stops showing a waiting request to the approver who was replaced', async () => {
    await db('workflow_instances')
      .where({ id: ids.contract })
      .update({ stage_handovers: JSON.stringify([{ from: member.id, to: outsider.id }]) });
    expect(await found(member)).toEqual([]);
    expect(await found(outsider)).toEqual(['contract']);
    await db('workflow_instances').where({ id: ids.contract }).update({ stage_handovers: '[]' });
  });

  it.each([
    ['an answer', 'office world', ['paper']],
    ['part of an amount', '250000', ['chairs']],
    ['the sender', 'nimali', ['done', 'rejected', 'chairs', 'paper']],
    ['the document type', 'purchase', ['done', 'rejected', 'chairs', 'paper']],
    ['the stage', 'legal review', ['contract']],
    ['several words, each found somewhere', 'nimali singer', ['done']],
    ['a percent sign as itself', '50%', ['chairs']],
    ['an underscore as itself', '_', []],
    ['nothing that exists', 'zebra', []],
  ])('finds by %s', async (_what, q, expected) => {
    expect(await found(admin, { q })).toEqual(expected);
  });

  it('finds by ticket number, however it is typed', async () => {
    const { ticket_number: number } = await db('workflow_instances').where({ id: ids.paper }).first();
    for (const q of [`WF-${String(number).padStart(6, '0')}`, `wf-${number}`]) {
      expect(await found(admin, { q })).toEqual(['paper']);
    }
    expect(await found(admin, { q: String(number) })).toContain('paper');
  });

  it('does not find the hidden ids of the questions', async () => {
    expect(await found(admin, { q: fieldIds[0].slice(0, 8) })).toEqual([]);
  });

  it('filters by status, and counts every status of the other filters', async () => {
    expect(await found(admin, { status: 'rejected' })).toEqual(['rejected']);
    expect(await found(admin, { status: 'overdue' })).toEqual(['chairs']);
    const { total, counts } = await search(admin, { status: 'rejected', documentTypeId: type.id });
    expect(total).toBe(1);
    expect(counts).toEqual({ all: 4, in_progress: 2, overdue: 1, completed: 1, rejected: 1, cancelled: 0 });
  });

  it('filters by document type, sender and date', async () => {
    expect(await found(admin, { documentTypeId: secretType.documentTypeId })).toEqual(['contract']);
    expect(await found(admin, { createdBy: admin.id })).toEqual(['contract']);
    expect(await found(admin, { from: '2026-01-10T00:00:00Z', to: '2026-01-11T00:00:00Z' })).toEqual(['paper']);
    expect(await found(admin, { from: '2026-01-10T12:00:01Z' })).not.toContain('paper');
  });

  it('sorts by oldest or by deadline', async () => {
    expect((await found(admin, { sort: 'oldest' }))[0]).toBe('paper');
    expect((await found(admin, { sort: 'due' })).slice(0, 2)).toEqual(['chairs', 'paper']);
  });

  it('returns one page at a time', async () => {
    const first = await search(admin, { limit: 2 });
    expect(first.items).toHaveLength(2);
    expect(first.total).toBe(5);
    expect(await found(admin, { limit: 2, offset: 4 })).toEqual(['paper']);
  });

  it.each([
    [{ status: 'lost' }],
    [{ documentTypeId: 'x' }],
    [{ createdBy: 'x' }],
    [{ from: 'yesterday' }],
    [{ sort: 'random' }],
    [{ limit: 100000 }],
    [{ offset: -1 }],
  ])('refuses %j', async (query) => {
    await send('get', `/instances/search?${new URLSearchParams(query)}`, admin).expect(400);
  });

  it('takes a repeated filter for an error, not a crash', async () => {
    await send('get', '/instances/search?q=a&q=b', admin).expect(400);
  });

  it('needs a signed-in user', async () => {
    await request(app).get('/instances/search').expect(401);
  });

  it('records when a request finished', async () => {
    const { items } = await search(admin);
    const byName = Object.fromEntries(Object.entries(ids).map(([name, id]) => [name, items.find((item) => item.id === id)]));
    for (const name of ['done', 'rejected']) {
      expect(Date.now() - new Date(byName[name].finished_at).getTime()).toBeLessThan(5 * 60 * 1000);
    }
    expect(byName.paper.finished_at).toBeNull();
  });

  describe('Excel export', () => {
    async function exportRows(user, query = {}) {
      const response = await request(app)
        .get(`/instances/search/export?${new URLSearchParams({ timeZone: 'Asia/Colombo', ...query })}`)
        .set(user.auth)
        .buffer()
        .parse((res, done) => {
          const parts = [];
          res.on('data', (part) => parts.push(part));
          res.on('end', () => done(null, Buffer.concat(parts)));
        });
      expect(response.status).toBe(200);
      expect(response.headers['content-type']).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      const zip = await JSZip.loadAsync(response.body);
      const sheet = await zip.file('xl/worksheets/sheet1.xml').async('string');
      return [...sheet.matchAll(/<row [^>]*>(.*?)<\/row>/gs)].map(([, row]) =>
        [...row.matchAll(/<c\b([^>]*?)(?:\/>|>(.*?)<\/c>)/gs)].map(([, attributes, content = '']) => ({
          text: content.match(/<t[^>]*>(.*?)<\/t>/s)?.[1],
          number: content.match(/<v>(.*?)<\/v>/)?.[1],
          attributes,
        })),
      );
    }

    it('has a row for each request found, with a column for each question of the chosen type', async () => {
      const [header, ...rows] = await exportRows(admin, { documentTypeId: type.id, sort: 'oldest' });
      const column = (name) => header.findIndex((cell) => cell.text === name);
      expect(rows).toHaveLength(4);
      const paper = rows[0];
      expect(paper[column('Supplier')].text).toBe('Office World');
      expect(paper[column('Cost (LKR)')].number).toBe('1500.5');
      expect(paper[column('Urgent')].text).toBe('Yes');
      expect(paper[column('Sent by')].text).toBe('Nimali Perera');
      // 2027-01-31 as Excel counts days, and 17:30 in Colombo for 12:00 UTC.
      expect(paper[column('Needed by')].number).toBe('46418');
      expect(Number(paper[column('Sent on')].number)).toBeCloseTo(46032 + 17.5 / 24, 5);
    });

    it('keeps text that looks like a formula as text', async () => {
      const rows = await exportRows(admin, { documentTypeId: type.id, status: 'rejected' });
      expect(rows[1].some((cell) => cell.text === '=1+1' && /t="inlineStr"/.test(cell.attributes))).toBe(true);
    });

    it('puts the answers in one column when types are mixed', async () => {
      const [header, ...rows] = await exportRows(admin, { sort: 'oldest' });
      expect(rows).toHaveLength(5);
      expect(rows[0][header.findIndex((cell) => cell.text === 'Answers')].text).toContain('Supplier: Office World');
    });

    it('holds only what the person may see', async () => {
      expect(await exportRows(member)).toHaveLength(2);
      expect(await exportRows(outsider)).toHaveLength(1);
    });

    it('refuses an unknown time zone', async () => {
      await send('get', '/instances/search/export?timeZone=Mars', admin).expect(400);
    });
  });

  it('gives analytics the real time to finish', async () => {
    const [row] = await db('workflow_instances')
      .where({ id: ids.done })
      .update({ created_at: new Date(Date.now() - 10 * HOUR) })
      .returning('*');
    expect(row.status).toBe('completed');
    const { kpis } = (await send('get', '/admin/analytics', admin).expect(200)).body;
    expect(kpis.avgCycleTimeHours).toBeCloseTo(10, 0);
  });
});
