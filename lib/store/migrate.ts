// Applies db/schema.sql to a Neon database. The schema file is idempotent, so this runs on every
// deploy or test setup without harm. It needs a session (search_path, many statements in one simple
// query), so it uses the WebSocket Pool rather than the HTTP driver the store uses.

import fs from 'fs';
import path from 'path';
import { Pool as NeonPool } from '@neondatabase/serverless';
import { Pool as PgPool } from 'pg';

const SCHEMA_NAME = /^[a-z_][a-z0-9_]{0,62}$/;
export const SCHEMA_FILE = path.join(__dirname, '..', '..', 'db', 'schema.sql');

function checkName(schema: string): string {
  if (!SCHEMA_NAME.test(schema)) throw new Error(`schema name "${schema}" is not a plain identifier`);
  return `"${schema}"`;
}

async function withClient<T>(
  url: string,
  fn: (q: (text: string) => Promise<unknown>) => Promise<T>,
): Promise<T> {
  if (!/\.neon\.tech\b/.test(url)) {
    const pg = new PgPool({
      connectionString: url.replace(/[?&]sslmode=[^&]*/, ''),
      ssl: { rejectUnauthorized: false },
    });
    const c = await pg.connect();
    try {
      return await fn((text) => c.query(text));
    } finally {
      c.release();
      await pg.end();
    }
  }
  const pool = new NeonPool({ connectionString: url });
  const client = await pool.connect();
  try {
    return await fn((text) => client.query(text));
  } finally {
    client.release();
    await pool.end();
  }
}

/** Creates the schema if needed and applies db/schema.sql inside it. */
export async function migrate(url: string, schema = 'public'): Promise<void> {
  const name = checkName(schema);
  const ddl = fs.readFileSync(SCHEMA_FILE, 'utf8');
  await withClient(url, async (q) => {
    await q(`create schema if not exists ${name}`);
    await q(`set search_path to ${name}`);
    await q(ddl);
  });
}

/** Drops a throwaway schema and everything in it. Refuses public. */
export async function dropSchema(url: string, schema: string): Promise<void> {
  if (schema === 'public') throw new Error('refusing to drop the public schema');
  const name = checkName(schema);
  await withClient(url, async (q) => {
    await q(`drop schema if exists ${name} cascade`);
  });
}
