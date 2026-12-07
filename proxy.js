// Mutual Feeling access control (Next.js 16 proxy). The site is public unless APP_PASSCODE is set; then every
// page and API route needs the owner session, except sign-in, health and cron (which checks CRON_SECRET).
// With PUBLIC_READS=1 as well, reading stays public and only changes (POST/PUT/PATCH/DELETE) need the session.
// Mutating requests must also come from this site (Origin check) as a CSRF guard on top of SameSite=Lax.
import { NextResponse } from 'next/server';
import { SESSION_COOKIE, authMode, sessionValid } from './lib/session';

const PUBLIC = [/^\/login$/, /^\/api\/login$/, /^\/api\/health$/, /^\/api\/cron\//];

/** The Origin names the host the browser is on. Compare it with the Host header as well as nextUrl, which
 * Next.js may normalise (127.0.0.1 -> localhost), so a real same-site form post is never refused (QA-19). */
function sameSite(origin, request) {
  if (origin === request.nextUrl.origin) return true;
  let host;
  try {
    host = new URL(origin).host;
  } catch {
    return false;
  }
  const fwd = request.headers.get('x-forwarded-host');
  const own = (fwd ? fwd.split(',')[0] : request.headers.get('host')) || '';
  return host !== '' && host === own.trim();
}

export async function proxy(request) {
  const { pathname } = request.nextUrl;
  const method = request.method;

  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    const origin = request.headers.get('origin');
    if (origin && !sameSite(origin, request) && !pathname.startsWith('/api/cron/')) {
      return NextResponse.json({ ok: false, error: 'Cross-site request refused.' }, { status: 403 });
    }
  }
  if (PUBLIC.some((re) => re.test(pathname))) return NextResponse.next();

  const mode = authMode();
  if (mode === 'open') return NextResponse.next();
  if (mode === 'writes' && ['GET', 'HEAD', 'OPTIONS'].includes(method)) return NextResponse.next();
  const ok = await sessionValid(process.env.APP_PASSCODE || '', request.cookies.get(SESSION_COOKIE)?.value);
  if (ok) return NextResponse.next();
  if (pathname.startsWith('/api/')) {
    return NextResponse.json({ ok: false, error: 'Please sign in.' }, { status: 401 });
  }
  const url = request.nextUrl.clone();
  url.pathname = '/login';
  url.search = pathname === '/' ? '' : `?next=${encodeURIComponent(pathname)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|icon.svg|favicon.ico|robots.txt).*)'],
};
