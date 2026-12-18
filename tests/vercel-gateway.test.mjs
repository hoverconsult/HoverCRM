// Vercel gateway (api/*.mjs): allowlists, origin checks, Apps Script redirect handling, and
// signature compatibility with the real verifyEnvelope_ in apps-script/Security.gs.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { req, res } from './helpers/http-mock.mjs';
import { envelope } from '../lib/security.mjs';
import { PUBLIC_CHANNELS, STAFF_OPS } from '../lib/allowlist.mjs';
import { gasUrl } from '../lib/apps-script-client.mjs';

const ORIGIN = 'https://hoverconsult.com', EXEC = 'https://script.google.com/macros/s/AKfyTEST_123/exec';
const SECRET = 'x'.repeat(20) + 'Y'.repeat(30);
Object.assign(process.env, { APP_BASE_URL: ORIGIN, ALLOWED_ORIGINS: 'https://hovercrm.vercel.app', GAS_WEB_APP_URL: EXEC, API_SIGNING_SECRET: SECRET });
delete process.env.UPSTASH_REDIS_REST_URL; delete process.env.UPSTASH_REDIS_REST_TOKEN;

// --- Apps Script verifier, loaded from the real source with Node stand-ins for Utilities/Properties ---
const props = { API_SIGNING_SECRET: SECRET }, ctx = {
  JSON, Number, Math, Date, String, Object,
  fail_: c => { throw Error(c); }, prop_: k => props[k] || '', lock_: fn => fn(),
  Utilities: { computeHmacSha256Signature: (s, k) => createHmac('sha256', k).update(s).digest(), base64EncodeWebSafe: b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_') },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; }, getProperties: () => ({ ...props }), deleteProperty: k => { delete props[k]; } }) },
};
vm.createContext(ctx); vm.runInContext(readFileSync(new URL('../apps-script/Security.gs', import.meta.url), 'utf8'), ctx);

const e = envelope('quote.calculate', { packageId: 'HC-1', customerType: 'residential' }, undefined, SECRET);
assert.equal(ctx.verifyEnvelope_(e).operation, 'quote.calculate', 'Apps Script accepts the Vercel signature');
assert.throws(() => ctx.verifyEnvelope_(e), /CONFLICT/, 'nonce is single use (replay rejected)');
const t = envelope('health.check', {}, undefined, SECRET); t.body = t.body.replace('health', 'hEalth');
assert.throws(() => ctx.verifyEnvelope_(t), /UNAUTHORIZED/, 'tampered body rejected');
assert.throws(() => ctx.verifyEnvelope_(envelope('health.check', {}, undefined, SECRET, Date.now() - 200000)), /UNAUTHORIZED/, 'stale timestamp rejected');
assert.throws(() => envelope('health.check', {}, undefined, 'short'), /CONFIG/);
console.log('PASS: Vercel envelope matches Apps Script verifyEnvelope_ (signature, replay, tamper, timestamp)');

// --- allowlists match what Apps Script and the customer app actually use ---
const src = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const portal = src('apps-script/CustomerPortal.gs'), pay = src('apps-script/Payments.gs'), sup = src('apps-script/Suppliers.gs');
for (const op of PUBLIC_CHANNELS.customer) assert.ok(portal.includes(`case '${op}'`), 'portal handles ' + op);
for (const op of PUBLIC_CHANNELS.pay) assert.ok(pay.includes(`case '${op}':return {success:true`), 'payHandle_ handles ' + op);
for (const op of PUBLIC_CHANNELS.supplier) assert.ok(sup.includes(`case '${op}':return {success:true`), 'supHandle_ handles ' + op);
const web = src('apps-script/Website.gs');
for (const op of PUBLIC_CHANNELS.site) assert.ok(web.includes(`case '${op}':return {success:true`), 'siteHandle_ handles ' + op);
const siteUsed = new Set([...['website/hc-site.js', 'website/careers.js', 'website/our-work.js', 'customer-app/assets/app.mjs'].map(src).join('\n').matchAll(/'(site\.[A-Za-z.]+)'/g)].map(m => m[1]));
assert.ok(siteUsed.size >= 5, 'website scripts use the site channel');
for (const op of siteUsed) assert.ok(PUBLIC_CHANNELS.site.has(op), 'gateway allows website op ' + op);
for (const op of ['web.events', 'web.apps.cv', 'web.gallery.add']) assert.ok(!Object.values(PUBLIC_CHANNELS).some(s => s.has(op)), 'staff op not public: ' + op);
const used = new Set([...['customer-app/assets/app.mjs', 'customer-app/assets/pay.mjs', 'customer-app/assets/supplier.mjs'].map(src).join('\n').matchAll(/'((?:portal|pay|sup)\.[A-Za-z.]+)'/g)].map(m => m[1]));
for (const op of used) assert.ok(Object.values(PUBLIC_CHANNELS).some(s => s.has(op)), 'gateway allows customer-app op ' + op);
for (const op of ['portal.adminList', 'portal.setCommission', 'pay.summary', 'sup.summary', 'sup.supplier.list']) assert.ok(!Object.values(PUBLIC_CHANNELS).some(s => s.has(op)), 'staff op not public: ' + op);
assert.ok(!STAFF_OPS.has('portal.order'));
console.log('PASS: public gateway allowlists match Apps Script handlers and every op the customer app sends; staff ops excluded');

// --- exec URL validation ---
for (const bad of ['', 'http://script.google.com/macros/s/A/exec', 'https://evil.com/macros/s/A/exec', EXEC + '?x=1', 'https://script.google.com/macros/s/A/dev'])
  assert.equal(gasUrl({ GAS_WEB_APP_URL: bad }), null, bad);
assert.equal(gasUrl({ GAS_WEB_APP_URL: EXEC }).toString(), EXEC);

// --- /api/public ---
const calls = []; let mode = 'redirect';
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url); calls.push({ url: u, opts });
  if (u === EXEC) {
    if (mode === 'redirect') return new Response(null, { status: 302, headers: { location: 'https://script.googleusercontent.com/macros/echo?user_content_key=abc' } });
    if (mode === 'evil') return new Response(null, { status: 302, headers: { location: 'https://evil.example/steal' } });
    if (mode === 'html') return new Response('<html>', { status: 200 });
  }
  if (u.startsWith('https://script.googleusercontent.com/')) return Response.json({ success: true, data: { echoed: JSON.parse(calls.find(c => c.url === EXEC && c.opts.body).opts.body) } });
  throw Error('unexpected fetch ' + u);
};
const { default: pub } = await import('../api/public.mjs');
const post = async (body, headers = {}) => { const r = res(); await pub(req({ body, headers: { origin: ORIGIN, 'content-type': 'application/json', ...headers } }), r); return r; };

