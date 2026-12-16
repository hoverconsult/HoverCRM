// POST /api/crm — signed staff/acceptance gateway (port of the original gateway/api/crm.mjs).
// The browser never sees API_SIGNING_SECRET. Staff operations need a Google ID token; Apps Script
// re-checks the identity against the Users tab (staff_/requireRole_) and verifies the HMAC, timestamp
// and single-use nonce (verifyEnvelope_). The current staff console still runs on Apps Script
// (google.script.run), so this endpoint is ready for a Vercel-hosted console but not required by it.
import { validateSigned, STAFF_OPS } from '../lib/allowlist.mjs';
import { envelope } from '../lib/security.mjs';
import { gasUrl, callAppsScript } from '../lib/apps-script-client.mjs';
import { json, fail, allowedOrigins, readJson, rateLimit } from '../lib/http.mjs';

export const config = { maxDuration: 60 };

async function verifyGoogleIdToken(token, clientId) {
  const { OAuth2Client } = await import('google-auth-library');
  const t = await new OAuth2Client(clientId).verifyIdToken({ idToken: token, audience: clientId });
  const p = t.getPayload();
  if (!p?.email_verified || !p.sub || !p.email) throw Error('UNAUTHORIZED');
  return { email: p.email, sub: p.sub, email_verified: true };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return fail(res, 405, 'METHOD'); }
  if (!allowedOrigins().has(req.headers.origin)) return fail(res, 403, 'ORIGIN');
  if (!String(req.headers['content-type'] || '').startsWith('application/json')) return fail(res, 415, 'CONTENT_TYPE');
  const target = gasUrl(), secret = process.env.API_SIGNING_SECRET || '';
  if (!target || secret.length < 43) return fail(res, 503, 'CONFIG');
  let input, payload;
  try { input = await readJson(req, 90000); payload = validateSigned(input); }
  catch (e) { return e.message === 'SIZE' ? fail(res, 413, 'SIZE') : fail(res, 400, 'INVALID_INPUT'); }
  let identity;
  if (STAFF_OPS.has(input.operation)) {
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization || '')?.[1];
    if (!token || !process.env.AUTH_CLIENT_ID) return fail(res, 401, 'UNAUTHORIZED');
    try { identity = await verifyGoogleIdToken(token, process.env.AUTH_CLIENT_ID); } catch { return fail(res, 401, 'UNAUTHORIZED'); }
  }
  // Distributed rate limiting is mandatory before forwarding a signed request (as in the original gateway).
  try {
    const ok = await rateLimit(identity ? 'staff:' + identity.sub : 'signed-public', 60);
    if (ok === null) return fail(res, 503, 'RATE_LIMIT_UNCONFIGURED');
    if (!ok) return fail(res, 429, 'RATE_LIMIT');
  } catch { return fail(res, 503, 'RATE_LIMIT_UNAVAILABLE'); }
  try {
    return json(res, 200, await callAppsScript(target, envelope(input.operation, payload, identity, secret), { timeoutMs: 25000 }));
  } catch (e) {
    if (e.name === 'TimeoutError' || e.name === 'AbortError') return fail(res, 504, 'TIMEOUT');
    return fail(res, 502, 'UNAVAILABLE');
  }
}
