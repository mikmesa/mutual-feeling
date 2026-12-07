// Cron secret (bearer header) check. Server only. The app has no user login: every page and write route
// is open to anyone with the link, by decision of the owner.
import crypto from 'crypto';

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// With no cron secret configured, the cron routes are open only for local development and the
// DEMO_FIXTURE test mode. A production build with the secret missing fails closed instead.
function openAccessAllowed() {
  return process.env.DEMO_FIXTURE === '1' || process.env.NODE_ENV !== 'production';
}

// Vercel Cron sends `Authorization: Bearer <CRON_SECRET>` when CRON_SECRET is set on the project.
export function requestIsCron(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return openAccessAllowed();
  return safeEqual(request.headers.get('authorization') || '', `Bearer ${secret}`);
}
