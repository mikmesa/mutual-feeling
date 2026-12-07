// Mutual Feeling access control (Next.js 16 proxy). The site is public unless APP_PASSCODE is set; then every
// page and API route needs the owner session, except sign-in, health and cron (which checks CRON_SECRET).
// Mutating requests must also come from this site (Origin check) as a CSRF guard on top of SameSite=Lax.
import { NextResponse } from 'next/server';
import { SESSION_COOKIE, authMode, sessionValid } from './lib/session';

const PUBLIC = [/^\/login$/, /^\/api\/login$/, /^\/api\/health$/, /^\/api\/cron\//];

export async function proxy(request) {
  const { pathname } = request.nextUrl;
  const method = request.method;

  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    const origin = request.headers.get('origin');
    if (origin && origin !== request.nextUrl.origin && !pathname.startsWith('/api/cron/')) {
      return NextResponse.json({ ok: false, error: 'Cross-site request refused.' }, { status: 403 });
    }
  }
  if (PUBLIC.some((re) => re.test(pathname))) return NextResponse.next();

  const mode = authMode();
  if (mode === 'open') return NextResponse.next();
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
