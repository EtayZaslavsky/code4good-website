// "Ask the coordinator": candidates question a simulated NGO coordinator (Claude) about the issues
// in lib/coordinator-scenario.js before they code. Framework-free like lib/registration.js:
// handleAsk(request, db, { client }) -> { status, body }; `client` is an Anthropic client, or null
// when no API key is configured (the endpoint then reports that the coordinator is offline).
//
// Every question and answer is stored with the browser's session id. The application forms send
// the same id (coordinator_session), so reviewers can read what a candidate asked.
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { and, asc, eq, gt, sql } from 'drizzle-orm';
import { coordinatorQuestions } from '../db/schema.js';
import { sameOrigin, hashIp } from './registration.js';
import { COORDINATOR_SYSTEM } from './coordinator-scenario.js';

export const COORDINATOR_MODEL = 'claude-opus-5-5';
export const ASK_LIMITS = { perSession: 20, perIpPerDay: 60, questionChars: 500, historyTurns: 20 };
const MAX_BODY_BYTES = 4 * 1024;

const OFFLINE_ANSWER = "Sorry, I can't answer that one. Ask me about the issues!";

const askBody = z.object({
  session: z.string().uuid(),
  question: z.string().transform((s) => s.replace(/\u0000/g, '').trim())
    .pipe(z.string().min(1).max(ASK_LIMITS.questionChars)),
}).strict();

const json = (status, body) => ({ status, body });
const header = (headers, k) => {
  const v = headers?.[k] ?? headers?.[k.toLowerCase()];
  return Array.isArray(v) ? v[0] : v;
};

/**
 * @param {{method:string, headers:object, body:any, ip?:string}} req
 * @param {import('drizzle-orm/pg-core').PgDatabase} db
 * @param {{client: Anthropic | null, salt?: string, model?: string}} opts
 */
export async function handleAsk(req, db, { client, salt = '', model = COORDINATOR_MODEL } = {}) {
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
  const parsed = askBody.safeParse(body);
  if (!parsed.success) return json(400, { ok: false, error: 'invalid' });
  if (!client) return json(503, { ok: false, error: 'offline' });
  const { session, question } = parsed.data;

  const asked = Number(await db.$count(coordinatorQuestions, eq(coordinatorQuestions.session_id, session)));
  if (asked >= ASK_LIMITS.perSession) return json(429, { ok: false, error: 'session_limit', remaining: 0 });
  const ipHash = hashIp(req.ip, salt);
  if (ipHash) {
    const today = await db.$count(coordinatorQuestions, and(eq(coordinatorQuestions.ip_hash, ipHash),
      gt(coordinatorQuestions.created_at, sql`now() - interval '1 day'`)));
    if (Number(today) >= ASK_LIMITS.perIpPerDay) return json(429, { ok: false, error: 'rate_limited' });
  }

  // Earlier questions in this session, so the coordinator stays consistent.
  const history = await db.select({ q: coordinatorQuestions.question, a: coordinatorQuestions.answer })
    .from(coordinatorQuestions).where(eq(coordinatorQuestions.session_id, session))
    .orderBy(asc(coordinatorQuestions.id)).limit(ASK_LIMITS.historyTurns);
  const messages = [
    ...history.flatMap((h) => [{ role: 'user', content: h.q }, { role: 'assistant', content: h.a }]),
    { role: 'user', content: question },
  ];

  let answer;
  let usedModel = model;
  try {
    const response = await client.beta.messages.create({
      model,
      max_tokens: 1024,
      system: COORDINATOR_SYSTEM,
      messages,
      output_config: { effort: 'low' }, // short chat answers
      cache_control: { type: 'ephemeral' },
      // If a safety classifier declines, the server retries on a suitable model instead of failing.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
    });
    usedModel = response.model || model;
    answer = response.stop_reason === 'refusal'
      ? OFFLINE_ANSWER
      : response.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError || err instanceof Anthropic.OverloadedError) {
      return json(503, { ok: false, error: 'busy' });
    }
    if (err instanceof Anthropic.APIConnectionError || err instanceof Anthropic.APIError) {
      console.error('coordinator call failed', err.status ?? '', err.message);
      return json(502, { ok: false, error: 'upstream' });
    }
    throw err;
  }
  if (!answer) answer = OFFLINE_ANSWER;
  answer = answer.slice(0, 4000);

  await db.insert(coordinatorQuestions).values({ session_id: session, question, answer, model: usedModel, ip_hash: ipHash });
  return json(200, { ok: true, answer, remaining: ASK_LIMITS.perSession - asked - 1 });
}
