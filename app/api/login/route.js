import { NextResponse } from 'next/server';
import { SESSION_COOKIE, SESSION_DAYS, authMode, makeSession, passcodeMatches } from '../../../lib/session';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Best-effort rate limit per client address, per server instance: 8 attempts per 15 minutes.
const attempts = (globalThis.__mfLoginAttempts ??= new Map());
const WINDOW = 15 * 60_000;
const LIMIT = 8;

function safeNext(raw) {
  return typeof raw === 'string' && /^\/[A-Za-z0-9/_\-[\]]*$/.test(raw) && !raw.startsWith('//') ? raw : '/';
}

export async function POST(request) {
  const form = await request.formData().catch(() => null);
  const next = safeNext(form?.get('next'));
  const back = (err) => {
    const url = new URL('/login', request.url);
    url.searchParams.set('error', err);
    if (next !== '/') url.searchParams.set('next', next);
    return NextResponse.redirect(url, 303);
  };
  if (authMode() !== 'on') return NextResponse.redirect(new URL(next, request.url), 303);

  const ip = (request.headers.get('x-forwarded-for') || 'local').split(',')[0].trim();
  const now = Date.now();
  const rec = attempts.get(ip);
  const recent = rec && now - rec.start < WINDOW ? rec : { start: now, count: 0 };
  if (recent.count >= LIMIT) return back('wait');
  recent.count += 1;
  attempts.set(ip, recent);

  const pass = String(form?.get('passcode') || '');
  if (!pass || pass.length > 200 || !(await passcodeMatches(process.env.APP_PASSCODE || '', pass))) {
    return back('wrong');
  }
  attempts.delete(ip);
  const res = NextResponse.redirect(new URL(next, request.url), 303);
  res.cookies.set(SESSION_COOKIE, await makeSession(process.env.APP_PASSCODE || ''), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_DAYS * 86_400,
  });
  return res;
}
