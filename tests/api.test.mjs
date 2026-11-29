// API tests: the real handler against a real Postgres (PGlite, in memory).
// Run: npm test
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { handleRegistration, RATE_LIMIT } from '../lib/registration.js';

const db = new PGlite();
await db.exec(readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8'));
beforeEach(() => db.exec('truncate registrations'));

const HOST = 'c4g.example';
const H = { host: HOST, origin: `https://${HOST}`, 'content-type': 'application/json', 'user-agent': 'test' };
const call = (form, data, { headers = H, method = 'POST', ip, raw } = {}) =>
  handleRegistration({ method, headers, ip, body: raw ?? JSON.stringify({ form, data }) }, db);
const rows = async () => (await db.query('select * from registrations order by id')).rows;

const base = { name: 'דנה כהן', phone: '050-1234567', email: 'dana@post.runi.ac.il' };
const student = (o = {}) => ({
  ...base, track: 'CS-Single', year: '2', industry_exp: 'yes', industry_roles: 'Backend intern',
  leadership_exp: 'no', tech_lead: 'no', product_lead: 'no',
  task_preferences: 'פיתוח', motivation: 'impact', one_liner: 'curious', links: 'https://www.linkedin.com/in/x', ...o,
});
const forms = {
  student: student(),
  teamlead: { ...base, program: 'שנה ג', experience: 'led a team', links: 'github.com/x' },
  ngo: { org_name: 'עמותה', name: 'x', phone: '0501234567', need: 'אתגר' },
  mentor: { name: 'x', phone: '+972501234567', availability: 'semester' },
};

test('valid submission for each form is stored', async () => {
  for (const [form, data] of Object.entries(forms)) assert.equal((await call(form, data)).status, 201, form);
  const r = await rows();
  assert.deepEqual(r.map((x) => x.form), ['student', 'teamlead', 'ngo', 'mentor']);
  assert.equal(r[0].name, 'דנה כהן'); assert.equal(r[0].data.industry_roles, 'Backend intern');
  assert.equal(r[0].data.name, undefined, 'contact fields are columns, not duplicated in data');
});

// ---------- XSS / injection payloads are stored inert and never echoed ----------
const PAYLOADS = [
  '<script>alert(1)</script>', '"><img src=x onerror=alert(1)>', "'); DROP TABLE registrations;--",
  "1' OR '1'='1", '${7*7}{{7*7}}', '=HYPERLINK("http://evil","x")', '<svg/onload=alert(1)>',
  '‮גלגל', 'שלום 🚀 "quotes" & <tags>', 'a\r\nb\rc', '$1 $2 \\x00',
];
test('XSS/SQL payloads are stored verbatim, not executed, never echoed', async () => {
  for (const p of PAYLOADS) {
    const res = await call('ngo', { ...forms.ngo, org_name: p, need: p });
    assert.equal(res.status, 201, p);
    assert(!JSON.stringify(res.body).includes(p.slice(0, 5)) || p.length < 5, 'response must not echo input');
  }
  const r = await rows();
  assert.equal(r.length, PAYLOADS.length, 'table still exists and has every row');
  r.forEach((row, i) => assert.equal(row.data.org_name, PAYLOADS[i].replace(/\r\n?/g, '\n').trim()));
});
test('null bytes are stripped (Postgres would reject them)', async () => {
  assert.equal((await call('ngo', { ...forms.ngo, need: 'a\u0000b' })).status, 201);
  assert.equal((await rows())[0].data.need, 'ab');
});
test('error responses list field names only, never values', async () => {
  const res = await call('student', student({ links: 'javascript:alert(document.cookie)' }));
  assert.equal(res.status, 400); assert.deepEqual(res.body.fields, ['links']);
  assert(!JSON.stringify(res.body).includes('javascript'));
});

// ---------- links ----------
for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,<script>', 'vbscript:x', 'ftp://x.com', 'not a url', '//evil.com']) {
  test(`student link rejected: ${bad}`, async () => assert.equal((await call('student', student({ links: bad }))).status, 400));
}
for (const good of ['https://www.linkedin.com/in/דנה', 'http://example.com/cv.pdf', 'https://drive.google.com/file/d/abc/view?usp=sharing']) {
  test(`student link accepted: ${good}`, async () => assert.equal((await call('student', student({ links: good }))).status, 201));
}

