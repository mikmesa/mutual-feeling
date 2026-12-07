#!/usr/bin/env bash
# Builds, starts `next start` on the sample data (DEMO_FIXTURE=1, memory store, no network), runs Lighthouse
# on every page in mobile and desktop mode, and prints the four category scores. Usage: npm run lighthouse
set -euo pipefail
cd "$(dirname "$0")/../.."
PORT="${LH_PORT:-3955}"
BASE="http://127.0.0.1:${PORT}"
OUT="${LH_OUT:-${TMPDIR:-/tmp}}"
# Blank (not unset) so Next.js does not load real values from .env.
export DEMO_FIXTURE=1 CRON_SECRET= DATABASE_URL= DATABASE_URL_UNPOOLED= GOOGLE_GEMINI_KEY= \
  GOOGLE_GEMINI_KEY_2= GOOGLE_GEMINI_KEY_3= TELEGRAM_BOT_TOKEN= TELEGRAM_CHAT_ID= NEWS_API_KEY=
[ "${SKIP_BUILD:-}" = 1 ] || npx next build > /dev/null
if curl -s -o /dev/null "$BASE/"; then echo "port $PORT is already in use; set LH_PORT" >&2; exit 1; fi
npx next start -p "$PORT" > /dev/null 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null || true' EXIT
for _ in $(seq 1 60); do curl -s -o /dev/null "$BASE/" && break; sleep 0.5; done
for page in / /funds /history /about; do
  for mode in mobile desktop; do
    extra=""
    [ "$mode" = desktop ] && extra="--preset=desktop"
    out="$OUT/lh-$(echo "$page" | tr '/' '_')-${mode}.json"
    npx --yes lighthouse "$BASE$page" --only-categories=performance,accessibility,best-practices,seo $extra \
      --chrome-flags="--headless=new --no-sandbox" --output=json --output-path="$out" --quiet
    node -e "const r=require('$out');console.log('$page $mode', Object.values(r.categories).map(c=>c.id+'='+Math.round(c.score*100)).join(' '))"
  done
done