let r = await post({ channel: 'customer', operation: 'portal.config', payload: {} });
assert.equal(r.statusCode, 200); assert.deepEqual(r.json().data.echoed, { channel: 'customer', operation: 'portal.config', payload: {} });
assert.equal(calls[0].opts.redirect, 'manual'); assert.equal(r.headers['cache-control'], 'no-store');
r = await post(JSON.stringify({ channel: 'pay', operation: 'pay.view', payload: { token: 't' } }), { 'content-type': 'text/plain;charset=utf-8' });
assert.equal(r.statusCode, 200, 'text/plain body string accepted');
r = await post({ channel: 'customer', operation: 'portal.order' }, { origin: 'https://hovercrm.vercel.app' }); assert.equal(r.statusCode, 200, 'preview origin allowed');
assert.equal((await post({ channel: 'customer', operation: 'portal.config' }, { origin: 'https://evil.example' })).statusCode, 403);
assert.equal((await post({ channel: 'customer', operation: 'portal.config' }, { origin: undefined })).statusCode, 403);
assert.equal((await post({ channel: 'customer', operation: 'portal.adminList' })).statusCode, 400, 'staff op blocked');
assert.equal((await post({ channel: 'staff', operation: 'workspace.list' })).statusCode, 400);
assert.equal((await post({ operation: 'workspace.list', payload: {}, ts: 1 })).statusCode, 400, 'envelope cannot be smuggled through');
assert.equal((await post({ channel: 'customer', operation: 'portal.config', extra: 1 })).statusCode, 400);
assert.equal((await post({ channel: 'customer', operation: 'portal.config', payload: [] })).statusCode, 400);
assert.equal((await post('x'.repeat(4_100_000))).statusCode, 413);
assert.equal((await post({ channel: 'customer', operation: 'portal.config' }, { 'content-type': 'application/x-www-form-urlencoded' })).statusCode, 415);
r = res(); await pub(req({ method: 'GET', headers: { origin: ORIGIN } }), r); assert.equal(r.statusCode, 405);
mode = 'evil'; assert.equal((await post({ channel: 'customer', operation: 'portal.config' })).statusCode, 502, 'redirect off Google refused');
mode = 'html'; assert.equal((await post({ channel: 'customer', operation: 'portal.config' })).statusCode, 502, 'non-JSON upstream refused');
process.env.GAS_WEB_APP_URL = 'https://example.com/exec'; mode = 'redirect';
assert.equal((await post({ channel: 'customer', operation: 'portal.config' })).statusCode, 503, 'bad config');
process.env.GAS_WEB_APP_URL = EXEC;
console.log('PASS: /api/public forwards only allowlisted channel ops, same-origin only, follows the Apps Script redirect to googleusercontent only');

