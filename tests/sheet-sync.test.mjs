// Tests for the staff Google Sheet sync (lib/sheet-sync.js), against Postgres (PGlite) with the real migrations
// and a fake Google API. Run: npm test
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { generateKeyPairSync, createVerify } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { syncSheet, columnLetter, TABS } from '../lib/sheet-sync.js';
import { students, teamLeads } from '../db/schema.js';

const pg = new PGlite();
const db = drizzle({ client: pg });
await migrate(db, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
beforeEach(() => pg.exec('truncate student_registrations, teamlead_registrations restart identity'));

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const ENV = {
  STUDENTS_SHEET_ID: 'sheet123',
  GOOGLE_SERVICE_ACCOUNT: JSON.stringify({
    client_email: 'sync@proj.iam.gserviceaccount.com', token_uri: 'https://oauth2.googleapis.com/token',
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  }),
};

// A fake Google: checks the signed token, records every call, and knows which tabs exist.
function fakeGoogle({ tabs = [] } = {}) {
  const calls = [];
  const fetch = async (url, { method, headers, body }) => {
    const json = (x) => ({ ok: true, status: 200, json: async () => x });
    if (url === 'https://oauth2.googleapis.com/token') {
      const [h, c, sig] = new URLSearchParams(body).get('assertion').split('.');
      assert(createVerify('RSA-SHA256').update(`${h}.${c}`).verify(publicKey, sig, 'base64url'), 'JWT signature');
      const claims = JSON.parse(Buffer.from(c, 'base64url'));
      assert.equal(claims.iss, 'sync@proj.iam.gserviceaccount.com');
      assert.equal(claims.scope, 'https://www.googleapis.com/auth/spreadsheets');
      return json({ access_token: 'tok' });
    }
    assert.equal(headers.authorization, 'Bearer tok');
    const path = url.replace('https://sheets.googleapis.com/v4/spreadsheets/sheet123', '');
    calls.push({ method, path, body: body && JSON.parse(body) });
    if (path.startsWith('?')) return json({ sheets: tabs.map((title) => ({ properties: { title } })) });
    return json({});
  };
  return { fetch, calls, call: (p) => calls.find((c) => c.path === p) };
}

const student = (over = {}) => ({
  name: 'דנה כהן', phone: '050-1234567', email: 'dana@example.com', track: 'CS-Single', year: 2,
  industry_exp: false, leadership_exp: true, task_preferences: 'backend', motivation: 'impact', one_liner: 'hi',
  links: 'https://linkedin.com/in/dana', repos: [{ url: 'https://github.com/dana/x', description: 'bot' }],
  ip_hash: 'secret-hash', user_agent: 'Mozilla', coordinator_session: 'sess-1', ...over,
});

test('without configuration it does nothing', async () => {
  const g = fakeGoogle();
  assert.deepEqual(await syncSheet(db, {}, { fetch: g.fetch }), { skipped: 'not configured' });
  assert.equal(g.calls.length, 0);
});

test('creates the missing tabs right-to-left with a frozen header', async () => {
  const g = fakeGoogle({ tabs: ['Sheet1', 'סטודנטים'] });
  await syncSheet(db, ENV, { fetch: g.fetch });
  const added = g.call(':batchUpdate').body.requests.map((r) => r.addSheet.properties);
  assert.deepEqual(added, [{ title: 'ראשי צוותים', rightToLeft: true, gridProperties: { frozenRowCount: 1 } }]);
});

test('writes each tab oldest first, as text, without the private columns', async () => {
  await db.insert(students).values(student({ created_at: new Date('2026-12-20T08:05:00Z') }));
  await db.insert(students).values(student({ name: '=HYPERLINK("http://evil")', phone: '052-0000000', industry_exp: true }));
  await db.insert(teamLeads).values({ name: 'Lead', phone: '054-1111111', experience: 'old answer' });
  const g = fakeGoogle({ tabs: TABS.map((t) => t.title) });
  const result = await syncSheet(db, ENV, { fetch: g.fetch });
  assert.deepEqual(result, { ok: true, counts: { 'סטודנטים': 2, 'ראשי צוותים': 1 } });
  assert.equal(g.call(':batchUpdate'), undefined, 'no tabs to add');

  const { body } = g.call('/values:batchUpdate');
  assert.equal(body.valueInputOption, 'RAW');
  const [s, t] = body.data;
  const last = columnLetter(TABS[0].columns.length);
  assert.equal(s.range, `'סטודנטים'!A1:${last}3`);
  const [header, first, second] = s.values;
  const col = (row, h) => row[header.indexOf(h)];
  assert.equal(col(first, 'מס׳'), 1); assert.equal(col(second, 'מס׳'), 2);
  assert.equal(col(first, 'נשלח'), '2026-12-20 10:05'); // Israel time
  assert.equal(col(first, 'ניסיון בתעשייה'), 'לא'); assert.equal(col(second, 'ניסיון בתעשייה'), 'כן');
  assert.equal(col(first, 'פרויקט צד'), ''); // not answered
  assert.equal(col(first, 'ריפוזיטוריז'), 'https://github.com/dana/x — bot');
  assert.equal(col(second, 'שם'), '=HYPERLINK("http://evil")'); // RAW: shown as text
  const all = JSON.stringify(body);
  for (const hidden of ['secret-hash', 'Mozilla', 'sess-1']) assert(!all.includes(hidden), `${hidden} leaked`);
  assert(t.values[0].includes('ניסיון (ישן)')); assert.equal(t.values[1][t.values[0].indexOf('ניסיון (ישן)')], 'old answer');

  // Rows below the data are cleared in our columns only, so staff notes to the right are kept.
  assert.deepEqual(g.call('/values:batchClear').body.ranges, [`'סטודנטים'!A4:${last}`, `'ראשי צוותים'!A3:${columnLetter(TABS[1].columns.length)}`]);
});

test('a Google error is reported', async () => {
  const g = fakeGoogle({ tabs: TABS.map((t) => t.title) });
  const failing = async (url, opts) => (url.includes('batchUpdate') ? { ok: false, status: 403 } : g.fetch(url, opts));
  await assert.rejects(syncSheet(db, ENV, { fetch: failing }), /google sheets \/values:batchUpdate: 403/);
});

test('column letters', () => {
  assert.deepEqual([1, 26, 27, 40, 52, 53].map(columnLetter), ['A', 'Z', 'AA', 'AN', 'AZ', 'BA']);
});
