// tools/vercel-build.mjs with a stand-in corporate site: layout, nav link, URL rewrite, gateway config, go.html router.
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os'; import { join } from 'node:path'; import vm from 'node:vm';

const site = mkdtempSync(join(tmpdir(), 'site-'));
mkdirSync(join(site, 'clinic')); mkdirSync(join(site, 'assets'));
writeFileSync(join(site, 'index.html'), '<link rel="canonical" href="https://hoverconsult.github.io/site/"><nav class="m"><a href="tel:1">Call</a></nav><nav id="p"><a href="shop.html">Shop</a><a class="nav-cta" href="book.html">Book</a></nav>');
writeFileSync(join(site, 'clinic', 'index.html'), '<nav class="clinic-nav"><a href="../index.html">Home</a><a class="cta" href="../book.html">Book</a></nav><footer class="f"><a href="../shop.html">Hardware guide and shop</a></footer></body>');
mkdirSync(join(site, 'clinic', 'post'));
writeFileSync(join(site, 'clinic', 'post', 'index.html'), '<nav class="x"><a href="../../index.html">Home</a><a href="../../shop.html">Shop</a></nav><body></body>');
writeFileSync(join(site, 'sitemap.xml'), '<loc>https://hoverconsult.github.io/site/shop.html</loc>');
writeFileSync(join(site, 'assets', 'x.png'), Buffer.from([137, 80, 78, 71, 0, 255]));
writeFileSync(join(site, 'README.md'), 'private notes');
process.env.SITE_DIR = site; process.env.APP_BASE_URL = 'https://hoverconsult.com';
const { build, addSolarMallNav, SECTION_HASH } = await import('../tools/vercel-build.mjs');
build();
const out = new URL('../public/', import.meta.url).pathname, read = p => readFileSync(join(out, p), 'utf8');
assert.match(read('index.html'), /<nav id="p"><a data-solarmallgh href="\/solarmallgh\/">SolarMallGH<\/a><a class="nav-cta"/, 'Shop link removed: SolarMallGH is the shop');
assert.match(read('index.html'), /<nav class="m"><a href="tel:1">Call<\/a><\/nav>/, 'link goes in the nav with the CTA only');
assert.match(read('index.html'), /canonical" href="https:\/\/hoverconsult.com\/"/);
assert.match(read('clinic/index.html'), /SolarMallGH<\/a><a class="cta"/);
assert.equal(read('sitemap.xml'), '<loc>https://hoverconsult.com/solarmallgh/</loc>');
assert.match(read('clinic/index.html'), /<a href="\/solarmallgh\/#\/components">SolarMallGH shop<\/a><p data-hc-legal[^>]*><a href="\/privacy\/">Privacy policy<\/a> · <a href="\/cookies\/">Cookie policy<\/a><\/p><\/footer>/);
assert.match(read('clinic/index.html'), /<script src="\/solarmallgh\/assets\/cookies\.js" defer><\/script><\/body>/);
assert.equal(read('clinic/post/index.html').match(/SolarMallGH/g).length, 1, 'nav without a CTA: Shop becomes SolarMallGH');
assert.doesNotMatch(read('clinic/post/index.html'), /shop\.html/);
for (const slug of ['privacy', 'cookies']) {
  const html = read(slug + '/index.html');
  assert.doesNotMatch(html, /\{\{[A-Z_]+\}\}/, slug + ': every placeholder filled');
  assert.match(html, new RegExp(`<link rel="canonical" href="https://hoverconsult.com/${slug}/">`));
  assert.match(html, /hoverconsult@gmail\.com/); assert.match(html, /\+233 24 435 8113/);
}
assert.match(read('privacy/index.html'), /Act 843/); assert.match(read('privacy/index.html'), /Paystack/);
assert.match(read('cookies/index.html'), /hc:cart/);
assert.ok(existsSync(join(out, 'legal.css')));
assert.deepEqual([...readFileSync(join(out, 'assets/x.png'))], [137, 80, 78, 71, 0, 255], 'binary copied byte for byte');
assert.ok(!existsSync(join(out, 'README.md')));
assert.equal(addSolarMallNav(read('index.html'), '/solarmallgh/'), read('index.html'), 'idempotent');
assert.ok(existsSync(join(out, 'solarmallgh/index.html')) && existsSync(join(out, 'solarmallgh/supplier.html')) && existsSync(join(out, 'solarmallgh/data/packages.json')));
assert.match(read('solarmallgh/config.js'), /window\.HC_CONFIG\.gatewayUrl = '\/api\/public';/);
assert.match(read('solarmallgh/config.js'), /apiUrl: 'https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec'/, 'direct URL kept for large uploads');
assert.doesNotMatch(readFileSync(new URL('../customer-app/config.js', import.meta.url), 'utf8'), /gatewayUrl/, 'GitHub Pages copy unchanged');

// go.html: /solarmallgh/<section>/<rest>?query → app hash route, query kept
const go = read('solarmallgh/go.html').match(/<script>([\s\S]*?)<\/script>/)[1];
const route = (pathname, search = '', hash = '') => { let to; const ctx = { location: { pathname, search, hash, replace: u => { to = u; } }, document: { getElementById: () => ({}) } }; vm.runInNewContext(go, ctx); return to; };
assert.equal(route('/solarmallgh/products', '?ref=HCFRIEND'), '/solarmallgh/?ref=HCFRIEND#/components');
assert.equal(route('/solarmallgh/packages/HC-2000-4H-BS'), '/solarmallgh/#/packages/HC-2000-4H-BS');
assert.equal(route('/solarmallgh/packages/'), '/solarmallgh/#/packages');
assert.equal(route('/solarmallgh/calculator'), '/solarmallgh/#/recommend');
assert.equal(route('/solarmallgh/track'), '/solarmallgh/#/report?tab=track');
assert.equal(route('/solarmallgh/pay/abcTOKEN'), '/solarmallgh/#/pay/abcTOKEN');
assert.equal(route('/solarmallgh/pay', '?reference=T123&trxref=T123'), '/solarmallgh/?reference=T123&trxref=T123#/pay', 'Paystack return query kept');
assert.equal(route('/solarmallgh/supplier', '', '#tok'), '/solarmallgh/supplier.html#tok');
assert.equal(route('/solarmallgh/supplier/tok'), '/solarmallgh/supplier.html#tok');
assert.deepEqual(Object.keys(SECTION_HASH), ['products', 'packages', 'calculator', 'pay', 'track']);

// vercel.json covers every section go.html knows, and never rewrites /api or the site root
const vj = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
const rw = vj.rewrites.map(r => r.source).join(' ');
for (const s of [...Object.keys(SECTION_HASH), 'supplier']) assert.ok(rw.includes(s), 'rewrite for ' + s);
assert.ok(vj.rewrites.every(r => r.source.startsWith('/solarmallgh/')), 'no global catch-all');
assert.ok(vj.redirects.some(r => r.source === '/shop.html' && r.destination === '/solarmallgh/products'), 'old shop page goes to SolarMallGH');
assert.ok(vj.redirects.some(r => r.has?.[0]?.value === 'www.hoverconsult.com' && r.destination.startsWith('https://hoverconsult.com/')));
rmSync(site, { recursive: true, force: true }); rmSync(out, { recursive: true, force: true });
console.log('PASS: Vercel build serves the corporate site at /, Solar Mall at /solarmallgh/ with the gateway on, and maps section paths to app routes');
