# Deployment

## Production (as set up on 2026-12-07)
- **Vercel project:** `mutual-feeling` (account `mikmesa`), linked to GitHub repo `mikmesa/mutual-feeling`.
- **Supabase project:** `mutual-feeling` (`lxvdaojtvrdeajbwfngh`, ap-south-1 Mumbai, free tier). Tables in
  schema `mf`, owned by login role `mf_app`.

## Environment variables (Vercel → Settings → Environment Variables, Production)
| Name | Required | Value |
| --- | --- | --- |
| `DATABASE_URL` | yes | `postgresql://mf_app.<project-ref>:<password>@aws-1-ap-south-1.pooler.supabase.com:6543/postgres` |
| `DATABASE_URL_UNPOOLED` | for migrations | same with port `5432` |
| `DATABASE_SCHEMA` | yes | `mf` |
| `APP_PASSCODE` | yes | the owner's passcode |
| `CRON_SECRET` | yes | long random string (Vercel Cron sends it automatically) |
| `GOOGLE_GEMINI_KEY` | recommended | from Google AI Studio; without it the template writes reports |
| `GEMINI_MODEL` | no | default `gemini-flash-latest` |
| `NEWS_API_KEY`/`NEWS_API_PROVIDER`, `FINLIGHT_API_KEY` | no | Google News RSS is used without them |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `APP_URL` | no | Saturday message |

## Steps from scratch
1. Supabase: create a project; in the SQL editor run
   `create role mf_app login password '<pw>'; grant mf_app to postgres; create schema mf authorization mf_app;`
2. Locally: put the URLs in `.env`, set `DATABASE_SCHEMA=mf`, run `npm run db:migrate`.
3. Vercel: import the repo, add the variables above, deploy.
4. Sign in at `/login`, open **Funds**, add the five scheme codes, press **Fill 12 weeks of history**, then
   **Write this week's report**.

## Schedule
`vercel.json` (UTC; IST = UTC + 5:30, no daylight saving):
- `30 19 * * *` → 01:00 IST daily NAV ingestion.
- `30 2 * * 6` → **08:00 IST every Saturday**, weekly report.
To change the Saturday time, edit the weekly cron (subtract 5:30 from the IST time) and redeploy.

## Production verification checklist
- [ ] `/api/health` shows `store: neon/postgres`, env booleans true for DATABASE_URL, APP_PASSCODE, CRON_SECRET.
- [ ] `/` redirects to `/login` when signed out; signing in works; wrong passcode shows a message.
- [ ] `/api/cron/weekly` without the bearer header answers 401.
- [ ] Funds: add `120716` (preview shows UTI Nifty 50 Index Fund Direct Growth), remove, add again.
- [ ] Backfill then "Write this week's report": report shows label, three sentences per fund, sources.
- [ ] Vercel → Cron Jobs lists both jobs; after Saturday 08:00 IST a new report and a `runs` row exist.
