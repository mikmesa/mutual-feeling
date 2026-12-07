// Edit log (QA-22). The site is public and editable by anyone with the link (owner decision, 7 Dec 2026),
// so every change made through it is recorded: what was done, when, whether it worked, the approximate
// place (from Vercel's network headers), a short device label and a truncated address.
// The truncated address is stored for investigation only and is never shown on the site or the API.
import { getStore } from './engine';

const MAX_TEXT = 160;
// Request fields worth keeping. Free text (notes, reasons, CSV) is not copied: only its length.
const KEEP = [
  'code',
  'scheme_code',
  'kind',
  'update',
  'monthlySip',
  'monthly_sip',
  'benchmarkLabel',
  'benchmarkRef',
  'confirmed',
  'direction',
  'action',
  'sector',
  'label',
  'check_back_date',
  'signal_date',
];
const LENGTH_ONLY = ['note', 'reason', 'csv'];

const clip = (s, n = MAX_TEXT) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** 203.0.113.57 -> 203.0.113.0/24; 2001:db8:1:2::5 -> 2001:db8:1::/48. Null when unknown. */
export function truncateAddress(ip) {
  const a = String(ip || '').trim();
  if (!a) return null;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.\d{1,3}$/.exec(a);
  if (v4) return `${v4[1]}.${v4[2]}.${v4[3]}.0/24`;
  if (a.includes(':')) {
    const groups = a.split('::')[0].split(':').filter(Boolean).slice(0, 3);
    return groups.length > 0 ? `${groups.join(':')}::/48` : null;
  }
  return null;
}

/** A short, non-identifying device label such as "iPhone · Safari" or "Windows · Chrome". */
export function deviceLabel(ua) {
  const u = String(ua || '');
  if (!u) return null;
  const os = /iPhone/.test(u)
    ? 'iPhone'
    : /iPad/.test(u)
      ? 'iPad'
      : /Android/.test(u)
        ? 'Android'
        : /Mac OS X|Macintosh/.test(u)
          ? 'Mac'
          : /Windows/.test(u)
            ? 'Windows'
            : /Linux/.test(u)
              ? 'Linux'
              : null;
  const browser = /Edg\//.test(u)
    ? 'Edge'
    : /Chrome\//.test(u)
      ? 'Chrome'
      : /Firefox\//.test(u)
        ? 'Firefox'
        : /Safari\//.test(u)
          ? 'Safari'
          : /curl|python|node|axios|Go-http|wget|okhttp/i.test(u)
            ? 'Script'
            : null;
  const parts = [os, browser].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : 'Other';
}

/** "Mumbai, MH, IN" from Vercel's geolocation headers; null locally. */
export function placeOf(headers) {
  const dec = (v) => {
    try {
      return v ? decodeURIComponent(v) : '';
    } catch {
      return v || '';
    }
  };
  const parts = [
    dec(headers.get('x-vercel-ip-city')),
    dec(headers.get('x-vercel-ip-country-region')),
    dec(headers.get('x-vercel-ip-country')),
  ].filter(Boolean);
  return parts.length > 0 ? clip(parts.join(', '), 80) : null;
}

/** The fields worth keeping from a request body and query, without free text. */
export function summarise(body, url, params) {
  /** @type {Record<string, unknown>} */
  const out = {};
  const src = { ...Object.fromEntries(url.searchParams.entries()), ...(body || {}), ...(params || {}) };
  for (const k of KEEP) {
    const v = src[k];
    if (v == null || v === '') continue;
    out[k] =
      typeof v === 'string'
        ? clip(v, 80)
        : typeof v === 'number' || typeof v === 'boolean'
          ? v
          : clip(JSON.stringify(v), 80);
  }
  if (params && params.id != null) out.id = clip(String(params.id), 64);
  for (const k of LENGTH_ONLY) if (typeof src[k] === 'string') out[`${k}_length`] = src[k].length;
  return out;
}

async function peekBody(request) {
  try {
    const text = await request.clone().text();
    if (!text) return {};
    const type = request.headers.get('content-type') || '';
    if (type.includes('application/x-www-form-urlencoded'))
      return Object.fromEntries(new URLSearchParams(text).entries());
    if (type.includes('json')) {
      const v = JSON.parse(text);
      return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    }
    return { csv: text };
  } catch {
    return {};
  }
}

/**
 * Wraps a route handler so every call is written to the edit log with its outcome. The handler's own
 * response is returned unchanged; a logging failure never breaks the request.
 * describe(body, url) -> a short plain-English action, e.g. "Added a fund".
 * @param {(request: Request, context?: any) => Promise<Response>} handler
 * @param {string | ((body: any, url: URL) => string)} describe
 * @returns {(request: Request, context?: any) => Promise<Response>}
 */
export function withEditLog(handler, describe) {
  return async function logged(request, context) {
    const body = await peekBody(request);
    const res = await handler(request, context);
    try {
      const url = new URL(request.url);
      const params = context && context.params ? await context.params : null;
      const detail = summarise(body, url, params);
      if (res.status >= 400) {
        const err = await res
          .clone()
          .json()
          .then((j) => (j && typeof j.error === 'string' ? j.error : null))
          .catch(() => null);
        if (err) detail.error = clip(err);
      }
      const h = request.headers;
      const ip = h.get('x-real-ip') || (h.get('x-forwarded-for') || '').split(',')[0];
      await getStore().addEdit({
        action: clip(typeof describe === 'function' ? describe(body, url) : describe, 80),
        method: request.method,
        path: url.pathname,
        status: res.status,
        ok: res.status < 400,
        place: placeOf(h),
        client: truncateAddress(ip),
        device: deviceLabel(h.get('user-agent')),
        detail,
      });
    } catch (e) {
      // The edit itself already happened (or failed) on its own terms; a log failure must not change that,
      // but it must not vanish either: it reaches the server log.
      console.error('[edit-log] could not record', request.method, request.url, e && e.message);
    }
    return res;
  };
}

/** The log as shown publicly: everything except the truncated address. */
export function publicEdit(e) {
  const rest = { ...e };
  delete rest.client;
  return rest;
}
