// Tests for "Found a problem? Tell us" (lib/feedback.js), against Postgres (PGlite) with the real migrations.
// Run: npm test
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { handleFeedback, FEEDBACK_LIMITS } from '../lib/feedback.js';

const pg = new PGlite();
const db = drizzle({ client: pg });
await migrate(db, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
beforeEach(() => pg.exec('truncate site_feedback'));

const HOST = 'c4g.example';
const H = { host: HOST, origin: `https://${HOST}`, 'content-type': 'application/json', 'user-agent': 'test-agent' };
const send = (data, { headers = H, ip = '1.2.3.4', raw, method = 'POST' } = {}) =>
  handleFeedback({ method, headers, ip, body: raw ?? JSON.stringify(data) }, db, { salt: 's' });
const rows = async () => (await pg.query('select * from site_feedback order by id')).rows;

test('a report is stored with its page, language and screen size', async () => {
  const res = await send({ message: '  The English menu overlaps the logo on my phone ', contact: 'dana@example.com', page: '/#projects', lang: 'en', viewport: '390x844' });
  assert.equal(res.status, 201);
  const [r] = await rows();
  assert.equal(r.message, 'The English menu overlaps the logo on my phone');
  assert.equal(r.contact, 'dana@example.com'); assert.equal(r.page, '/#projects');
  assert.equal(r.lang, 'en'); assert.equal(r.viewport, '390x844'); assert.equal(r.user_agent, 'test-agent');
  assert.match(r.ip_hash, /^[0-9a-f]{64}$/);
});

test('only the message is required', async () => {
  assert.equal((await send({ message: 'כפתור השליחה לא עובד', contact: '', page: '', lang: '', viewport: '' })).status, 201);
  const [r] = await rows();
  assert.equal(r.contact, null); assert.equal(r.page, null); assert.equal(r.lang, null);
});

test('the honeypot pretends success and stores nothing', async () => {
  assert.equal((await send({ message: 'buy now', botcheck: 'on' })).status, 200);
  assert.equal((await rows()).length, 0);
});

test('the per-IP daily limit', async () => {
  for (let i = 0; i < FEEDBACK_LIMITS.perIpPerDay; i++) assert.equal((await send({ message: `report ${i}` })).status, 201);
  assert.equal((await send({ message: 'one more' })).status, 429);
  assert.equal((await send({ message: 'other network' }, { ip: '5.6.7.8' })).status, 201);
});

test('XSS stays inert text', async () => {
  const msg = '<img src=x onerror="alert(1)"> \'); DROP TABLE site_feedback;--';
  assert.equal((await send({ message: msg })).status, 201);
  assert.equal((await rows())[0].message, msg);
});

for (const [what, data, opts] of [
  ['GET', { message: 'hello' }, { method: 'GET' }],
  ['cross-origin', { message: 'hello' }, { headers: { ...H, origin: 'https://evil.com' } }],
  ['not JSON', { message: 'hello' }, { headers: { ...H, 'content-type': 'text/plain' } }],
  ['bad JSON', null, { raw: '{oops' }],
  ['empty message', { message: '   ' }],
  ['message too short', { message: 'x' }],
  ['message too long', { message: 'x'.repeat(FEEDBACK_LIMITS.messageChars + 1) }],
  ['unknown field', { message: 'hello', ip_hash: 'x' }],
  ['bad language', { message: 'hello', lang: 'fr' }],
  ['bad viewport', { message: 'hello', viewport: '<script>' }],
  ['message not a string', { message: { $gt: '' } }],
  ['body too large', null, { raw: JSON.stringify({ message: 'x'.repeat(9000) }) }],
]) {
  test(`rejected: ${what}`, async () => {
    const res = await send(data, opts);
    assert(res.status >= 400 && res.status < 500, `${what}: ${res.status}`);
    assert.equal((await rows()).length, 0);
  });
}
