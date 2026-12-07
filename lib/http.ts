// Small fetch wrapper: timeout, a couple of retries on 429/5xx/network errors, injectable fetch for tests.

import type { FetchLike, HttpRequestInit, HttpResponse } from './types';

export const RETRY_STATUS: ReadonlySet<number> = new Set([408, 429, 500, 502, 503, 504]);
export const BROWSER_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

/** An HTTP answer outside 2xx, with its status for the retry decision. */
export class HttpError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export interface FetchOptions extends HttpRequestInit {
  readonly fetchImpl?: FetchLike | undefined;
  readonly retries?: number;
  readonly timeoutMs?: number;
  readonly backoffMs?: number;
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Longest wait honoured from a Retry-After header; a longer ask is treated as "give up this run". */
const MAX_RETRY_AFTER_MS = 5000;
const noop = (): void => undefined;

function retryAfterMs(res: HttpResponse): number | null {
  const h = res.headers?.get('retry-after');
  if (!h) return null;
  const secs = Number(h);
  return Number.isFinite(secs) && secs >= 0 ? secs * 1000 : null;
}

/**
 * One request with a timeout that covers the body as well as the headers, retried on 408/429/5xx,
 * network errors, timeouts and unreadable bodies. Backoff doubles each attempt (400 ms, 800 ms, ...) and
 * honours Retry-After up to 5 s. The loop is bounded by `retries`, so it can never spin forever.
 */
async function attempt<T>(
  url: string,
  opts: FetchOptions,
  read: (res: HttpResponse) => Promise<T>,
): Promise<T> {
  const { fetchImpl = globalThis.fetch, retries = 2, timeoutMs = 20000, backoffMs = 400, ...init } = opts;
  const where = url.split('?')[0] ?? url;
  let lastErr: unknown;
  for (let i = 0; i <= retries; i++) {
    const ctrl = new AbortController();
    let onTimeout: (e: Error) => void = noop;
    // Rejects when the timer fires, so a fetch implementation that ignores the abort signal while the
    // body streams still cannot hang the job.
    const expired = new Promise<never>((_, reject) => {
      onTimeout = reject;
    });
    expired.catch(noop);
    const timer = setTimeout(() => {
      const e = new Error('aborted');
      e.name = 'AbortError';
      onTimeout(e);
      ctrl.abort();
    }, timeoutMs);
    let wait = backoffMs * 2 ** i;
    try {
      const res = await Promise.race([fetchImpl(url, { ...init, signal: ctrl.signal }), expired]);
      if (res.ok) return await Promise.race([read(res), expired]);
      const err = new HttpError(`HTTP ${res.status} for ${where}`, res.status);
      if (!RETRY_STATUS.has(res.status)) throw err;
      const ra = retryAfterMs(res);
      if (ra != null && ra > MAX_RETRY_AFTER_MS) {
        clearTimeout(timer);
        throw Object.assign(err, { giveUp: true });
      }
      if (ra != null) wait = Math.max(wait, ra);
      lastErr = err;
    } catch (e) {
      if (e instanceof HttpError && (!RETRY_STATUS.has(e.status) || 'giveUp' in e)) throw e;
      lastErr =
        e instanceof Error && e.name === 'AbortError'
          ? new Error(`timeout for ${where}`)
          : e instanceof SyntaxError
            ? new Error(`unreadable response from ${where}`)
            : e;
    } finally {
      clearTimeout(timer);
    }
    if (i < retries && backoffMs > 0) await sleep(wait);
  }
  throw lastErr;
}

export async function fetchWithRetry(url: string, opts: FetchOptions = {}): Promise<HttpResponse> {
  return attempt(url, opts, async (res) => res);
}

/** GET (or POST) and parse JSON. The result is `unknown`: callers validate it before use. */
export async function fetchJson(url: string, opts: FetchOptions = {}): Promise<unknown> {
  return attempt(url, opts, async (res): Promise<unknown> => res.json());
}

export async function fetchText(url: string, opts: FetchOptions = {}): Promise<string> {
  return attempt(url, opts, async (res) => res.text());
}

/** Run `fn` over `items` with at most `limit` in flight. Results keep input order. */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, i: number) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  const jobs = items.map((item, i) => ({ item, i }));
  let next = 0;
  async function worker(): Promise<void> {
    for (let job = jobs[next++]; job; job = jobs[next++]) out[job.i] = await fn(job.item, job.i);
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