// ---------- field validation ----------
const invalid = {
  'unknown field': student({ is_admin: 'true' }),
  'missing email': student({ email: '' }),
  'bad email': student({ email: 'not-an-email' }),
  'missing phone': student({ phone: '' }),
  'bad phone': student({ phone: 'call me' }),
  'bad track': student({ track: 'Hacker' }),
  'bad year': student({ year: '7' }),
  'bad yes/no': student({ tech_lead: 'maybe' }),
  'missing conditional answer': student({ industry_roles: '' }),
  'answer to hidden question': student({ side_project: 'yes' }),
  'no-industry without side_project': student({ industry_exp: 'no', industry_roles: undefined }),
  'grades missing': student({ industry_exp: 'no', industry_roles: undefined, side_project: 'no' }),
  'grade too high': student({ industry_exp: 'no', industry_roles: undefined, side_project: 'no', grade_intro: '101', grade_ds: '90', grade_c: '90', grade_adv: '90', grade_algo: '90' }),
  'grade not a number': student({ industry_exp: 'no', industry_roles: undefined, side_project: 'no', grade_intro: 'A+', grade_ds: '90', grade_c: '90', grade_adv: '90', grade_algo: '90' }),
  'tech_lead yes without why': student({ tech_lead: 'yes' }),
  'too long': student({ motivation: 'x'.repeat(3001) }),
  'whitespace only': student({ motivation: '   ' }),
};
for (const [label, data] of Object.entries(invalid)) {
  test(`rejected: ${label}`, async () => {
    for (const k of Object.keys(data)) if (data[k] === undefined) delete data[k];
    assert.equal((await call('student', data)).status, 400);
    assert.equal((await rows()).length, 0);
  });
}
test('accepted: grades path and side-project path', async () => {
  const g = student({ industry_exp: 'no', side_project: 'no', grade_intro: '95', grade_ds: '88', grade_c: '0', grade_adv: '100', grade_algo: '77' });
  delete g.industry_roles;
  assert.equal((await call('student', g)).status, 201);
  const pr = student({ industry_exp: 'no', side_project: 'yes', project_details: 'bot' }); delete pr.industry_roles;
  assert.equal((await call('student', pr)).status, 201);
  assert.equal((await rows())[0].data.grade_c, 0);
});

// ---------- request-level protections ----------
test('unknown form rejected', async () => assert.equal((await call('admin', forms.ngo)).status, 400));
test('non-string values rejected', async () => assert.equal((await call('ngo', { ...forms.ngo, need: { $gt: '' } })).status, 400));
test('bad JSON rejected', async () => assert.equal((await call(null, null, { raw: '{oops' })).status, 400));
test('oversized body rejected', async () => assert.equal((await call('ngo', { ...forms.ngo, need: 'x'.repeat(70000) })).status, 413));
test('GET rejected', async () => assert.equal((await call('ngo', forms.ngo, { method: 'GET' })).status, 405));
test('non-JSON content type rejected', async () => assert.equal((await call('ngo', forms.ngo, { headers: { ...H, 'content-type': 'text/plain' } })).status, 415));
for (const [label, origin] of [['other site', 'https://evil.com'], ['lookalike', `https://${HOST}.evil.com`], ['missing', undefined], ['garbage', 'null']]) {
  test(`cross-site request blocked: ${label}`, async () => {
    const headers = { ...H }; if (origin === undefined) delete headers.origin; else headers.origin = origin;
    assert.equal((await call('ngo', forms.ngo, { headers })).status, 403);
    assert.equal((await rows()).length, 0);
  });
}
test('honeypot: reports success, stores nothing', async () => {
  assert.equal((await call('ngo', { ...forms.ngo, botcheck: 'on' })).status, 200);
  assert.equal((await rows()).length, 0);
});
test('rate limit per IP, IP stored only as a hash', async () => {
  for (let i = 0; i < RATE_LIMIT.max; i++) assert.equal((await call('ngo', forms.ngo, { ip: '1.2.3.4' })).status, 201);
  assert.equal((await call('ngo', forms.ngo, { ip: '1.2.3.4' })).status, 429);
  assert.equal((await call('ngo', forms.ngo, { ip: '5.6.7.8' })).status, 201, 'other IPs unaffected');
  const r = await rows();
  assert(r.every((x) => /^[0-9a-f]{64}$/.test(x.ip_hash) && !JSON.stringify(x).includes('1.2.3.4')));
});

// ---------- replay what the real browser sent ----------
const cap = new URL('./out/db_payloads.json', import.meta.url);
test('replays every payload captured from the browser test', { skip: !existsSync(cap) && 'run the e2e test first' }, async () => {
  const payloads = JSON.parse(readFileSync(cap, 'utf8'));
  for (const p of payloads) assert.equal((await call(p.form, p.data)).status, 201, JSON.stringify(p).slice(0, 200));
  assert.equal((await rows()).length, payloads.length);
});
