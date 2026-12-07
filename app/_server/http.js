// Small helpers for route handlers: JSON responses and safe body parsing.

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

export function fail(status, error, extra = {}) {
  return json({ ok: false, error, ...extra }, status);
}

// Reads a JSON or form body. Returns null when the body is missing or not valid JSON.
export async function readBody(request) {
  const type = request.headers.get('content-type') || '';
  const text = await request.text();
  if (!text) return {};
  if (type.includes('application/x-www-form-urlencoded')) {
    return Object.fromEntries(new URLSearchParams(text).entries());
  }
  try {
    const v = JSON.parse(text);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch (_) {
    return null;
  }
}

export function errorText(e) {
  return (e && e.message) || String(e);
}
