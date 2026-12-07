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

export async function fetchWithRetry(url: string, opts: FetchOptions = {}): Promise<HttpResponse> {
  const { fetchImpl = globalThis.fetch, retries = 2, timeoutMs = 20000, backoffMs = 400, ...init } = opts;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      ctrl.abort();
    }, timeoutMs);
    try {
      const res = await fetchImpl(url, { ...init, signal: ctrl.signal });
      if (res.ok) return res;
      const err = new HttpError(`HTTP ${res.status} for ${url.split('?')[0] ?? url}`, res.status);
      if (!RETRY_STATUS.has(res.status)) throw err;
      lastErr = err;
    } catch (e) {
      if (e instanceof HttpError && !RETRY_STATUS.has(e.status)) throw e;
      lastErr =
        e instanceof Error && e.name === 'AbortError'
          ? new Error(`timeout for ${url.split('?')[0] ?? url}`)
          : e;
    } finally {
      clearTimeout(timer);
    }
    if (attempt < retries && backoffMs > 0) await sleep(backoffMs * (attempt + 1));
  }
  throw lastErr;
}

/** GET (or POST) and parse JSON. The result is `unknown`: callers validate it before use. */
export async function fetchJson(url: string, opts?: FetchOptions): Promise<unknown> {
  const res = await fetchWithRetry(url, opts);
  return res.json();
}

export async function fetchText(url: string, opts?: FetchOptions): Promise<string> {
  const res = await fetchWithRetry(url, opts);
  return res.text();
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
