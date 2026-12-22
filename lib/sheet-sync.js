// Copies the student and team lead applications into a Google Sheet that the program staff can read.
// The site pushes to the sheet with a Google service account; there is no public endpoint that serves
// the data. syncSheet(db, env) rewrites our columns on each tab, oldest application first, so new rows
// are only ever added at the bottom: notes the staff type in columns to the right of ours stay on the
// right row. Cells are written RAW, so an answer that starts with "=" is shown as text, never run.
//
// Env: GOOGLE_SERVICE_ACCOUNT (the service account's JSON key), STUDENTS_SHEET_ID (the spreadsheet id).
import { createSign } from 'node:crypto';
import { asc } from 'drizzle-orm';
import { students, teamLeads } from '../db/schema.js';

const yesNo = (v) => (v == null ? '' : v ? 'כן' : 'לא');
const repos = (v) => (Array.isArray(v) ? v.map((r) => [r?.url, r?.description].filter(Boolean).join(' — ')).join('\n') : '');
const when = (v) => {
  if (!v) return '';
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(v)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
};

// [header, column, format]. ip_hash, user_agent and coordinator_session are left out on purpose.
const APPLICATION = [
  ['מס׳', 'id'], ['נשלח', 'created_at', when], ['שם', 'name'], ['טלפון', 'phone'], ['אימייל', 'email'],
  ['מסלול', 'track'], ['שנה', 'year'],
  ['ניסיון בתעשייה', 'industry_exp', yesNo], ['תפקידים בתעשייה', 'industry_roles'],
  ['פרויקט צד', 'side_project', yesNo], ['פרטי הפרויקט', 'project_details'],
  ['מבוא', 'grade_intro'], ['מבני נתונים', 'grade_ds'], ['C', 'grade_c'], ['תכנות מתקדם', 'grade_adv'], ['אלגוריתמים', 'grade_algo'],
  ['כישורים נוספים', 'extra_skills'],
  ['ניסיון בהובלה', 'leadership_exp', yesNo], ['פרטי ההובלה', 'leadership_details'],
  ['רוצה להיות Product Lead', 'product_lead', yesNo], ['למה Product Lead', 'product_lead_why'],
  ['רוצה להיות Tech Lead', 'tech_lead', yesNo], ['למה Tech Lead', 'tech_lead_why'],
  ['משימות מועדפות', 'task_preferences'], ['הכי פחות מעניין', 'least_interested'],
  ['מוטיבציה', 'motivation'], ['במשפט אחד', 'one_liner'],
  ['LinkedIn', 'links'], ['קורות חיים', 'cv_link'], ['ריפוזיטוריז', 'repos', repos],
  ['שימוש ב-AI בפיתוח', 'ai_chat_text'], ['קישור לשיחת AI (ישן)', 'ai_chat_url'],
  ['האתגר נפתר', 'challenge_solved', yesNo], ['קישור לסשן האתגר', 'challenge_share_url'],
  ['מה היו משנים ב-harness', 'challenge_rule'], ['מה היו שומרים לעצמם', 'challenge_human'],
  ['עוד משהו', 'anything_else'],
];
const TEAM_LEAD_EXTRA = [['ניסיון (ישן)', 'experience'], ['תוכנית (ישן)', 'program'], ['קישורים (ישן)', 'teamlead_links']];

export const TABS = [
  { title: 'סטודנטים', table: students, columns: APPLICATION },
  { title: 'ראשי צוותים', table: teamLeads, columns: [...APPLICATION, ...TEAM_LEAD_EXTRA] },
];

const cell = (v) => (v == null ? '' : typeof v === 'number' || typeof v === 'string' ? v : String(v));
export const toRows = (columns, records) => [
  columns.map(([header]) => header),
  ...records.map((r) => columns.map(([, key, format]) => cell(format ? format(r[key]) : r[key]))),
];

export const columnLetter = (n) => { let s = ''; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
const quote = (title) => `'${title.replace(/'/g, "''")}'`;
const b64url = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');

async function accessToken(key, fetch) {
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: key.client_email, scope: 'https://www.googleapis.com/auth/spreadsheets', aud: key.token_uri, iat: now, exp: now + 3600 };
  const unsigned = `${b64url({ alg: 'RS256', typ: 'JWT' })}.${b64url(claims)}`;
  const jwt = `${unsigned}.${createSign('RSA-SHA256').update(unsigned).sign(key.private_key, 'base64url')}`;
  const res = await fetch(key.token_uri, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }),
  });
  if (!res.ok) throw new Error(`google token: ${res.status}`);
  return (await res.json()).access_token;
}

export async function syncSheet(db, env = process.env, { fetch = globalThis.fetch } = {}) {
  if (!env.GOOGLE_SERVICE_ACCOUNT || !env.STUDENTS_SHEET_ID) return { skipped: 'not configured' };
  const token = await accessToken(JSON.parse(env.GOOGLE_SERVICE_ACCOUNT), fetch);
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(env.STUDENTS_SHEET_ID)}`;
  const google = async (path, body) => {
    const res = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: { authorization: `Bearer ${token}`, ...(body && { 'content-type': 'application/json' }) },
      body: body && JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`google sheets ${path.split('?')[0] || '/'}: ${res.status}`);
    return res.json();
  };

  const existing = new Set((await google('?fields=sheets.properties.title')).sheets.map((s) => s.properties.title));
  const missing = TABS.filter((t) => !existing.has(t.title));
  if (missing.length) {
    await google(':batchUpdate', { requests: missing.map((t) => ({ addSheet: { properties: { title: t.title, rightToLeft: true, gridProperties: { frozenRowCount: 1 } } } })) });
  }

  const data = []; const clear = []; const counts = {};
  for (const tab of TABS) {
    const rows = toRows(tab.columns, await db.select().from(tab.table).orderBy(asc(tab.table.id)));
    const last = columnLetter(tab.columns.length);
    data.push({ range: `${quote(tab.title)}!A1:${last}${rows.length}`, values: rows });
    clear.push(`${quote(tab.title)}!A${rows.length + 1}:${last}`); // rows deleted from the database
    counts[tab.title] = rows.length - 1;
  }
  await google('/values:batchClear', { ranges: clear });
  await google('/values:batchUpdate', { valueInputOption: 'RAW', data });
  return { ok: true, counts };
}
