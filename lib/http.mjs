// Small helpers shared by the API functions.
export const json = (res, status, body) => { res.statusCode = status; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(body)); };
export const fail = (res, status, code) => json(res, status, { success: false, error: { code } });

// Same-origin check: browsers always send Origin on POST. Allowed origins come from APP_BASE_URL
// plus optional ALLOWED_ORIGINS (comma separated, e.g. a vercel.app preview URL).
export function allowedOrigins(env = process.env) {
  const list = [env.APP_BASE_URL, ...(env.ALLOWED_ORIGINS || '').split(',')].map(s => (s || '').trim()).filter(Boolean);
  const out = new Set();
  for (const s of list) { try { out.add(new URL(s).origin); } catch { /* ignore bad entry */ } }
  return out;
}

export async function readJson(req, limit) {
  if (req.body !== undefined && req.body !== null) {
    const b = typeof req.body === 'string' ? req.body : Buffer.isBuffer(req.body) ? req.body.toString('utf8') : JSON.stringify(req.body);
    if (b.length > limit) throw Error('SIZE');
    return JSON.parse(b);
  }
  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; if (size > limit) throw Error('SIZE'); chunks.push(c); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

// Optional distributed rate limit (Upstash Redis REST). Returns true when the request may continue.
export async function rateLimit(bucket, max, env = process.env, fetchImpl = fetch) {
  const url = env.UPSTASH_REDIS_REST_URL, key = env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !key) return null; // not configured
  const k = 'hc:' + bucket + ':' + Math.floor(Date.now() / 60000);
  const r = await fetchImpl(url, { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify(['EVAL', "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],120) end; return n", '1', k]), signal: AbortSignal.timeout(5000) });
  const count = (await r.json()).result;
  if (!r.ok || !Number.isInteger(count)) throw Error('RATE_LIMIT_UNAVAILABLE');
  return count <= max;
}

export const clientIp = req => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
