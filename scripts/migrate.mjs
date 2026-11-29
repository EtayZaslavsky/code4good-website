// Applies pending Drizzle migrations from ./drizzle. Usage: DATABASE_URL=... npm run db:migrate
import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import { migrate } from 'drizzle-orm/neon-http/migrator';

if (!process.env.DATABASE_URL) { console.error('DATABASE_URL is not set'); process.exit(1); }
await migrate(drizzle({ client: neon(process.env.DATABASE_URL) }), { migrationsFolder: new URL('../drizzle', import.meta.url).pathname });
console.log('migrations applied');
