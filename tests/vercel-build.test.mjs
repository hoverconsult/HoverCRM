// tools/vercel-build.mjs with a stand-in corporate site: layout, nav link, URL rewrite, gateway config, go.html router.
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os'; import { join } from 'node:path'; import vm from 'node:vm';

const site = mkdtempSync(join(tmpdir(), 'site-'));
mkdirSync(join(site, 'clinic')); mkdirSync(join(site, 'assets'));
writeFileSync(join(site, 'index.html'), '<link rel="canonical" href="https://hoverconsult.github.io/site/"><nav class="m"><a href="tel:1">Call</a></nav><nav id="p"><a href="shop.html">Shop</a><a class="nav-cta" href="book.html">Book</a></nav>');
writeFileSync(join(site, 'clinic', 'index.html'), '<nav class="clinic-nav"><a href="../index.html">Home</a><a href="../shop.html">Shop</a><a class="cta" href="../book.html">Book</a></nav><p><a href="../shop.html">Shop</a> outside nav</p>');
writeFileSync(join(site, 'sitemap.xml'), '<loc>https://hoverconsult.github.io/site/shop.html</loc>');
writeFileSync(join(site, 'assets', 'x.png'), Buffer.from([137, 80, 78, 71, 0, 255]));
writeFileSync(join(site, 'README.md'), 'private notes');
process.env.SITE_DIR = site; process.env.APP_BASE_URL = 'https://hoverconsult.com';
const { build, addSolarMallNav, removeShopNav, SECTION_HASH, fixRequiredLabels, addFooterLinks, addSiteAddons, branchCards, branchWarnings, addSitemapUrls, transformSiteFile } = await import('../tools/vercel-build.mjs');
build();
const out = new URL('../public/', import.meta.url).pathname, read = p => readFileSync(join(out, p), 'utf8');
assert.match(read('index.html'), /<nav id="p"><a href="\/our-work\/">Our Work<\/a><a data-solarmallgh href="\/solarmallgh\/">SolarMallGH<\/a><a class="nav-cta"/, 'Shop replaced by SolarMallGH');
assert.match(read('index.html'), /<nav class="m"><a href="tel:1">Call<\/a><\/nav>/, 'link goes in the nav with the CTA only');
assert.match(read('index.html'), /canonical" href="https:\/\/hoverconsult.com\/"/);
assert.match(read('clinic/index.html'), /<a href="..\/index.html">Home<\/a><a data-solarmallgh href="\/solarmallgh\/">SolarMallGH<\/a><a class="cta"/);
assert.match(read('clinic/index.html'), /<p><a href="..\/shop.html">Shop<\/a> outside nav/, 'only nav links are removed');
assert.equal(removeShopNav('<nav><a href="../../shop.html">Shop</a><a href="shop.html" aria-current="page">Shop</a><a href="shop.html#x">Shop deals</a></nav>'), '<nav><a href="shop.html#x">Shop deals</a></nav>', 'every depth and aria-current variant');
assert.equal(read('sitemap.xml'), '<loc>https://hoverconsult.com/shop.html</loc>');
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

// Website additions: new pages, addons on every page, label/footer fixes, branch placeholders never published
for (const p of ['careers', 'our-work', 'branches']) { const h = read(p + '/index.html'); assert.match(h, /\/site-addons\/hc-site\.js/); assert.match(h, new RegExp('canonical" href="https://hoverconsult.com/' + p + '/"')); assert.doesNotMatch(h, /\{\{[A-Z_]+\}\}/, p + ' fully rendered'); assert.doesNotMatch(h, /TO BE UPDATED/); }
assert.match(read('careers/index.html'), /aria-current="page">Careers/);
for (const f of ['hc-site.css', 'hc-site.js', 'careers.js', 'our-work.js']) assert.ok(existsSync(join(out, 'site-addons', f)), f);
assert.equal(fixRequiredLabels('<label>Full name <span aria-hidden="true">*</span><input></label>'), '<label><span class="hc-lbl">Full name<span class="req" aria-hidden="true">*</span></span><input></label>');
assert.equal(fixRequiredLabels('<label>Site <span class="optional">Optional</span><select>'), '<label><span class="hc-lbl">Site<span class="optional">Optional</span></span><select>');
assert.equal(addFooterLinks('<footer><div><strong>Explore</strong><a href="shop.html">Hardware guide and shop</a></div></footer>'), '<footer><div><strong data-hc-footer>Explore</strong><a href="/our-work/">Our work</a><a href="/careers/">Careers</a><a href="/branches/">Branches</a><a href="shop.html">SolarMallGH shop</a></div></footer>');
assert.match(addFooterLinks('<footer class="clinic-footer"><span>©</span></footer>'), /<span data-hc-footer><a href="\/our-work\/">/);
const once = addSiteAddons('<head></head><body><script>"</body>"</script></body>'); assert.equal(addSiteAddons(once), once, 'idempotent'); assert.match(once, /<script src="\/site-addons\/hc-site\.js" defer><\/script><\/body>$/, 'before the last </body>');
assert.doesNotMatch(transformSiteFile('flyers/quote-500w.html', '<head></head><body></body>'), /site-addons/, 'printable flyers left alone');
assert.match(addSitemapUrls('<urlset><url><loc>x</loc></url></urlset>'), /<loc>https:\/\/hoverconsult\.com\/careers\/<\/loc><\/url><url><loc>https:\/\/hoverconsult\.com\/our-work\/<\/loc>/);
const demo = { headOfficePhone: '+233 24 435 8113', branches: [{ id: 'k', city: 'Kumasi', label: 'Branch', area: 'Kumasi', address: '[TO BE UPDATED]', gps: '', phone: '[TO BE UPDATED]', mapQuery: 'Kumasi, Ghana' }, { id: 't', city: 'Tamale <x>', label: 'Branch', area: 'Tamale', address: '12 Main St', gps: 'NT-001-0001', phone: '0201234567', whatsapp: '233201234567', hours: 'Mon–Fri 8–5' }] };
const cards = branchCards(demo);
assert.doesNotMatch(cards, /TO BE UPDATED/); assert.match(cards, /Call head office for directions/); assert.match(cards, /href="tel:\+233201234567"/); assert.match(cards, /Tamale &lt;x&gt;/); assert.match(cards, /NT-001-0001/);
assert.deepEqual(branchWarnings(demo), ['Kumasi address', 'Kumasi gps', 'Kumasi phone', 'Kumasi hours']);
const real = JSON.parse(readFileSync(new URL('../website/branches.json', import.meta.url), 'utf8'));
assert.deepEqual(real.branches.map(b => b.city), ['Accra', 'Kumasi', 'Tamale']);
for (const b of real.branches) assert.ok(!/\d{3}/.test(b.phone) || b.phone === '+233 24 435 8113', 'only the published head-office number is used until real branch numbers are supplied');
rmSync(site, { recursive: true, force: true }); rmSync(out, { recursive: true, force: true });
console.log('PASS: Vercel build serves the corporate site at /, Solar Mall at /solarmallgh/ with the gateway on, and maps section paths to app routes');
