// The one place that talks to the Apps Script web app. Only a script.google.com /exec URL is accepted,
// and the 302 Apps Script returns is followed only to script.googleusercontent.com.
export function gasUrl(env = process.env) {
  let u;
  try { u = new URL(env.GAS_WEB_APP_URL || ''); } catch { return null; }
  if (u.origin !== 'https://script.google.com' || !/^\/macros\/s\/[\w-]+\/exec$/.test(u.pathname) || u.search || u.hash) return null;
  return u;
}

export async function callAppsScript(target, bodyObject, { timeoutMs = 25000, fetchImpl = fetch } = {}) {
  const started = Date.now();
  const upstream = await fetchImpl(target, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(bodyObject),
    redirect: 'manual',
    signal: AbortSignal.timeout(timeoutMs),
  });
  let response = upstream;
  if ([301, 302, 303, 307, 308].includes(upstream.status)) {
    let next;
    try { next = new URL(upstream.headers.get('location') || ''); } catch { throw Error('UPSTREAM_REDIRECT'); }
    if (next.origin !== 'https://script.googleusercontent.com') throw Error('UPSTREAM_REDIRECT');
    response = await fetchImpl(next, { redirect: 'error', signal: AbortSignal.timeout(Math.max(3000, timeoutMs - (Date.now() - started))) });
  }
  if (!response.ok) throw Error('UPSTREAM');
  let result;
  try { result = await response.json(); } catch { throw Error('UPSTREAM'); }
  if (!result || typeof result.success !== 'boolean') throw Error('UPSTREAM');
  return result;
}
