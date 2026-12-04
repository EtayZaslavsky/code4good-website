// Vercel serverless function: POST /api/ask ("ask the coordinator" in the site's terminal).
// Env: DATABASE_URL, IP_HASH_SALT, ANTHROPIC_API_KEY (without it the endpoint answers 503 offline).
import Anthropic from '@anthropic-ai/sdk';
import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import { handleAsk } from '../lib/coordinator.js';

let db;
const getDb = () => (db ??= drizzle({ client: neon(process.env.DATABASE_URL) }));
let client;
const getClient = () => (process.env.ANTHROPIC_API_KEY ? (client ??= new Anthropic()) : null);

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress;
  try {
    const { status, body } = await handleAsk(
      { method: req.method, headers: req.headers, body: req.body, ip },
      getDb(),
      { client: getClient(), salt: process.env.IP_HASH_SALT || '' },
    );
    res.status(status).json(body);
  } catch (err) {
    console.error('ask failed', err);
    res.status(500).json({ ok: false, error: 'server_error' });
  }
}
