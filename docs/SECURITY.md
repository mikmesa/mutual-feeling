# Security and privacy

## Access
- **The site is public** (owner's decision, 2026-12-07): anyone with the link can read the reports and use
  every page, including adding and removing funds and running jobs. It shows public fund data and no
  personal details. Setting `APP_PASSCODE` turns the owner sign-in below back on without a code change.
- **Optional owner passcode** (`APP_PASSCODE`, server only). `/api/login` compares it in constant time and sets
  `mf_session` = expiry + HMAC-SHA256 signature: HttpOnly, Secure in production, SameSite=Lax, 30 days.
  Changing the passcode signs every device out.
- With a passcode set, `proxy.js` guards every page and API except `/login`, `/api/login`, `/api/health` (booleans only) and
  `/api/cron/*` (which require `Authorization: Bearer $CRON_SECRET`; production fails closed without it).
- Login attempts are limited to 8 per 15 minutes per address per server instance (best effort on serverless).
- CSRF: an Origin check refuses every non-GET request from another site (always on, public or not), plus the
  SameSite=Lax cookie when sign-in is on.

## Data
- Supabase: tables live in schema `mf`, owned by the dedicated `mf_app` login role. RLS is enabled on every
  table with no policies, and `anon`/`authenticated` have no rights on the schema, so the public Data API
  cannot read anything. The Supabase service-role key is not used at all.
- All SQL is parameterised (`$1` placeholders); identifiers come only from a fixed column whitelist.
- Inputs validated with zod and explicit checks (scheme code digits only, SIP amounts, dates, lengths).
- React escapes all rendered text; news headlines are shown as text with `rel="noopener noreferrer"` links.

## Secrets
Server-only env vars: `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `APP_PASSCODE`, `CRON_SECRET`,
`GOOGLE_GEMINI_KEY*`, news keys, Telegram token. None use the `NEXT_PUBLIC_` prefix. `.env` is gitignored;
gitleaks runs in CI and pre-commit; security tests scan every tracked file and the whole git history for
secret-like strings and check that `.env.example` holds names only.

## AI and untrusted content
- Gemini receives only fund names, categories, computed numbers, benchmark labels and up to eight headlines
  (title, publisher, date). No name, email, SIP amount or account data.
- News text is untrusted: it is passed as quoted data, never as instructions, and every number in the AI's
  output must match an input number or the output is rejected and the template is used.

## Retention
NAVs, snapshots and reports are kept indefinitely so old reports stay reproducible. Removing a fund keeps its
history. Deleting the Supabase project deletes everything.
