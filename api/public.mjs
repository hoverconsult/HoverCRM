// POST /api/public — customer, payment-link and supplier-link channels.
// Browser → this function → Apps Script doPost {channel, operation, payload} → existing allowlisted handlers.
import { validatePublic, MAX_GATEWAY_BODY } from '../lib/allowlist.mjs';
import { gasUrl, callAppsScript } from '../lib/apps-script-client.mjs';
import { json, fail, allowedOrigins, readJson, rateLimit, clientIp } from '../lib/http.mjs';

export const config = { maxDuration: 60 };

export default async function handler(req, res) {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return fail(res, 405, 'METHOD'); }
  if (!allowedOrigins().has(req.headers.origin)) return fail(res, 403, 'ORIGIN');
  if (!/^(application\/json|text\/plain)\b/.test(String(req.headers['content-type'] || ''))) return fail(res, 415, 'CONTENT_TYPE');
  const target = gasUrl();
  if (!target) return fail(res, 503, 'CONFIG');
  let input;
  try { input = validatePublic(await readJson(req, MAX_GATEWAY_BODY)); }
  catch (e) { return e.message === 'SIZE' ? fail(res, 413, 'SIZE') : fail(res, 400, 'INVALID_INPUT'); }
  try {
    const ok = await rateLimit('public:' + clientIp(req), Number(process.env.PUBLIC_RATE_LIMIT_PER_MIN || 120));
    if (ok === false) return fail(res, 429, 'RETRYABLE');
  } catch { /* Apps Script applies its own limits; do not block customers if Redis is down */ }
  try {
    const result = await callAppsScript(target, input, { timeoutMs: input.channel === 'customer' ? 30000 : 55000 });
    return json(res, 200, result);
  } catch (e) {
    if (e.name === 'TimeoutError' || e.name === 'AbortError') return fail(res, 504, 'TIMEOUT');
    return fail(res, 502, 'UNAVAILABLE');
  }
}
