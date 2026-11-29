// Vercel serverless function: POST /api/register
// Env: DATABASE_URL (Neon connection string), IP_HASH_SALT (random secret).
import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import { handleRegistration } from '../lib/registration.js';

let db;
const getDb = () => (db ??= drizzle({ client: neon(process.env.DATABASE_URL) }));

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress;
  try {
    const { status, body } = await handleRegistration(
      { method: req.method, headers: req.headers, body: req.body, ip },
      getDb(),
      { salt: process.env.IP_HASH_SALT || '' }
    );
    res.status(status).json(body);
  } catch (err) {
    console.error('register failed', err);
    res.status(500).json({ ok: false, error: 'server_error' });
  }
}
