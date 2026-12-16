// Minimal req/res doubles for Vercel Node functions.
export function req({ method = 'POST', headers = {}, body, url = '/api/x' } = {}) {
  return { method, url, headers: Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])), body };
}
export function res() {
  const r = { statusCode: 200, headers: {}, body: '' };
  r.setHeader = (k, v) => { r.headers[k.toLowerCase()] = v; };
  r.end = b => { r.body = b || ''; r.done = true; };
  r.json = () => JSON.parse(r.body);
  return r;
}
