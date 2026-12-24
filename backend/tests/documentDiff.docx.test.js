const request = require('supertest');
const app = require('../src/app');
const db = require('../src/config/db');
const { saveUploadedFile } = require('../src/services/fileStorageService');
const { computeWordDiff } = require('../src/services/documentDiffService');
const { extractDocxText } = require('../src/services/documentTextService');
const { createTenant, createUser, createDocumentType, docxBuffer, removeTenants } = require('./helpers/fixtures');

const textOf = (chunks, type) => chunks.filter((c) => c.type === type).map((c) => c.text).join(' ');

describe('comparing Word document versions', () => {
  let tenantId;
  let user;
  let instanceId;

  beforeAll(async () => {
    tenantId = await createTenant();
    user = await createUser(tenantId);
    const templatePath = await saveUploadedFile(tenantId, await docxBuffer('Payment due in 30 days.'), 'docx');
    const { documentTypeId } = await createDocumentType(tenantId, user.id, {
      contentFormat: 'docx',
      templatePayload: { file_path: templatePath },
      stages: [{ assignee_type: 'user', assignee_user_id: user.id }],
    });
    const started = await request(app).post('/instances').set(user.auth).send({ documentTypeId });
    instanceId = started.body.id;
    for (const buffer of [
      await docxBuffer('Payment due in 60 days.'),
      await docxBuffer('Payment due in 90 days.', 'Late fees apply.'),
    ]) {
      await request(app).post(`/instances/${instanceId}/versions`).set(user.auth).attach('file', buffer, 'a.docx').expect(201);
    }
  });

  afterAll(async () => {
    await removeTenants(tenantId);
    await db.destroy();
  });

  it('shows the words that changed between two uploaded .docx versions', async () => {
    const res = await request(app).get(`/instances/${instanceId}/diff?fromVersion=1&toVersion=2`).set(user.auth);
    expect(res.status).toBe(200);
    expect(textOf(res.body.wordDiff, 'removed')).toContain('60');
    expect(textOf(res.body.wordDiff, 'added')).toContain('90');
    expect(textOf(res.body.wordDiff, 'added')).toMatch(/Late\s+fees\s+apply/);
    expect(res.body.stats.changes).toBeGreaterThan(0);
  });

  it('compares the original .docx template with the first upload', async () => {
    const res = await request(app).get(`/instances/${instanceId}/diff?fromVersion=0&toVersion=1`).set(user.auth);
    expect(res.status).toBe(200);
    expect(textOf(res.body.wordDiff, 'removed')).toContain('30');
    expect(textOf(res.body.wordDiff, 'added')).toContain('60');
  });

  it('reports an unreadable file as an error, never as "no differences"', async () => {
    const broken = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(20)]);
    await request(app).post(`/instances/${instanceId}/versions`).set(user.auth).attach('file', broken, 'a.docx').expect(201);
    const res = await request(app).get(`/instances/${instanceId}/diff?fromVersion=2&toVersion=3`).set(user.auth);
    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/version 3/i);
  });
});

describe('comparing long documents', () => {
  // ~30 pages. The old algorithm allocated a words x words table for this.
  const words = Array.from({ length: 15000 }, (_, i) => `word${i % 997}`);

  it('finds one changed word in a long document quickly', () => {
    const edited = [...words];
    edited[7000] = 'CHANGED';
    const startedAt = Date.now();
    const diff = computeWordDiff(words.join(' '), edited.join(' '));
    expect(textOf(diff, 'added')).toBe('CHANGED');
    expect(Date.now() - startedAt).toBeLessThan(2000);
  });

  it('stays bounded, and still reports changes, when a long document is fully rewritten', () => {
    const rewritten = words.map((_, i) => `new${(i * 7) % 991}`);
    const startedAt = Date.now();
    const diff = computeWordDiff(words.join(' '), rewritten.join(' '));
    expect(textOf(diff, 'added')).toContain('new7');
    expect(textOf(diff, 'removed')).toContain('word1');
    expect(Date.now() - startedAt).toBeLessThan(5000);
  });

  it('stops unpacking a file that hides how large it is', async () => {
    const buffer = await docxBuffer(' '.repeat(3 * 1024 * 1024));
    // Claim 100 bytes for the big entry, in both places a zip states its size.
    for (const [signature, sizeOffset] of [['504b0102', 24], ['504b0304', 22]]) {
      const marker = Buffer.from(signature, 'hex');
      for (let at = buffer.indexOf(marker); at !== -1; at = buffer.indexOf(marker, at + 4)) {
        if (buffer.readUInt32LE(at + sizeOffset) > 1024 * 1024) buffer.writeUInt32LE(100, at + sizeOffset);
      }
    }
    await expect(extractDocxText(buffer, 1024 * 1024)).rejects.toThrow('too large');
  });
});
