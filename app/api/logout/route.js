import { NextResponse } from 'next/server';
import { SESSION_COOKIE } from '../../../lib/session';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  const res = NextResponse.redirect(new URL('/login', request.url), 303);
  res.cookies.set(SESSION_COOKIE, '', { httpOnly: true, path: '/', maxAge: 0 });
  return res;
}
