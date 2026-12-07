// Vercel serverless function: POST /api/feedback ("Found a problem? Tell us" button).
// Env: DATABASE_URL, IP_HASH_SALT.
import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import { handleFeedback } from '../lib/feedback.js';

let db;
const getDb = () => (db ??= drizzle({ client: neon(process.env.DATABASE_URL) }));

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress;
  try {
    const { status, body } = await handleFeedback(
      { method: req.method, headers: req.headers, body: req.body, ip },
      getDb(),
      { salt: process.env.IP_HASH_SALT || '' },
    );
    res.status(status).json(body);
  } catch (err) {
    console.error('feedback failed', err);
    res.status(500).json({ ok: false, error: 'server_error' });
  }
}
