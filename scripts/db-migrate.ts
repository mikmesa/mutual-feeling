// Apply db/schema.sql to the Postgres database (Supabase or Neon) in DATABASE_URL (idempotent). Usage:
//   npx tsx scripts/db-migrate.ts            # schema public
//   npx tsx scripts/db-migrate.ts my_schema  # another schema
// The connection string is never printed.

import { loadEnv } from './_env';
import { migrate } from '../lib/store/migrate';
import { errorMessage } from '../lib/guards';

loadEnv();

async function main(): Promise<void> {
  // Migrations need a session (search_path), so prefer the unpooled / session-mode URL.
  const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  const schema = process.argv[2] ?? process.env.DATABASE_SCHEMA ?? 'public';
  await migrate(url, schema);
  console.log(`db/schema.sql applied to schema ${schema}`);
}

main().catch((e: unknown) => {
  console.error(`migrate failed: ${errorMessage(e)}`);
  process.exit(1);
});
