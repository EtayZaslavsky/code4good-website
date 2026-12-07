// Validation + storage for website registrations. Framework-free so it can be
// tested directly: handleRegistration(request, db) -> { status, body }, where `db`
// is a Drizzle database (Neon in production, PGlite in tests).
//
// Security notes
// - SQL: all queries go through Drizzle ORM, which sends values as bind parameters;
//   no SQL is ever built from user input. The DB also enforces types/lengths/checks.
// - Input: strict per-form zod schemas; unknown fields are rejected, lengths capped,
//   enums enforced, links must be http(s) (blocks javascript:/data: URLs).
// - Output: the API never echoes user input back. Data is stored as typed (escaping
//   belongs at render time); anything that displays it later must use textContent /
//   a templating engine that escapes, never innerHTML.
import { z } from 'zod';
import { createHash } from 'node:crypto';
import { and, eq, gt, sql } from 'drizzle-orm';
import { TABLES } from '../db/schema.js';

export const MAX_BODY_BYTES = 192 * 1024; // room for a pasted AI chat (20,000 characters)
export const RATE_LIMIT = { max: 10, windowMinutes: 60 };

// ---- field helpers ----
const clean = (s) => s.replace(/\u0000/g, '').replace(/\r\n?/g, '\n').trim();
const emptyToUndef = (v) => (typeof v === 'string' && clean(v) === '' ? undefined : v);
const text = (max) => z.string().transform(clean).pipe(z.string().min(1).max(max));
const optText = (max) => z.preprocess(emptyToUndef, text(max).optional());
const yesNo = z.enum(['yes', 'no']);
const optYesNo = z.preprocess(emptyToUndef, yesNo.optional());
const name = text(120);
// Digits, spaces, dashes, parentheses and an optional leading +, with 9-15 digits in total
// (050-1234567, 03-1234567, +972 50-123-4567). index.html applies the same rule.
const phone = z.string().transform(clean).pipe(z.string()
  .regex(/^\+?[0-9(][0-9\s\-()]{6,19}$/, 'invalid phone')
  .refine((v) => { const n = v.replace(/\D/g, '').length; return n >= 9 && n <= 15; }, 'invalid phone'));
const email = z.string().transform(clean).pipe(z.string().email().max(254));
const optEmail = z.preprocess(emptyToUndef, email.optional());
const httpUrl = z.string().transform(clean).pipe(
  z.string().max(500).url().refine((u) => /^https?:\/\//i.test(u), 'link must start with http:// or https://')
);
const optHttpUrl = z.preprocess(emptyToUndef, httpUrl.optional());
const grade = z.preprocess(emptyToUndef, z.coerce.number().int().min(0).max(100).optional());

const GRADE_KEYS = ['grade_intro', 'grade_ds', 'grade_c', 'grade_adv', 'grade_algo'];

// ---- the AI-agent challenge (played in the site's terminal) ----
// The answer is checked by hash so it isn't readable in the page source. index.html uses the same salt.
export const CHALLENGE = {
  salt: 'c4g-2027-agent-challenge',
  answerHash: 'a7c7b0c8a7d09a80e2506112be9477319e818788341c65373d8c387db7153c0c',
};
export const challengeHash = (answer) =>
  createHash('sha256').update(`${CHALLENGE.salt}:${String(answer).trim().toLowerCase()}`).digest('hex');
// Share links hosted by the AI provider: a snapshot the applicant can't edit after sharing.
// index.html applies the same pattern.
export const AI_SHARE_RE = /^https:\/\/(chatgpt\.com\/share\/|chat\.openai\.com\/share\/|claude\.ai\/share\/|gemini\.google\.com\/share\/|g\.co\/gemini\/share\/|grok\.com\/share\/|copilot\.microsoft\.com\/shares\/|chat\.deepseek\.com\/share\/|(www\.)?perplexity\.ai\/search\/)[A-Za-z0-9._~%-]+(\/[A-Za-z0-9._~%-]+)*\/?$/i;
const aiShareUrl = z.preprocess(emptyToUndef, httpUrl.refine((u) => AI_SHARE_RE.test(u), 'not an AI provider share link').optional());

// The 2027 projects a mentor can pick on the site's mentor board (index.html, data-project on the 2027 cards).
export const MENTOR_PROJECTS = ['mandalat', 'hagal', 'benyehuda', 'newpath', 'seahome', 'iolr', 'ruach', 'haverim'];
// Sent as a comma-separated list; stored as a JSON array.
const projectList = z.preprocess(emptyToUndef, z.string().max(200).transform((v) => [...new Set(v.split(',').map((x) => x.trim()).filter(Boolean))])
  .pipe(z.array(z.enum(MENTOR_PROJECTS)).min(1)).optional());

const application = z.object({
  name, phone, email,
  track: z.enum(['CS-Entrepreneurship', 'CS-Cognition', 'CS-Single', 'CS-Masters']),
  year: z.enum(['1', '2', '3', '4']).transform(Number),
  industry_exp: yesNo,
  industry_roles: optText(3000),
  side_project: optYesNo,
  project_details: optText(3000),
  grade_intro: grade, grade_ds: grade, grade_c: grade, grade_adv: grade, grade_algo: grade,
  extra_skills: optText(3000),
  leadership_exp: yesNo,
  leadership_details: optText(3000),
  task_preferences: text(3000),
  least_interested: text(3000), // "what would you least like to do in the program?"
  motivation: text(3000),
  one_liner: text(300),
  links: optHttpUrl, // LinkedIn
  cv_link: optHttpUrl,
  ...Object.fromEntries([1, 2, 3].flatMap((n) => [[`repo_${n}_url`, optHttpUrl], [`repo_${n}_desc`, optText(1000)]])),
  // "How do you use AI in development? Tell us about something you built with it." Stored in the
  // ai_chat_text column, which used to hold a pasted AI chat (ai_chat_url is no longer asked).
  ai_chat_text: text(5000),
  anything_else: optText(3000),
  challenge_answer: optText(40),
  challenge_share_url: aiShareUrl,
  challenge_rule: optText(1000),  // "what would you change in the agent's setup (harness)?"
  challenge_human: optText(1000), // "which part would you not leave to an AI?"
  // The terminal's "ask the coordinator" session (lib/coordinator.js), so reviewers can read their questions.
  coordinator_session: z.preprocess(emptyToUndef, z.string().uuid().optional()),
});

const validateApplication = (d, ctx) => {
  const need = (field, when) => { if (when && d[field] === undefined) ctx.addIssue({ code: 'custom', path: [field], message: 'required' }); };
  const forbid = (field, when) => { if (when && d[field] !== undefined) ctx.addIssue({ code: 'custom', path: [field], message: 'not expected' }); };
  const ind = d.industry_exp === 'yes';
  need('industry_roles', ind);            forbid('industry_roles', !ind);
  need('side_project', !ind);             forbid('side_project', ind);
  const proj = !ind && d.side_project === 'yes';
  const grades = !ind && d.side_project === 'no';
  need('project_details', proj);          forbid('project_details', !proj);
  GRADE_KEYS.forEach((k) => { need(k, grades); forbid(k, !grades); });
  need('leadership_details', d.leadership_exp === 'yes'); forbid('leadership_details', d.leadership_exp !== 'yes');
  // At least one of LinkedIn / CV.
  if (d.links === undefined && d.cv_link === undefined) ctx.addIssue({ code: 'custom', path: ['links'], message: 'linkedin or cv required' });
  // The challenge comes as a set: a correct answer, the harness change, what they'd keep from AI,
  // and the AI session's share link.
  const ch = ['challenge_answer', 'challenge_share_url', 'challenge_rule', 'challenge_human'];
  if (ch.some((k) => d[k] !== undefined)) {
    ch.forEach((k) => need(k, true));
    if (d.challenge_answer !== undefined && challengeHash(d.challenge_answer) !== CHALLENGE.answerHash) {
      ctx.addIssue({ code: 'custom', path: ['challenge_answer'], message: 'wrong answer' });
    }
  }
  // Each project needs both a link and a description.
  for (const n of [1, 2, 3]) {
    need(`repo_${n}_url`, d[`repo_${n}_desc`] !== undefined);
    need(`repo_${n}_desc`, d[`repo_${n}_url`] !== undefined);
  }
};

const transformApplication = (d) => {
  // yes/no answers are stored as booleans
  const out = { ...d };
  // repo_N_url / repo_N_desc pairs are stored together as a list
  const repos = [1, 2, 3].map((n) => ({ url: d[`repo_${n}_url`], description: d[`repo_${n}_desc`] })).filter((r) => r.url);
  for (const n of [1, 2, 3]) { delete out[`repo_${n}_url`]; delete out[`repo_${n}_desc`]; }
  out.repos = repos.length ? repos : undefined;
  // A verified answer is stored as a flag; the answer itself isn't kept.
  out.challenge_solved = d.challenge_answer !== undefined ? true : undefined;
  delete out.challenge_answer;
  for (const k of ['industry_exp', 'side_project', 'leadership_exp']) {
    if (out[k] !== undefined) out[k] = out[k] === 'yes';
  }
  return out;
};

const student = application.strict().superRefine(validateApplication).transform(transformApplication);
// Team leads aren't asked which tasks they'd like (they lead the team).
const teamlead = application.omit({ task_preferences: true }).extend({
  tech_lead_why: text(3000),
  experience: optText(3000),
}).strict().superRefine(validateApplication).transform(transformApplication);

const ngo = z.object({
  org_name: text(200), name, phone, email: optEmail, need: text(5000),
}).strict();

const mentor = z.object({
  name, phone, email: optEmail,
  links: httpUrl, // LinkedIn
  expertise: text(300), // "what I'm best at"
  projects: projectList,
  // The form no longer asks (mentoring is the semester role); the field stays for old pages/rows.
  availability: z.preprocess(emptyToUndef, z.enum(['semester']).optional()),
  teach_class: z.preprocess(emptyToUndef, yesNo.optional()).transform((v) => (v === undefined ? undefined : v === 'yes')),
}).strict();

export const SCHEMAS = { student, teamlead, ngo, mentor };

const envelope = z.object({
  form: z.enum(['student', 'teamlead', 'ngo', 'mentor']),
  data: z.record(z.string().max(64), z.string().max(20000)),
}).strict();

// ---- helpers ----
const header = (headers, k) => {
  const v = headers?.[k] ?? headers?.[k.toLowerCase()];
  return Array.isArray(v) ? v[0] : v;
};
export function sameOrigin(headers) {
  const origin = header(headers, 'origin');
  const host = header(headers, 'x-forwarded-host') || header(headers, 'host');
  if (!origin || !host) return false;
  try { return new URL(origin).host === host.split(',')[0].trim(); } catch { return false; }
}
export const hashIp = (ip, salt) => (ip ? createHash('sha256').update(`${salt}:${ip}`).digest('hex') : null);
const json = (status, body) => ({ status, body });

/**
 * @param {{method:string, headers:object, body:any, ip?:string}} req
 * @param {{query:(text:string, params:any[]) => Promise<any>}} db
 */
export async function handleRegistration(req, db, { salt = '' } = {}) {
  if (req.method !== 'POST') return json(405, { ok: false, error: 'method_not_allowed' });
  if (!sameOrigin(req.headers)) return json(403, { ok: false, error: 'forbidden' });
  const ctype = header(req.headers, 'content-type') || '';
  if (!ctype.toLowerCase().startsWith('application/json')) return json(415, { ok: false, error: 'json_required' });

  let body = req.body;
  if (typeof body === 'string') {
    if (Buffer.byteLength(body) > MAX_BODY_BYTES) return json(413, { ok: false, error: 'too_large' });
    try { body = JSON.parse(body); } catch { return json(400, { ok: false, error: 'bad_json' }); }
  } else if (Buffer.byteLength(JSON.stringify(body ?? null)) > MAX_BODY_BYTES) {
    return json(413, { ok: false, error: 'too_large' });
  }

  // Honeypot: pretend success, store nothing.
  if (body && body.data && typeof body.data === 'object' && body.data.botcheck) return json(200, { ok: true });

  const env = envelope.safeParse(body);
  if (!env.success) return json(400, { ok: false, error: 'invalid' });
  const parsed = SCHEMAS[env.data.form].safeParse(env.data.data);
  if (!parsed.success) {
    // Return field names only (never values) so the client can't be used as an echo.
    const fields = [...new Set(parsed.error.issues.map((i) => String(i.path[0] ?? '')))].filter(Boolean);
    return json(400, { ok: false, error: 'invalid', fields });
  }

  const ipHash = hashIp(req.ip, salt);
  if (ipHash) {
    // Count this IP's submissions across all forms in the window.
    const since = sql`now() - make_interval(mins => ${RATE_LIMIT.windowMinutes})`;
    const counts = await Promise.all(Object.values(TABLES).map((t) =>
      db.$count(t, and(eq(t.ip_hash, ipHash), gt(t.created_at, since)))));
    if (counts.reduce((a, b) => a + Number(b), 0) >= RATE_LIMIT.max) return json(429, { ok: false, error: 'rate_limited' });
  }

  const ua = (header(req.headers, 'user-agent') || '').slice(0, 300) || null;
  await db.insert(TABLES[env.data.form]).values({ ...parsed.data, ip_hash: ipHash, user_agent: ua });
  return json(201, { ok: true });
}
