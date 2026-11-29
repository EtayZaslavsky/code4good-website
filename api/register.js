// Vercel serverless function: POST /api/register
// Env: DATABASE_URL (Neon connection string), IP_HASH_SALT (any random string).
import { neon } from '@neondatabase/serverless';
import { handleRegistration } from '../lib/registration.js';

let sql;
const db = {
  query: (text, params) => {
    sql ??= neon(process.env.DATABASE_URL);
    return sql.query(text, params);
  },
};

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress;
  try {
    const { status, body } = await handleRegistration(
      { method: req.method, headers: req.headers, body: req.body, ip },
      db,
      { salt: process.env.IP_HASH_SALT || '' }
    );
    res.status(status).json(body);
  } catch (err) {
    console.error('register failed', err);
    res.status(500).json({ ok: false, error: 'server_error' });
  }
}
