const request = require('supertest');
const bcrypt = require('bcryptjs');
const app = require('../src/app');
const db = require('../src/config/db');
const { login } = require('../src/services/authService');

const TENANT_ID = '11111111-1111-1111-1111-111111111111';
const USER_ID = '22222222-2222-2222-2222-222222222222';

describe('POST /auth/login', () => {
  beforeAll(async () => {
    await db('tenants').insert({ id: TENANT_ID, name: 'Test Tenant' }).onConflict('id').ignore();
    const passwordHash = await bcrypt.hash('correct-password', 10);
    await db('users')
      .insert({
        id: USER_ID,
        tenant_id: TENANT_ID,
        email: 'login-test@example.com',
        password_hash: passwordHash,
        is_admin: true,
      })
      .onConflict('id')
      .ignore();
  });

  afterAll(async () => {
    await db('users').where({ id: USER_ID }).del();
    await db('tenants').where({ id: TENANT_ID }).del();
    await db.destroy();
  });

  it('returns a JWT for valid credentials', async () => {
    const response = await request(app)
      .post('/auth/login')
      .send({ email: 'login-test@example.com', password: 'correct-password' });

    expect(response.status).toBe(200);
    expect(typeof response.body.token).toBe('string');
  });

  it('returns 401 with a generic message for a wrong password', async () => {
    const response = await request(app)
      .post('/auth/login')
      .send({ email: 'login-test@example.com', password: 'wrong-password' });

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: 'Invalid email or password' });
  });

  it('returns 401 with the same generic message for an unknown email', async () => {
    const response = await request(app)
      .post('/auth/login')
      .send({ email: 'nobody@example.com', password: 'whatever' });

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: 'Invalid email or password' });
  });

  it('returns 400 when email or password is missing', async () => {
    const response = await request(app).post('/auth/login').send({ password: 'x' });
    expect(response.status).toBe(400);
  });

  it('takes as long for an unknown email as for a wrong password', async () => {
    const timeOf = async (email) => {
      const start = process.hrtime.bigint();
      await expect(login(email, 'wrong-password')).rejects.toMatchObject({ statusCode: 401 });
      return Number(process.hrtime.bigint() - start) / 1e6;
    };
    const known = [];
    const unknown = [];
    for (let i = 0; i < 7; i += 1) {
      known.push(await timeOf('login-test@example.com'));
      unknown.push(await timeOf('nobody@example.com'));
    }
    const middle = (times) => times.sort((a, b) => a - b)[3];

    // Without the same work for both, the unknown one is at least 10 times faster.
    expect(middle(unknown)).toBeGreaterThan(middle(known) / 2);
    expect(middle(unknown)).toBeLessThan(middle(known) * 2);
  });

  it.each(['login-test@example.com', 'nobody@example.com'])(
    'answers 400 to a password that is not text, whether the email exists or not (%s)',
    async (email) => {
      const response = await request(app).post('/auth/login').send({ email, password: 12345678 });
      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: 'email and password are required' });
    },
  );
});
