// "Found a problem? Tell us": the side button on the site stores what visitors report in
// site_feedback. Framework-free like lib/registration.js: handleFeedback(request, db) -> { status, body }.
import { z } from 'zod';
import { and, eq, gt, sql } from 'drizzle-orm';
import { siteFeedback } from '../db/schema.js';
import { sameOrigin, hashIp } from './registration.js';

export const FEEDBACK_LIMITS = { messageChars: 2000, perIpPerDay: 10 };
const MAX_BODY_BYTES = 8 * 1024;

const clean = (s) => s.replace(/\u0000/g, '').replace(/\r\n?/g, '\n').trim();
const opt = (max) => z.preprocess((v) => (typeof v === 'string' && clean(v) === '' ? undefined : v),
  z.string().transform(clean).pipe(z.string().max(max)).optional());

const feedbackBody = z.object({
  message: z.string().transform(clean).pipe(z.string().min(3).max(FEEDBACK_LIMITS.messageChars)),
  contact: opt(254), // email or phone, if they want an answer
  page: opt(300),
  lang: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['he', 'en']).optional()),
  viewport: z.preprocess((v) => (v === '' ? undefined : v), z.string().regex(/^\d{2,5}x\d{2,5}$/).optional()),
  botcheck: z.string().optional(),
}).strict();

const json = (status, body) => ({ status, body });
const header = (headers, k) => {
  const v = headers?.[k] ?? headers?.[k.toLowerCase()];
  return Array.isArray(v) ? v[0] : v;
};

/**
 * @param {{method:string, headers:object, body:any, ip?:string}} req
 * @param {import('drizzle-orm/pg-core').PgDatabase} db
 */
export async function handleFeedback(req, db, { salt = '' } = {}) {
  if (req.method !== 'POST') return json(405, { ok: false, error: 'method_not_allowed' });
  if (!sameOrigin(req.headers)) return json(403, { ok: false, error: 'forbidden' });
  if (!(header(req.headers, 'content-type') || '').toLowerCase().startsWith('application/json')) {
    return json(415, { ok: false, error: 'json_required' });
  }
  let body = req.body;
  const raw = typeof body === 'string' ? body : JSON.stringify(body ?? null);
  if (Buffer.byteLength(raw) > MAX_BODY_BYTES) return json(413, { ok: false, error: 'too_large' });
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { return json(400, { ok: false, error: 'bad_json' }); }
  }
  const parsed = feedbackBody.safeParse(body);
  if (!parsed.success) return json(400, { ok: false, error: 'invalid' });
  const { botcheck, ...data } = parsed.data;
  if (botcheck) return json(200, { ok: true }); // honeypot: pretend success, store nothing

  const ipHash = hashIp(req.ip, salt);
  if (ipHash) {
    const today = await db.$count(siteFeedback, and(eq(siteFeedback.ip_hash, ipHash),
      gt(siteFeedback.created_at, sql`now() - interval '1 day'`)));
    if (Number(today) >= FEEDBACK_LIMITS.perIpPerDay) return json(429, { ok: false, error: 'rate_limited' });
  }
  const ua = header(req.headers, 'user-agent');
  await db.insert(siteFeedback).values({ ...data, ip_hash: ipHash, user_agent: ua ? String(ua).slice(0, 300) : null });
  return json(201, { ok: true });
}
