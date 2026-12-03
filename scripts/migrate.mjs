// Applies pending Drizzle migrations from ./drizzle.
//   Manually:  DATABASE_URL=... npm run db:migrate
//   On Vercel: runs automatically as the build step (npm run vercel-build). Only production
//              deploys migrate; preview deploys skip so a branch can't change the live database.
//              If a migration fails, the build fails and the previous deployment stays live.
import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import { migrate } from 'drizzle-orm/neon-http/migrator';

if (process.argv.includes('--on-deploy') && process.env.VERCEL_ENV !== 'production') {
  console.log(`Skipping migrations: VERCEL_ENV=${process.env.VERCEL_ENV ?? 'unset'} (only production deploys migrate)`);
  process.exit(0);
}
if (!process.env.DATABASE_URL) { console.error('DATABASE_URL is not set'); process.exit(1); }
await migrate(drizzle({ client: neon(process.env.DATABASE_URL) }), { migrationsFolder: new URL('../drizzle', import.meta.url).pathname });
console.log('migrations applied');
