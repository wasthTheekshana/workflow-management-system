const express = require('express');
const request = require('supertest');
const { authenticate } = require('../src/middleware/auth');
const { requireAdmin } = require('../src/middleware/requireAdmin');
const errorHandler = require('../src/middleware/errorHandler');
const db = require('../src/config/db');
const { createTenant, createUser, removeTenants } = require('./helpers/fixtures');

function buildTestApp() {
  const app = express();
  app.get('/admin-only', authenticate, requireAdmin, (req, res) => {
    res.status(200).json({ ok: true });
  });
  app.use(errorHandler);
  return app;
}

describe('requireAdmin middleware', () => {
  const app = buildTestApp();
  let tenantId;

  beforeAll(async () => {
    tenantId = await createTenant();
  });

  afterAll(async () => {
    await removeTenants(tenantId);
    await db.destroy();
  });

  it('rejects a non-admin user with 403', async () => {
    const user = await createUser(tenantId);
    const response = await request(app).get('/admin-only').set(user.auth);
    expect(response.status).toBe(403);
    expect(response.body).toEqual({ error: 'Admin privileges required' });
  });

  it('allows an admin user through', async () => {
    const admin = await createUser(tenantId, { isAdmin: true });
    const response = await request(app).get('/admin-only').set(admin.auth);
    expect(response.status).toBe(200);
  });
});
