// Creates the registrations table. Usage: DATABASE_URL=... npm run migrate
import { neon } from '@neondatabase/serverless';
import { readFileSync } from 'node:fs';

if (!process.env.DATABASE_URL) { console.error('DATABASE_URL is not set'); process.exit(1); }
const sql = neon(process.env.DATABASE_URL);
const schema = readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8');
for (const stmt of schema.replace(/--.*$/gm, '').split(';').map((s) => s.trim()).filter(Boolean)) {
  await sql.query(stmt);
}
console.log('schema applied');
