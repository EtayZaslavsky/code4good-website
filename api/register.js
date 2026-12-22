// Vercel serverless function: POST /api/register
// Env: DATABASE_URL (Neon connection string), IP_HASH_SALT (random secret),
// and optionally GOOGLE_SERVICE_ACCOUNT + STUDENTS_SHEET_ID for the staff sheet.
import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import { waitUntil } from '@vercel/functions';
import { handleRegistration } from '../lib/registration.js';
import { syncSheet } from '../lib/sheet-sync.js';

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
    // Copy the new application into the staff's Google Sheet after answering (lib/sheet-sync.js).
    if (status >= 200 && status < 300) waitUntil(syncSheet(getDb()).catch((err) => console.error('sheet sync failed', err)));
  } catch (err) {
    console.error('register failed', err);
    res.status(500).json({ ok: false, error: 'server_error' });
  }
}
