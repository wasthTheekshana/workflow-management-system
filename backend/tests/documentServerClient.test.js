const http = require('http');
const { downloadSavedBuffer } = require('../src/services/documentServerClient');

const originalEnv = { ...process.env };

function startServer(body) {
  const requests = [];
  const server = http.createServer((req, res) => {
    requests.push(req.url);
    res.end(body);
  });
  return new Promise((resolve) => {
    server.listen(0, 'localhost', () => resolve({ server, requests, port: server.address().port }));
  });
}

describe('downloading a saved document over the private address', () => {
  let documentServer;
  let otherServer;

  beforeAll(async () => {
    documentServer = await startServer('document');
    otherServer = await startServer('secret');
    process.env.ONLYOFFICE_DOCUMENT_SERVER_URL = 'http://office.example.com';
    process.env.ONLYOFFICE_INTERNAL_URL = `http://localhost:${documentServer.port}`;
  });

  afterAll(async () => {
    process.env = originalEnv;
    await Promise.all([documentServer, otherServer].map(({ server }) => new Promise((resolve) => server.close(resolve))));
  });

  it('keeps the path and signature of the public address', async () => {
    const buffer = await downloadSavedBuffer('http://office.example.com/cache/output.docx?md5=a%2Bb&expires=1');
    expect(buffer.toString()).toBe('document');
    expect(documentServer.requests).toContain('/cache/output.docx?md5=a%2Bb&expires=1');
  });

  it('never lets the path choose another server', async () => {
    const buffer = await downloadSavedBuffer(`http://office.example.com//localhost:${otherServer.port}/secret`);
    expect(buffer.toString()).toBe('document');
    expect(otherServer.requests).toHaveLength(0);
  });
});
