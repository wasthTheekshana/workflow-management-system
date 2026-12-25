const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const app = require('../src/app');
const db = require('../src/config/db');
const { validateEnv } = require('../src/config/env');
const { signDownloadToken } = require('../src/utils/downloadToken');
const { createTenant, createUser, removeTenants } = require('./helpers/fixtures');

const ADDRESS_LIMIT = 300;

let tenantId;
let nimal;
let kamala;

// Every test plays an office of its own: one internet address for everybody.
let office;
let lastOffice = 0;
beforeEach(() => {
  lastOffice += 1;
  office = `203.0.113.${lastOffice}`;
});

beforeAll(async () => {
  tenantId = await createTenant();
  nimal = await createUser(tenantId);
  kamala = await createUser(tenantId);
});

afterAll(async () => {
  await removeTenants(tenantId);
  await db.destroy();
});

const visit = (path, headers = {}) => request(app).get(path).set('X-Forwarded-For', office).set(headers);
const limitOf = (response) => Number(response.headers['ratelimit-limit']);
const remaining = (response) => Number(response.headers['ratelimit-remaining']);

async function useUpTheAddress(headers = {}) {
  for (let sent = 0; sent < ADDRESS_LIMIT; sent += 50) {
    // eslint-disable-next-line no-await-in-loop
    await Promise.all(Array.from({ length: 50 }, () => visit('/no-such-page', headers)));
  }
}

describe('how many requests someone may send', () => {
  it('lets people keep working when others at the same address have used it up', async () => {
    await useUpTheAddress();
    expect((await visit('/no-such-page')).status).toBe(429);

    expect((await visit('/notifications/unread-count', nimal.auth)).status).toBe(200);
  });

  it('counts each signed-in person on their own', async () => {
    const first = remaining(await visit('/notifications/unread-count', nimal.auth));
    const second = remaining(await visit('/notifications/unread-count', nimal.auth));
    const colleague = await visit('/notifications/unread-count', kamala.auth);

    expect(second).toBe(first - 1);
    expect(remaining(colleague)).toBe(limitOf(colleague) - 1);
  });

  it('follows a person from one address to another', async () => {
    const atWork = remaining(await visit('/notifications/unread-count', nimal.auth));
    office = '198.51.100.7';
    expect(remaining(await visit('/notifications/unread-count', nimal.auth))).toBe(atWork - 1);
  });

  it('gives a forged sign-in no allowance of its own', async () => {
    const forged = (sub) => ({ Authorization: `Bearer ${jwt.sign({ sub, tenant_id: tenantId }, 'x'.repeat(40))}` });
    const first = await visit('/no-such-page', forged('someone'));
    const second = await visit('/no-such-page', forged('someone-else'));

    expect(limitOf(first)).toBe(ADDRESS_LIMIT);
    expect(remaining(second)).toBe(remaining(first) - 1);
  });

  it('answers in the form the pages can show', async () => {
    await useUpTheAddress();
    const refused = await visit('/no-such-page');
    expect(refused.status).toBe(429);
    expect(refused.body.error).toMatch(/too many requests/i);
  });
});

// All documents reach the document server from one address.
describe('the document server', () => {
  const callbackToken = (claims = {}, secret = validateEnv().onlyoffice.jwtSecret) =>
    jwt.sign({ purpose: 'onlyoffice-callback', resourceType: 'instances', resourceId: 'doc', tenantId, actorUserId: nimal.id, ...claims }, secret);
  const save = (token) =>
    request(app).post(`/files/callback/instances/doc?callbackToken=${token}`).set('X-Forwarded-For', office).send({});

  it('can still fetch and save documents when its address has been used up', async () => {
    await useUpTheAddress();

    // The file does not exist, which the app logs.
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    expect((await visit(`/files/signed-download?token=${signDownloadToken('x/none.docx')}`)).status).not.toBe(429);
    log.mockRestore();
    expect((await save(callbackToken())).status).not.toBe(429);
  });

  it('is counted for each document', async () => {
    const first = await save(callbackToken());
    const other = await save(callbackToken({ resourceId: 'another' }));
    expect(remaining(await save(callbackToken()))).toBe(remaining(first) - 1);
    expect(remaining(other)).toBe(limitOf(other) - 1);
  });

  it('keeps its allowance when someone who can open the document replays its links', async () => {
    const link = `/files/signed-download?token=${signDownloadToken('x/shared-template.docx')}`;
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    const saved = remaining(await save(callbackToken({ resourceId: 'replayed' })));
    const fetched = remaining(await visit(link));

    const documentServer = office;
    office = '198.51.100.99';
    for (let i = 0; i < 5; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      await Promise.all([save(callbackToken({ resourceId: 'replayed' })), visit(link)]);
    }
    office = documentServer;

    expect(remaining(await save(callbackToken({ resourceId: 'replayed' })))).toBe(saved - 1);
    expect(remaining(await visit(link))).toBe(fetched - 1);
    log.mockRestore();
  });

  it('gives forged links no allowance of their own', async () => {
    await useUpTheAddress();
    expect((await visit(`/files/signed-download?token=${jwt.sign({ purpose: 'file-download', filePath: 'a' }, 'x'.repeat(40))}`)).status).toBe(429);
    expect((await save(callbackToken({}, 'x'.repeat(40)))).status).toBe(429);
  });

  it('does not let its links open an allowance on other pages', async () => {
    const response = await visit(`/no-such-page?token=${signDownloadToken('x/none.docx')}&callbackToken=${callbackToken()}`);
    expect(limitOf(response)).toBe(ADDRESS_LIMIT);
  });
});

describe('signing in', () => {
  const PASSWORD = 'correct-horse';
  const signIn = (password) =>
    request(app).post('/auth/login').set('X-Forwarded-For', office).send({ email: nimal.email, password });

  beforeAll(async () => {
    await db('users').where({ id: nimal.id }).update({ password_hash: await bcrypt.hash(PASSWORD, 4) });
  });

  it('lets a whole office sign in at the same time of day', async () => {
    const statuses = [];
    for (let i = 0; i < 15; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      statuses.push((await signIn(PASSWORD)).status);
    }
    expect(statuses).toEqual(Array(15).fill(200));
  });

  it('still stops guessing after ten wrong passwords, even with good ones in between', async () => {
    for (let i = 0; i < 10; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      expect((await signIn('wrong')).status).toBe(401);
      // eslint-disable-next-line no-await-in-loop
      if (i < 9) await signIn(PASSWORD);
    }
    expect((await signIn('wrong')).status).toBe(429);
    expect((await signIn(PASSWORD)).status).toBe(429);
  });
});
