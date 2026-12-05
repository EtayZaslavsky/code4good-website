// API tests: the real handler + Drizzle against a real Postgres (PGlite, in memory),
// with the schema created by the same migrations that run in production.
// Run: npm test
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { handleRegistration, RATE_LIMIT } from '../lib/registration.js';

const client = new PGlite();
const db = drizzle({ client });
await migrate(db, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
const T = { student: 'student_registrations', teamlead: 'teamlead_registrations', ngo: 'ngo_registrations', mentor: 'mentor_registrations' };
beforeEach(() => client.exec(`truncate ${Object.values(T).join(', ')}`));

const HOST = 'c4g.example';
const H = { host: HOST, origin: `https://${HOST}`, 'content-type': 'application/json', 'user-agent': 'test' };
const call = (form, data, { headers = H, method = 'POST', ip, raw } = {}) =>
  handleRegistration({ method, headers, ip, body: raw ?? JSON.stringify({ form, data }) }, db);
const rows = async (form = 'student') => (await client.query(`select * from ${T[form]} order by id`)).rows;
const total = async () => (await Promise.all(Object.keys(T).map(rows))).flat().length;

const base = { name: 'דנה כהן', phone: '050-1234567', email: 'dana@post.runi.ac.il' };
const student = (o = {}) => ({
  ...base, track: 'CS-Single', year: '2', industry_exp: 'yes', industry_roles: 'Backend intern',
  leadership_exp: 'no',
  task_preferences: 'פיתוח', least_interested: 'Only writing docs', motivation: 'impact', one_liner: 'curious', ai_chat_text: 'I plan with Claude Code, then review every diff.', links: 'https://www.linkedin.com/in/x', ...o,
});
// A correct challenge submission (the answer to the agent-log challenge in index.html).
const CH = { challenge_answer: 'FC4A7B', challenge_share_url: 'https://claude.ai/share/0f1e2d3c-4b5a-6978-8a9b-0c1d2e3f4a5b', challenge_rule: 'Block edits under tests/ and have a second agent compare the diff with the report.', challenge_human: 'Deciding whether expired medicine may be dispensed; that is a medical policy call.' };
const forms = {
  student: student(),
  teamlead: { ...student({ task_preferences: undefined }), tech_lead_why: 'הובלתי צוותים טכנולוגיים', experience: 'led a team' },
  ngo: { org_name: 'עמותה', name: 'x', phone: '0501234567', need: 'אתגר' },
  mentor: { name: 'x', phone: '+972501234567', availability: 'semester', links: 'https://www.linkedin.com/in/m', expertise: 'Data pipelines' },
};

test('valid submission for each form is stored', async () => {
  for (const [form, data] of Object.entries(forms)) assert.equal((await call(form, data)).status, 201, form);
  for (const form of Object.keys(T)) assert.equal((await rows(form)).length, 1, form);
  const [st] = await rows('student');
  assert.equal(st.name, 'דנה כהן'); assert.equal(st.industry_roles, 'Backend intern');
  assert.equal(st.year, 2); assert.equal(st.industry_exp, true); assert.equal(st.tech_lead, null);
  assert.equal(st.product_lead, null); // the question was removed; the column keeps old answers
  assert.equal(st.side_project, null); assert.equal(st.track, 'CS-Single');
  const [lead] = await rows('teamlead');
  assert.equal(lead.year, 2); assert.equal(lead.industry_exp, true);
  assert.equal(lead.industry_roles, 'Backend intern'); assert.equal(lead.tech_lead, null);
  assert.equal(lead.product_lead, null); assert.equal(lead.tech_lead_why, forms.teamlead.tech_lead_why);
  assert.equal(lead.links, 'https://www.linkedin.com/in/x');
  assert.equal(lead.program, null); assert.equal(lead.experience, 'led a team');
  assert.equal(lead.teamlead_links, null); assert.equal(lead.repos, null);
  const [men] = await rows('mentor');
  assert.equal(men.availability, 'semester'); assert.equal(men.expertise, 'Data pipelines');
  assert.equal(men.projects, null); assert.equal(men.teach_class, null);
  assert.equal(st.challenge_solved, null); assert.equal(st.challenge_share_url, null);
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
  const r = await rows('ngo');
  assert.equal(r.length, PAYLOADS.length, 'table still exists and has every row');
  r.forEach((row, i) => assert.equal(row.org_name, PAYLOADS[i].replace(/\r\n?/g, '\n').trim()));
});
test('null bytes are stripped (Postgres would reject them)', async () => {
  assert.equal((await call('ngo', { ...forms.ngo, need: 'a\u0000b' })).status, 201);
  assert.equal((await rows('ngo'))[0].need, 'ab');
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
  'neither LinkedIn nor CV': student({ links: '' }),
  'bad CV link': student({ cv_link: 'javascript:alert(1)' }),
  'repo link without description': student({ repo_1_url: 'https://github.com/x/y' }),
  'repo description without link': student({ repo_2_desc: 'a bot' }),
  'repo link not http': student({ repo_1_url: 'github.com/x/y', repo_1_desc: 'a bot' }),
  'fourth repo': student({ repo_4_url: 'https://github.com/x/y', repo_4_desc: 'a bot' }),
  'removed AI chat link field': student({ ai_chat_url: 'https://claude.ai/share/abc' }),
  'AI answer missing': student({ ai_chat_text: '' }),
  'AI answer too long': student({ ai_chat_text: 'x'.repeat(5001) }),
  'removed team lead question on team lead form': student({ program: 'שנה ג' }),
  'bad email': student({ email: 'not-an-email' }),
  'missing phone': student({ phone: '' }),
  'bad phone': student({ phone: 'call me' }),
  'phone too short': student({ phone: '050-123' }),
  'phone too long': student({ phone: '+972 50 123 4567 8901' }),
  'phone with letters': student({ phone: '050-12345ab' }),
  'email without domain dot': student({ email: 'dana@runi' }),
  'email with spaces': student({ email: 'dana cohen@runi.ac.il' }),
  'bad track': student({ track: 'Hacker' }),
  'bad year': student({ year: '7' }),
  'bad yes/no': student({ leadership_exp: 'maybe' }),
  'removed technical lead yes/no field': student({ tech_lead: 'no' }),
  'removed technical lead follow-up from student form': student({ tech_lead_why: 'answer' }),
  'missing conditional answer': student({ industry_roles: '' }),
  'answer to hidden question': student({ side_project: 'yes' }),
  'no-industry without side_project': student({ industry_exp: 'no', industry_roles: undefined }),
  'grades missing': student({ industry_exp: 'no', industry_roles: undefined, side_project: 'no' }),
  'grade too high': student({ industry_exp: 'no', industry_roles: undefined, side_project: 'no', grade_intro: '101', grade_ds: '90', grade_c: '90', grade_adv: '90', grade_algo: '90' }),
  'grade not a number': student({ industry_exp: 'no', industry_roles: undefined, side_project: 'no', grade_intro: 'A+', grade_ds: '90', grade_c: '90', grade_adv: '90', grade_algo: '90' }),
  'removed product-lead question': student({ product_lead: 'no' }),
  'too long': student({ motivation: 'x'.repeat(3001) }),
  'whitespace only': student({ motivation: '   ' }),
  'challenge: wrong answer': student({ ...CH, challenge_answer: '7c0b0e' }),
  'challenge: answer without share link': student({ ...CH, challenge_share_url: '' }),
  'challenge: answer without rule': student({ ...CH, challenge_rule: '' }),
  'challenge: answer without the human part': student({ ...CH, challenge_human: '' }),
  'challenge: share link without answer': student({ ...CH, challenge_answer: '' }),
  'challenge: share link not from an AI provider': student({ ...CH, challenge_share_url: 'https://pastebin.com/abc' }),
  'challenge: look-alike share link': student({ ...CH, challenge_share_url: 'https://claude.ai.evil.com/share/abc' }),
  'challenge: provider link that is not a share link': student({ ...CH, challenge_share_url: 'https://claude.ai/chat/abc' }),
  'challenge: http share link': student({ ...CH, challenge_share_url: 'http://chatgpt.com/share/abc' }),
  'challenge: solved flag sent directly': student({ challenge_solved: 'true' }),
};
test('team lead technical-lead question is required independently of yes/no', async () => {
  const { tech_lead_why, ...withoutWhy } = forms.teamlead;
  assert.equal((await call('teamlead', withoutWhy)).status, 400);
  assert.equal((await call('teamlead', forms.teamlead)).status, 201);
  assert.equal((await rows('teamlead'))[0].tech_lead_why, tech_lead_why);
});
for (const [label, data] of Object.entries(invalid)) {
  test(`rejected: ${label}`, async () => {
    for (const k of Object.keys(data)) if (data[k] === undefined) delete data[k];
    assert.equal((await call('student', data)).status, 400);
    assert.equal(await total(), 0);
  });
}
for (const good of ['0501234567', '050-123-4567', '+972 50 123 4567', '(03) 123-4567', '03-1234567']) {
  test(`phone accepted: ${good}`, async () => assert.equal((await call('student', student({ phone: good }))).status, 201));
}
test('CV link instead of LinkedIn, projects and the AI answer are stored', async () => {
  const data = student({
    links: '', cv_link: 'https://drive.google.com/file/d/cv/view',
    repo_1_url: 'https://github.com/x/one', repo_1_desc: 'בוט לטלגרם',
    repo_3_url: 'https://gitlab.com/x/three', repo_3_desc: 'Data pipeline',
    ai_chat_text: 'x'.repeat(5000),
  });
  assert.equal((await call('student', data)).status, 201);
  const [row] = await rows();
  assert.equal(row.links, null); assert.equal(row.cv_link, 'https://drive.google.com/file/d/cv/view');
  assert.deepEqual(row.repos, [
    { url: 'https://github.com/x/one', description: 'בוט לטלגרם' },
    { url: 'https://gitlab.com/x/three', description: 'Data pipeline' },
  ]);
  assert.equal(row.ai_chat_url, null); assert.equal(row.ai_chat_text.length, 5000);
  const lead = { ...forms.teamlead, cv_link: 'https://example.com/cv.pdf', repo_1_url: 'https://github.com/x/one', repo_1_desc: 'bot' };
  assert.equal((await call('teamlead', lead)).status, 201);
  assert.deepEqual((await rows('teamlead'))[0].repos, [{ url: 'https://github.com/x/one', description: 'bot' }]);
});
test('team lead form no longer accepts year & program or LinkedIn/GitHub questions', async () => {
  assert.equal((await call('teamlead', { ...forms.teamlead, program: 'שנה ג' })).status, 400);
  assert.equal((await call('teamlead', { ...forms.teamlead, teamlead_links: 'github.com/x' })).status, 400);
});
test('accepted: grades path and side-project path', async () => {
  const g = student({ industry_exp: 'no', side_project: 'no', grade_intro: '95', grade_ds: '88', grade_c: '0', grade_adv: '100', grade_algo: '77' });
  delete g.industry_roles;
  assert.equal((await call('student', g)).status, 201);
  const pr = student({ industry_exp: 'no', side_project: 'yes', project_details: 'bot' }); delete pr.industry_roles;
  assert.equal((await call('student', pr)).status, 201);
  assert.equal((await rows())[0].grade_c, 0);
  assert.equal((await rows())[0].grade_adv, 100);
});

// ---------- request-level protections ----------
test('the coordinator session id is stored with the application', async () => {
  assert.equal((await call('student', student({ coordinator_session: '0f1e2d3c-4b5a-4978-8a9b-0c1d2e3f4a5b' }))).status, 201);
  assert.equal((await rows())[0].coordinator_session, '0f1e2d3c-4b5a-4978-8a9b-0c1d2e3f4a5b');
  assert.equal((await call('student', student({ coordinator_session: 'not-a-uuid' }))).status, 400);
});
test('challenge: a correct answer is stored as solved, with the share link and the rule', async () => {
  assert.equal((await call('student', student(CH))).status, 201);
  assert.equal((await call('teamlead', { ...forms.teamlead, ...CH, challenge_share_url: 'https://chatgpt.com/share/6790a1b2-c3d4' })).status, 201);
  const [st] = await rows('student'); const [lead] = await rows('teamlead');
  assert.equal(st.challenge_solved, true); assert.equal(st.challenge_share_url, CH.challenge_share_url);
  assert.equal(st.challenge_rule, CH.challenge_rule); assert.equal(st.challenge_human, CH.challenge_human); assert(!('challenge_answer' in st), 'the answer itself is not stored');
  assert.equal(lead.challenge_solved, true);
});
for (const url of ['https://gemini.google.com/share/abc123', 'https://g.co/gemini/share/abc', 'https://grok.com/share/bGVnYWN5_abc',
  'https://copilot.microsoft.com/shares/abc', 'https://www.perplexity.ai/search/why-x-abc', 'https://chat.deepseek.com/share/abc']) {
  test(`challenge share link accepted: ${url}`, async () => assert.equal((await call('student', student({ ...CH, challenge_share_url: url }))).status, 201));
}
test('mentor: picked projects and the February class are stored', async () => {
  assert.equal((await call('mentor', { ...forms.mentor, projects: 'hagal,iolr,hagal', teach_class: 'yes' })).status, 201);
  const [m] = await rows('mentor');
  assert.deepEqual(m.projects, ['hagal', 'iolr']); assert.equal(m.teach_class, true);
});
for (const [what, data] of Object.entries({
  'unknown project': { projects: 'hagal,admin' },
  'empty project list': { projects: ',,' },
  'no LinkedIn': { links: '' },
  'LinkedIn not a link': { links: 'linkedin dana' },
  'nothing about what they are best at': { expertise: '' },
  'bad class answer': { teach_class: 'maybe' },
})) {
  test(`mentor rejected: ${what}`, async () => assert.equal((await call('mentor', { ...forms.mentor, ...data })).status, 400));
}
test('"least interested" is required and stored', async () => {
  assert.equal((await call('student', student({ least_interested: '' }))).status, 400);
  assert.equal((await call('teamlead', { ...forms.teamlead, least_interested: undefined })).status, 400);
  assert.equal((await call('student', student())).status, 201);
  assert.equal((await rows())[0].least_interested, 'Only writing docs');
});
test('the master\'s track is accepted', async () => {
  assert.equal((await call('student', student({ track: 'CS-Masters' }))).status, 201);
  assert.equal((await rows())[0].track, 'CS-Masters');
});
test('team lead form does not take task preferences', async () => assert.equal((await call('teamlead', { ...forms.teamlead, task_preferences: 'x' })).status, 400));
test('unknown form rejected', async () => assert.equal((await call('admin', forms.ngo)).status, 400));
test('non-string values rejected', async () => assert.equal((await call('ngo', { ...forms.ngo, need: { $gt: '' } })).status, 400));
test('bad JSON rejected', async () => assert.equal((await call(null, null, { raw: '{oops' })).status, 400));
test('oversized body rejected', async () => assert.equal((await call('ngo', { ...forms.ngo, need: 'x'.repeat(200000) })).status, 413));
test('GET rejected', async () => assert.equal((await call('ngo', forms.ngo, { method: 'GET' })).status, 405));
test('non-JSON content type rejected', async () => assert.equal((await call('ngo', forms.ngo, { headers: { ...H, 'content-type': 'text/plain' } })).status, 415));
for (const [label, origin] of [['other site', 'https://evil.com'], ['lookalike', `https://${HOST}.evil.com`], ['missing', undefined], ['garbage', 'null']]) {
  test(`cross-site request blocked: ${label}`, async () => {
    const headers = { ...H }; if (origin === undefined) delete headers.origin; else headers.origin = origin;
    assert.equal((await call('ngo', forms.ngo, { headers })).status, 403);
    assert.equal(await total(), 0);
  });
}
test('honeypot: reports success, stores nothing', async () => {
  assert.equal((await call('ngo', { ...forms.ngo, botcheck: 'on' })).status, 200);
  assert.equal(await total(), 0);
});
test('rate limit per IP across all forms, IP stored only as a hash', async () => {
  const order = Object.keys(forms);
  for (let i = 0; i < RATE_LIMIT.max; i++) { const f = order[i % 4]; assert.equal((await call(f, forms[f], { ip: '1.2.3.4' })).status, 201); }
  assert.equal((await call('ngo', forms.ngo, { ip: '1.2.3.4' })).status, 429);
  assert.equal((await call('ngo', forms.ngo, { ip: '5.6.7.8' })).status, 201, 'other IPs unaffected');
  const r = (await Promise.all(Object.keys(T).map(rows))).flat();
  assert(r.every((x) => /^[0-9a-f]{64}$/.test(x.ip_hash) && !JSON.stringify(x).includes('1.2.3.4')));
});

// ---------- replay what the real browser sent ----------
const cap = new URL('./out/db_payloads.json', import.meta.url);
test('replays every payload captured from the browser test', { skip: !existsSync(cap) && 'run the e2e test first' }, async () => {
  const payloads = JSON.parse(readFileSync(cap, 'utf8'));
  for (const p of payloads) assert.equal((await call(p.form, p.data)).status, 201, JSON.stringify(p).slice(0, 200));
  assert.equal((await rows()).length, payloads.length);
});

// ---------- the database itself also rejects bad data (defence in depth) ----------
const direct = (cols, vals) => client.query(
  `insert into student_registrations (name, phone, email, track, year, industry_exp, leadership_exp, tech_lead, product_lead, task_preferences, motivation, one_liner, links${cols})
   values ('n','0501234567','a@b.co','CS-Single',2,true,false,false,false,'t','m','o','https://x.co'${vals})`);
test('DB accepts a valid direct insert', async () => { await direct('', ''); assert.equal((await rows()).length, 1); });
for (const [label, cols, vals] of [
  ['year out of range', '', '', ],
  ['grade 101', ', grade_intro', ', 101'],
  ['grade -1', ', grade_ds', ', -1'],
  ['javascript: link', '', ''],
  ['unknown track', '', ''],
  ['over-long one_liner', '', ''],
]) {
  test(`DB rejects: ${label}`, async () => {
    let q = { cols, vals };
    const sqlFor = {
      'year out of range': () => client.query(`update student_registrations set year = 9`),
      'javascript: link': () => client.query(`update student_registrations set links = 'javascript:alert(1)'`),
      'unknown track': () => client.query(`update student_registrations set track = 'Hacker'`),
      'over-long one_liner': () => client.query(`update student_registrations set one_liner = repeat('x', 301)`),
    }[label];
    await direct('', '');
    await assert.rejects(sqlFor ? sqlFor() : direct(q.cols, q.vals));
  });
}
