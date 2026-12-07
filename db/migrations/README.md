# Migrations

`db/schema.sql` is the single source of truth. Every statement in it is idempotent (`create … if not exists`,
`enable row level security`), so `npm run db:migrate` (`scripts/db-migrate.ts`) brings any database, new or old,
to the current schema. Set `DATABASE_SCHEMA=mf` for Supabase.

The dated files here record each change applied to production after the first release, so the history is
reviewable. Each one is also already in `schema.sql`.

| File                      | Applied to production | Change                                                       |
| ------------------------- | --------------------- | ------------------------------------------------------------ |
| `2026-12-07_edit_log.sql` | 7 Dec 2026            | Edit log table (audit trail of writes made through the site) |
