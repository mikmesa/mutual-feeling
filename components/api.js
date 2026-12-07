// Browser-side calls to the app's own API. Same-origin only.
export async function call(method, url, body) {
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
      credentials: 'same-origin',
    });
  } catch (_) {
    return { ok: false, status: 0, data: { error: 'The site could not be reached. Check the connection.' } };
  }
  let data;
  try {
    data = await res.json();
  } catch (_) {
    data = {};
  }
  return { ok: res.ok && data.ok !== false, status: res.status, data };
}
