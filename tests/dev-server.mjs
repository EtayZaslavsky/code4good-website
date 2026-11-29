// Local test server: serves the static site and runs POST /api/register through the
// real handler (lib/registration.js) into an in-memory Postgres (PGlite).
// GET /__test/rows returns the stored rows; POST /__test/reset clears them.
// Usage: node tests/dev-server.mjs [port]   (prints "listening <port>")
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { handleRegistration } from '../lib/registration.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const db = new PGlite();
await db.exec(readFileSync(path.join(ROOT, 'db/schema.sql'), 'utf8'));
const TYPES = { '.html': 'text/html; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const send = (status, body, type = 'application/json') => { res.writeHead(status, { 'Content-Type': type }); res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
  try {
    if (url.pathname === '/api/register') {
      let raw = ''; for await (const c of req) raw += c;
      // Rate limiting is unit-tested separately; only enable it here when a test asks.
      const ip = req.headers['x-test-ip'];
      const r = await handleRegistration({ method: req.method, headers: req.headers, body: raw, ip }, db);
      return send(r.status, r.body);
    }
    if (url.pathname === '/__test/rows') return send(200, (await db.query('select * from registrations order by id')).rows);
    if (url.pathname === '/__test/reset') { await db.exec('truncate registrations'); return send(200, { ok: true }); }
    const file = path.join(ROOT, url.pathname === '/' ? 'index.html' : path.normalize(url.pathname));
    if (!file.startsWith(ROOT)) return send(403, 'forbidden', 'text/plain');
    return send(200, await readFile(file), TYPES[path.extname(file)] || 'application/octet-stream');
  } catch (e) {
    if (e.code === 'ENOENT') return send(404, 'not found', 'text/plain');
    console.error(e); return send(500, { ok: false, error: 'server_error' });
  }
});
server.listen(Number(process.argv[2] || 0), '127.0.0.1', () => console.log('listening', server.address().port));
