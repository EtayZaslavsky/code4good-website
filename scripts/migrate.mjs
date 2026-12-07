// Applies pending Drizzle migrations from ./drizzle.
//   Manually:  DATABASE_URL=... npm run db:migrate
//   On Vercel: runs automatically as the build step (npm run vercel-build).
//     - Production deploys migrate the production database.
//     - Deploys of the `staging` branch migrate the staging database (c4g_staging), which Vercel
//       gives that branch through a branch-specific DATABASE_URL. As a safety net they migrate
//       only if the database really is c4g_staging.
//     - Other preview deploys skip, so a branch can't change the live database.
//   If a migration fails, the build fails and the previous deployment stays live.
import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import { migrate } from 'drizzle-orm/neon-http/migrator';

const STAGING_BRANCH = 'staging';
const STAGING_DB = 'c4g_staging';

if (!process.env.DATABASE_URL) { console.error('DATABASE_URL is not set'); process.exit(1); }
const dbName = new URL(process.env.DATABASE_URL).pathname.slice(1);

if (process.argv.includes('--on-deploy')) {
  const env = process.env.VERCEL_ENV ?? 'unset';
  const branch = process.env.VERCEL_GIT_COMMIT_REF ?? '';
  const staging = env === 'preview' && branch === STAGING_BRANCH;
  if (staging && dbName !== STAGING_DB) {
    console.error(`Staging deploy is connected to "${dbName}", not ${STAGING_DB}. Refusing to migrate.`);
    process.exit(1);
  }
  if (env !== 'production' && !staging) {
    console.log(`Skipping migrations: VERCEL_ENV=${env}, branch=${branch || 'unset'} (only production and ${STAGING_BRANCH} migrate)`);
    process.exit(0);
  }
  if (env === 'production' && dbName === STAGING_DB) {
    console.error(`Production deploy is connected to ${STAGING_DB}. Refusing to migrate.`);
    process.exit(1);
  }
}
await migrate(drizzle({ client: neon(process.env.DATABASE_URL) }), { migrationsFolder: new URL('../drizzle', import.meta.url).pathname });
console.log(`migrations applied to ${dbName}`);
