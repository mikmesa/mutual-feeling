export const metadata = { title: 'Sign in · Mutual Feeling' };
export const dynamic = 'force-dynamic';

const MESSAGES = {
  wrong: 'That passcode did not match. Please try again.',
  wait: 'Too many attempts. Please wait 15 minutes and try again.',
};

export default async function LoginPage({ searchParams }) {
  const sp = (await searchParams) || {};
  const error = MESSAGES[sp.error] || null;
  const next = typeof sp.next === 'string' ? sp.next : '/';
  return (
    <main id="main" className="login-wrap">
      <p className="kicker">Mutual Feeling</p>
      <h1>Sign in</h1>
      <p className="muted">Your weekly fund report is private. Enter your passcode to continue.</p>
      <form method="post" action="/api/login" className="login-form">
        <input type="hidden" name="next" value={next} />
        <label htmlFor="passcode">Passcode</label>
        <input
          id="passcode"
          name="passcode"
          type="password"
          autoComplete="current-password"
          required
          autoFocus
        />
        {error ? (
          <p role="alert" className="login-error">
            {error}
          </p>
        ) : null}
        <button type="submit">Sign in</button>
      </form>
    </main>
  );
}
