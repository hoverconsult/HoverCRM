// GET /api/health — shows which settings are present (never their values). ?deep=1 also pings Apps Script.
import { gasUrl, callAppsScript } from '../lib/apps-script-client.mjs';
import { json, fail, allowedOrigins } from '../lib/http.mjs';

export default async function handler(req, res) {
  if (req.method !== 'GET') return fail(res, 405, 'METHOD');
  const env = process.env, target = gasUrl();
  const configured = {
    GAS_WEB_APP_URL: !!target,
    API_SIGNING_SECRET: (env.API_SIGNING_SECRET || '').length >= 43,
    APP_BASE_URL: allowedOrigins().size > 0,
    UPSTASH_REDIS: !!(env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN),
    AUTH_CLIENT_ID: !!env.AUTH_CLIENT_ID,
  };
  const out = { success: true, data: { configured, basePath: env.SOLARMALL_BASE_PATH || '/solarmallgh', environment: env.VERCEL_ENV || 'local' } };
  const url = new URL(req.url, 'http://x');
  if (url.searchParams.get('deep') === '1' && target) {
    try { const r = await callAppsScript(target, { channel: 'customer', operation: 'portal.config', payload: {} }, { timeoutMs: 20000 }); out.data.appsScript = r.success ? 'OK' : 'ERROR ' + (r.error?.code || ''); }
    catch (e) { out.data.appsScript = 'UNREACHABLE'; }
  }
  return json(res, 200, out);
}
