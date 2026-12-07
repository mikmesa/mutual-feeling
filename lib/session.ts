// Owner session for Mutual Feeling. One owner (Meera), one passcode (APP_PASSCODE, server only).
// The cookie holds `<expiry>.<hmac>` where hmac = HMAC-SHA256(APP_PASSCODE, "mf-session-v1|<expiry>").
// Web Crypto only, so it runs in the proxy and in route handlers alike. Changing APP_PASSCODE signs
// everyone out.

export const SESSION_COOKIE = 'mf_session';
export const SESSION_DAYS = 30;

const enc = new TextEncoder();

async function hmac(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
  return Array.from(sig, (b) => b.toString(16).padStart(2, '0')).join('');
}

function sameString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function makeSession(secret: string, now = Date.now()): Promise<string> {
  const expiry = String(now + SESSION_DAYS * 86_400_000);
  return `${expiry}.${await hmac(secret, `mf-session-v1|${expiry}`)}`;
}

export async function sessionValid(
  secret: string,
  value: string | undefined,
  now = Date.now(),
): Promise<boolean> {
  if (!value || !secret) return false;
  const [expiry, sig] = value.split('.');
  if (!expiry || !sig || !/^\d+$/.test(expiry) || Number(expiry) < now) return false;
  return sameString(sig, await hmac(secret, `mf-session-v1|${expiry}`));
}

export async function passcodeMatches(secret: string, attempt: string): Promise<boolean> {
  // Compare digests so the comparison time does not depend on where the strings differ.
  return sameString(await hmac('mf-passcode', secret), await hmac('mf-passcode', attempt));
}

/** Auth mode: 'on' with a passcode; 'open' for local dev and the sample-data test mode; 'misconfigured'
 * for a production server with no passcode, which then refuses everything except health and cron. */
export function authMode(
  env: Record<string, string | undefined> = process.env,
): 'on' | 'open' | 'misconfigured' {
  if (env.APP_PASSCODE) return 'on';
  if (env.DEMO_FIXTURE === '1' || env.NODE_ENV !== 'production') return 'open';
  return 'misconfigured';
}
