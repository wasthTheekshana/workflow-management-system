const fs = require('fs');
const path = require('path');
const request = require('supertest');
const app = require('../src/app');
const db = require('../src/config/db');
const { requestPasswordReset } = require('../src/services/authService');
const { translator } = require('../src/i18n');
const { createTenant, createUser, createDocumentType, removeTenants } = require('./helpers/fixtures');

const SINHALA = /[\u0D80-\u0DFF]/;
const TAMIL = /[\u0B80-\u0BFF]/;

describe('Sinhala and Tamil', () => {
  let tenantId;
  let admin;
  let english;
  let sinhala;
  let tamil;

  const send = (method, url, user, body, language) => {
    const call = request(app)[method](url).set(user ? user.auth : {});
    if (language) call.set('Accept-Language', language);
    return call.send(body);
  };

  beforeAll(async () => {
    tenantId = await createTenant();
    admin = await createUser(tenantId, { isAdmin: true });
    [english, sinhala, tamil] = await Promise.all([1, 2, 3].map(() => createUser(tenantId)));
    await send('patch', '/users/me', sinhala, { language: 'si' }).expect(200);
    await send('patch', '/users/me', tamil, { language: 'ta' }).expect(200);
  });

  afterAll(async () => {
    await removeTenants(tenantId);
    await db.destroy();
  });

  it('remembers the language of each person', async () => {
    const own = async (user) => (await send('get', '/users/me', user).expect(200)).body;
    expect(await own(sinhala)).toEqual({ email: sinhala.email, fullName: null, language: 'si' });
    expect((await own(tamil)).language).toBe('ta');
    expect((await own(english)).language).toBeNull();
    await send('patch', '/users/me', english, { language: 'fr' }).expect(400);
    await send('patch', '/users/me', english, { language: null }).expect(400);
  });

  it('answers in the language of the request', async () => {
    const refuse = (language) => send('post', '/auth/login', null, { email: 'nobody@example.com', password: 'x' }, language);
    expect((await refuse()).body.error).toBe('Invalid email or password');
    expect((await refuse('fr')).body.error).toBe('Invalid email or password');
    expect((await refuse('si')).body.error).toMatch(SINHALA);
    expect((await refuse('ta')).body.error).toMatch(TAMIL);
  });

  it('keeps names and numbers inside a translated message', async () => {
    const create = (language, formFields) =>
      send('post', '/admin/document-types', admin, { name: 'Leave', workflowTemplateId: null, formFields }, language);
    const twice = [{ label: 'දිනය X', type: 'date' }, { label: 'දිනය X', type: 'date' }];
    expect((await create('en', twice)).body.error).toBe('There are two questions named "දිනය X"');
    const { error } = (await create('ta', twice)).body;
    expect(error).toMatch(TAMIL);
    expect(error).toContain('"දිනය X"');
  });

  it('translates a message inside another one', async () => {
    const { body: workflow } = await send('post', '/admin/workflow-templates', admin, { name: 'W' });
    const save = (language) =>
      send('put', `/admin/workflow-templates/${workflow.id}/stages`, admin, {
        stages: [{ name: 'A', assigneeType: 'user', assigneeUserId: admin.id, conditions: { match: 'all', rules: [{ fieldId: 'x', operator: 'gt', value: 1 }] } }],
      }, language);
    expect((await save('en')).body.error).toBe('Stage 1 (A): A condition uses a question that is no longer on the form');
    const { error } = (await save('si')).body;
    expect(error).toMatch(/1.*\(A\)/);
    expect(error).not.toMatch(/condition|Stage/);
  });

  it('writes notifications and emails in the language of whoever gets them', async () => {
    const [group] = await db('groups').insert({ tenant_id: tenantId, name: 'All' }).returning('id');
    await db('user_groups').insert([english, sinhala, tamil].map((user) => ({ tenant_id: tenantId, user_id: user.id, group_id: group.id })));
    const { documentTypeId } = await createDocumentType(tenantId, admin.id, { stages: [{ assignee_type: 'group', assignee_group_id: group.id }] });
    const { body } = await send('post', '/instances', admin, { documentTypeId }, 'ta').expect(201);
    await send('post', `/instances/${body.id}/comments`, admin, { body: 'Hello' }).expect(201);
    const rows = await db('notifications').where({ workflow_instance_id: body.id });
    const of = (user) => rows.filter((row) => row.recipient_email === user.email).map((row) => row.subject + row.body);
    expect(of(sinhala)).toHaveLength(2);
    of(sinhala).forEach((text) => expect(text).toMatch(SINHALA));
    of(tamil).forEach((text) => expect(text).toMatch(TAMIL));
    of(english).forEach((text) => expect(text).not.toMatch(/[\u0B80-\u0DFF]/));

    const sendMail = jest.fn().mockResolvedValue();
    await requestPasswordReset(tamil.email, sendMail);
    expect(sendMail.mock.calls[0][0].text).toMatch(TAMIL);
    expect(sendMail.mock.calls[0][0].text).toContain('/reset-password?token=');
  });

  describe('the lists of translations', () => {
    const lists = { si: require('../src/i18n/si.json'), ta: require('../src/i18n/ta.json') };
    const placeholders = (text) => (text.match(/\{\w+\}/g) || []).sort();

    function readSource(directory) {
      return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const file = path.join(directory, entry.name);
        if (entry.isDirectory()) return readSource(file);
        return entry.name.endsWith('.js') ? [fs.readFileSync(file, 'utf8')] : [];
      });
    }
    const source = readSource(path.join(__dirname, '../src')).join('\n');

    it.each(Object.keys(lists))('%s has every text the app shows, with the same names in it', (language) => {
      const shown = [...source.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'/g)].map((match) => match[1].replace(/\\'/g, "'"));
      expect(shown.length).toBeGreaterThan(50);
      expect(shown.filter((text) => !lists[language][text])).toEqual([]);
      for (const [text, translation] of Object.entries(lists[language])) {
        expect([text, placeholders(translation)]).toEqual([text, placeholders(text)]);
      }
    });

    it('have the same texts, all of them in use', () => {
      expect(Object.keys(lists.si).sort()).toEqual(Object.keys(lists.ta).sort());
      const inUse = source.replace(/\\'/g, "'");
      expect(Object.keys(lists.si).filter((text) => !inUse.includes(text))).toEqual([]);
    });
  });

  it('shows English when there is no translation', () => {
    expect(translator('si')('Nothing {name}', { name: 'here' })).toBe('Nothing here');
  });
});
