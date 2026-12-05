// Local test server: serves the static site and runs POST /api/register through the
// real handler (lib/registration.js) into an in-memory Postgres (PGlite).
// POST /api/ask runs lib/coordinator.js with the real Claude API when ANTHROPIC_API_KEY is set, or a
// canned stand-in coordinator otherwise (free; enough to test the terminal).
// GET /__test/rows returns the stored rows; POST /__test/reset clears them.
// Usage: node tests/dev-server.mjs [port]   (prints "listening <port>")
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import Anthropic from '@anthropic-ai/sdk';
import { handleRegistration } from '../lib/registration.js';
import { handleAsk } from '../lib/coordinator.js';
import { handleFeedback } from '../lib/feedback.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const client = new PGlite();
const db = drizzle({ client });
await migrate(db, { migrationsFolder: path.join(ROOT, 'drizzle') });
const TABLES = { student: 'student_registrations', teamlead: 'teamlead_registrations', ngo: 'ngo_registrations', mentor: 'mentor_registrations' };
// Stand-in coordinator for local runs without an API key: answers from a couple of canned lines.
const cannedCoordinator = { beta: { messages: { create: async ({ model, messages }) => {
  const q = messages.at(-1).content.toLowerCase();
  const text = /when|book/.test(q) ? 'Ronen booked on Wednesday evening, I think.'
    : /ai\b|bot|real/.test(q) ? "I'm a simulated coordinator for this exercise. Ask away!"
    : "Good question! I'd have to check and get back to you. (local stand-in coordinator)";
  return { model, stop_reason: 'end_turn', content: [{ type: 'text', text }] };
} } } };
const coordinatorClient = process.env.ANTHROPIC_API_KEY ? new Anthropic() : cannedCoordinator;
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
    if (url.pathname === '/api/ask') {
      let raw = ''; for await (const c of req) raw += c;
      const r = await handleAsk({ method: req.method, headers: req.headers, body: raw, ip: req.headers['x-test-ip'] }, db, { client: coordinatorClient });
      return send(r.status, r.body);
    }
    if (url.pathname === '/api/feedback') {
      let raw = ''; for await (const c of req) raw += c;
      const r = await handleFeedback({ method: req.method, headers: req.headers, body: raw, ip: req.headers['x-test-ip'] }, db);
      return send(r.status, r.body);
    }
    if (url.pathname === '/__test/feedback') return send(200, (await client.query('select * from site_feedback order by id')).rows);
    if (url.pathname === '/__test/questions') return send(200, (await client.query('select * from coordinator_questions order by id')).rows);
    // All rows from every form table, oldest first, each tagged with its form.
    if (url.pathname === '/__test/rows') {
      const all = [];
      for (const [form, t] of Object.entries(TABLES)) for (const r of (await client.query(`select * from ${t}`)).rows) all.push({ form, ...r });
      all.sort((a, b) => new Date(a.created_at) - new Date(b.created_at) || a.id - b.id);
      return send(200, all);
    }
    if (url.pathname === '/__test/reset') { await client.exec(`truncate ${Object.values(TABLES).join(', ')}`); return send(200, { ok: true }); }
    const file = path.join(ROOT, url.pathname === '/' ? 'index.html' : path.normalize(url.pathname));
    if (!file.startsWith(ROOT)) return send(403, 'forbidden', 'text/plain');
    return send(200, await readFile(file), TYPES[path.extname(file)] || 'application/octet-stream');
  } catch (e) {
    if (e.code === 'ENOENT') return send(404, 'not found', 'text/plain');
    console.error(e); return send(500, { ok: false, error: 'server_error' });
  }
});
server.listen(Number(process.argv[2] || 0), '127.0.0.1', () => console.log('listening', server.address().port));
