// Vercel serverless function: GET /api/sync-sheet. Copies the applications into the staff's Google Sheet
// (lib/sheet-sync.js). Run nightly by the cron in vercel.json, which sends "Authorization: Bearer $CRON_SECRET";
// new registrations also sync right away (api/register.js).
// Env: DATABASE_URL, CRON_SECRET, GOOGLE_SERVICE_ACCOUNT, STUDENTS_SHEET_ID.
import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import { timingSafeEqual } from 'node:crypto';
import { syncSheet } from '../lib/sheet-sync.js';

const authorized = (header) => {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const a = Buffer.from(String(header || '')); const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b);
};

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!authorized(req.headers.authorization)) return res.status(401).json({ ok: false });
  try {
    res.status(200).json(await syncSheet(drizzle({ client: neon(process.env.DATABASE_URL) })));
  } catch (err) {
    console.error('sheet sync failed', err);
    res.status(500).json({ ok: false, error: 'sync_failed' });
  }
}