// --- /api/crm (signed) ---
const { default: crm } = await import('../api/crm.mjs');
const crmPost = async (body, headers = {}) => { const r = res(); await crm(req({ body, headers: { origin: ORIGIN, 'content-type': 'application/json', ...headers } }), r); return r; };
assert.equal((await crmPost({ operation: 'workspace.list', payload: {} })).statusCode, 401, 'staff op needs Google identity');
assert.equal((await crmPost({ operation: 'eval.anything', payload: {} })).statusCode, 400, 'unknown op');
assert.equal((await crmPost({ operation: 'health.check', payload: {} })).statusCode, 503, 'rate limiter mandatory');
assert.equal((await crmPost({ operation: 'health.check', payload: {} }, { origin: 'https://evil.example' })).statusCode, 403);
process.env.UPSTASH_REDIS_REST_URL = 'https://redis.test'; process.env.UPSTASH_REDIS_REST_TOKEN = 'tok';
const prevFetch = globalThis.fetch; let count = 0;
globalThis.fetch = async (url, opts) => (String(url) === 'https://redis.test' ? Response.json({ result: ++count }) : prevFetch(url, opts));
calls.length = 0;
r = await crmPost({ operation: 'quote.calculate', payload: { packageId: 'HC-2000-4H-BS', customerType: 'residential' } });
assert.equal(r.statusCode, 200);
const sent = r.json().data.echoed; assert.equal(ctx.verifyEnvelope_(sent).operation, 'quote.calculate', 'Apps Script verifies what /api/crm sends');
assert.ok(!JSON.stringify(r.json()).includes(SECRET), 'secret never echoed');
process.env.API_SIGNING_SECRET = 'short'; assert.equal((await crmPost({ operation: 'health.check', payload: {} })).statusCode, 503);
process.env.API_SIGNING_SECRET = SECRET;
console.log('PASS: /api/crm signs requests Apps Script accepts, needs identity for staff ops and a rate limiter');

// --- /solarmallgh/crm → console redirect, /api/health ---
const { default: consoleFn } = await import('../api/console.mjs');
r = res(); consoleFn(req({ method: 'GET' }), r); assert.equal(r.statusCode, 302); assert.equal(r.headers.location, EXEC);
const { default: health } = await import('../api/health.mjs');
r = res(); await health(req({ method: 'GET', url: '/api/health' }), r);
const h = r.json(); assert.equal(h.data.configured.GAS_WEB_APP_URL, true); assert.equal(h.data.configured.API_SIGNING_SECRET, true);
assert.ok(!r.body.includes(SECRET) && !r.body.includes('AKfyTEST'), 'health shows presence only');
console.log('PASS: /solarmallgh/crm redirects to the Apps Script console; /api/health reveals no values');
