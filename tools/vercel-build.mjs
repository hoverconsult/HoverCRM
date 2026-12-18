#!/usr/bin/env node
// Vercel build for hoverconsult.com. Produces ./public:
//   /                 corporate website, taken unchanged from github.com/hoverconsult/site (SITE_REF branch)
//                     with GitHub Pages absolute URLs moved to APP_BASE_URL, the old "Shop" nav link removed
//                     (SolarMallGH replaces it) and a SolarMallGH nav link added
//   /solarmallgh/     Solar Mall PWA (customer-app/), gateway turned on in config.js
//   /privacy/, /cookies/  policy pages from legal/ (footer links and the cookie notice are added to every site page)
//   /solarmallgh/go.html  path → hash router for /solarmallgh/products, /packages, /calculator, /pay, /track, /supplier
//   /site-addons/     hc-site.css + hc-site.js (website/), added to every corporate page: audit fixes, form copies and
//                     activity for the staff console (Website.gs), Jobs delivered photos
//   /careers/, /our-work/, /branches/  pages from website/*.body.html in website/_layout.html; the home page also gets
//                     "Jobs delivered" and "Our branches" sections, and every footer links the three pages
// Nothing here changes either source folder; GitHub Pages keeps serving them as before.
// Local use: SITE_DIR=/path/to/site/checkout node tools/vercel-build.mjs
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, extname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'public');
const BASE = (process.env.APP_BASE_URL || 'https://hoverconsult.com').replace(/\/+$/, '') + '/';
const SOLAR = (process.env.SOLARMALL_BASE_PATH || '/solarmallgh').replace(/\/+$/, '');
const OLD_SITE = 'https://hoverconsult.github.io/site/';
if (SOLAR !== '/solarmallgh') throw Error('SOLARMALL_BASE_PATH must stay /solarmallgh: vercel.json routes are written for it');

export const SECTION_HASH = { products: '#/components', packages: '#/packages', calculator: '#/recommend', pay: '#/pay', track: '#/report?tab=track' };

// Insert the SolarMallGH link just before the page's call-to-action link in its main <nav>.
export function addSolarMallNav(html, href) {
  if (html.includes('data-solarmallgh')) return html;
  return html.replace(/(<nav\b[^>]*>(?:(?!<\/nav>)[\s\S])*?)(<a class="(?:nav-cta|cta)")/, `$1<a data-solarmallgh href="${href}">SolarMallGH</a>$2`);
}

// SolarMallGH is the shop, so drop the site's own "Shop" link (shop.html, any ../ depth) from every <nav>.
// shop.html itself stays published for old bookmarks and search results.
export function removeShopNav(html) {
  return html.replace(/<nav\b[^>]*>[\s\S]*?<\/nav>/g, nav => nav.replace(/<a\b[^>]*\bhref="(?:\.\.\/)*shop\.html"[^>]*>\s*Shop\s*<\/a>/g, ''));
}

export function transformSiteFile(rel, text, extras = {}) {
  let out = text.split(OLD_SITE).join(BASE);
  if (rel.endsWith('.html')) {
    out = addSolarMallNav(removeShopNav(out), SOLAR + '/');
    if (!rel.startsWith('flyers/')) out = addFooterLinks(addSiteAddons(fixRequiredLabels(out)));
    if (rel === 'index.html') out = addHomeSections(out, extras);
  }
  if (rel === 'sitemap.xml') out = addSitemapUrls(out);
  return out;
}

/* ---------- website additions (website/) ---------- */
export const NEW_PAGES = [
  { slug: 'careers', title: 'Careers', nav: 'NAV_CAREERS', eyebrow: 'Careers at Hover Consult', heading: 'Build a career in reliable power.',
    lead: 'Engineering, installation, technical support and sales roles, internships and national service placements across Accra, Kumasi and Tamale.',
    description: 'Jobs, internships and national service placements at Hover Consult, Ghana: solar installation, electrical engineering, technical support and sales. Apply online with your CV.',
    actions: '<div class="hero-actions"><a class="btn primary" href="#openings">See open positions</a><a class="btn outline" href="#apply">Send your CV</a></div>', scripts: ['/site-addons/careers.js'] },
  { slug: 'our-work', title: 'Our work', nav: 'NAV_OUR_WORK', eyebrow: 'Jobs delivered', heading: 'Our work across Ghana.',
    lead: 'Completed solar, battery, backup and motor-control installations by Hover Consult, and the latest from our social channels.',
    description: 'Completed solar, battery backup and VFD installations by Hover Consult in Ghana: project photos and our latest Facebook and LinkedIn posts.',
    actions: '<div class="hero-actions"><a class="btn primary" href="/book-consultation.html">Book a consultation</a><a class="btn outline" href="#social">Follow us</a></div>', scripts: ['/site-addons/our-work.js'] },
  { slug: 'branches', title: 'Our branches', nav: '', eyebrow: 'Offices', heading: 'Our branches in Accra, Kumasi and Tamale.',
    lead: 'Talk to the office nearest your project. Head office is in Adenta, Accra.',
    description: 'Hover Consult offices: head office in Adenta, Accra, and branches in Kumasi and Tamale. Phone, WhatsApp and directions.',
    actions: '', scripts: [] },
];
const TBU = /\[TO BE UPDATED\]/i;
export const isSet = v => typeof v === 'string' && v.trim() !== '' && !TBU.test(v);
const escHtml = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const telHref = p => 'tel:+' + String(p).replace(/\D/g, '').replace(/^0/, '233');

// Values still marked [TO BE UPDATED] are never shown; the card points to head office instead.
export function branchCards(data, headingLevel = 'h3') {
  const cards = data.branches.map((b, i) => {
    const rows = [];
    rows.push(['Address', isSet(b.address) ? escHtml(b.address) : escHtml(b.area) + '<br><span class="hc-note">Call head office for directions</span>']);
    if (isSet(b.gps)) rows.push(['GhanaPost GPS', escHtml(b.gps)]);
    rows.push(['Phone', isSet(b.phone) ? `<a href="${telHref(b.phone)}">${escHtml(b.phone)}</a>` : `<a href="${telHref(data.headOfficePhone)}">${escHtml(data.headOfficePhone)}</a> <span class="hc-note">(head office)</span>`]);
    if (isSet(b.email)) rows.push(['Email', `<a href="mailto:${escHtml(b.email)}">${escHtml(b.email)}</a>`]);
    if (isSet(b.hours)) rows.push(['Hours', escHtml(b.hours)]);
    if (isSet(b.serves)) rows.push(['Covers', escHtml(b.serves)]);
    const acts = [`<a href="https://www.google.com/maps/search/?api=1&amp;query=${encodeURIComponent(isSet(b.address) ? b.address + ', ' + b.city + ', Ghana' : b.mapQuery)}" target="_blank" rel="noopener noreferrer">${isSet(b.address) ? 'Directions' : 'View area on map'} ↗</a>`];
    if (isSet(b.phone)) acts.push(`<a href="${telHref(b.phone)}">Call</a>`);
    if (isSet(b.whatsapp)) acts.push(`<a href="https://wa.me/${escHtml(String(b.whatsapp).replace(/\D/g, ''))}" target="_blank" rel="noopener noreferrer">WhatsApp</a>`);
    return `<article class="hc-branch${i === 0 ? ' hq' : ''}" id="branch-${escHtml(b.id)}"><span class="tag">${escHtml(b.label)}</span><${headingLevel}>${escHtml(b.city)}</${headingLevel}><dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl><div class="acts">${acts.join('')}</div></article>`;
  });
  return `<div class="hc-branches">${cards.join('')}</div>`;
}
export function branchWarnings(data) {
  const out = [];
  for (const b of data.branches) for (const k of ['address', 'gps', 'phone', 'hours']) if (!isSet(b[k])) out.push(`${b.city} ${k}`);
  return out;
}
// Illustrative tiles until staff publish real project photos from the console (Website & careers > Jobs delivered).
export const SAMPLE_PHOTOS = [
  ['installation.jpg', 'Ground-mounted solar array'], ['technical-support.jpg', 'Solar generation at sunset'], ['solar-panels.jpg', 'Solar array'],
  ['protection.jpg', 'Inverter and DC surge protection'], ['engineering.jpg', 'Large-scale solar layout'], ['solar-pump.jpg', 'Solar water pumping'],
];
export function sampleTiles(n = SAMPLE_PHOTOS.length) {
  return SAMPLE_PHOTOS.slice(0, n).map(([f, t]) => `<figure class="hc-tile sample"><img src="/assets/panels/${f}" alt="${escHtml(t)} (illustrative photo)" loading="lazy"><figcaption><b>${escHtml(t)}</b><small>Illustrative photo · project photos coming soon</small></figcaption><button type="button" aria-label="Enlarge photo: ${escHtml(t)}"></button></figure>`).join('');
}
export function addSiteAddons(html) {
  if (html.includes('/site-addons/hc-site.css')) return html;
  return html.replace(/<\/head>/i, '<link rel="stylesheet" href="/site-addons/hc-site.css"></head>').replace(/<\/body>(?![\s\S]*<\/body>)/i, '<script src="/site-addons/hc-site.js" defer></script></body>');
}
// "Full name <span aria-hidden="true">*</span>" became two grid rows; keep the label text and marker on one line.
export function fixRequiredLabels(html) {
  return html.replace(/<label>([^<]+?)\s*<span aria-hidden="true">\*<\/span>/g, '<label><span class="hc-lbl">$1<span class="req" aria-hidden="true">*</span></span>')
    .replace(/<label>([^<]+?)\s*<span class="optional">([^<]*)<\/span>/g, '<label><span class="hc-lbl">$1<span class="optional">$2</span></span>');
}
const FOOTER_LINKS = '<a href="/our-work/">Our work</a><a href="/careers/">Careers</a><a href="/branches/">Branches</a>';
export function addFooterLinks(html) {
  if (html.includes('data-hc-footer')) return html;
  return html.replace(/<footer\b[^>]*>[\s\S]*?<\/footer>/, f0 => {
    let f = f0;
    f = f.replace(/>Hardware guide and shop</g, '>SolarMallGH shop<');
    if (/<strong>Explore<\/strong>/.test(f)) return f.replace('<strong>Explore</strong>', '<strong data-hc-footer>Explore</strong>' + FOOTER_LINKS);
    return f.replace(/<\/footer>$/, '<span data-hc-footer>' + FOOTER_LINKS + '</span></footer>');
  });
}
export function addHomeSections(html, { branchesData } = {}) {
  if (html.includes('id="our-work"')) return html;
  let out = html.replace(/(<a data-solarmallgh )/, '<a href="/our-work/">Our Work</a>$1');
  const work = `<section class="hc-section alt" id="our-work" aria-labelledby="workTitle"><div class="container"><div class="hc-work-head"><div><p class="eyebrow ink">Jobs delivered</p><h2 id="workTitle">Recent installations.</h2></div><a class="btn dark" href="/our-work/">See all our work</a></div><p class="hc-note" data-hc-gallery-note>Project photos are being added. The images below are illustrative.</p><div class="hc-gallery" data-hc-gallery="6">${sampleTiles(6)}</div></div></section>`;
  const branches = branchesData ? `<section class="hc-section hc-branches-section" id="branches" aria-labelledby="branchesTitle"><div class="container"><p class="eyebrow ink">Our branches</p><h2 id="branchesTitle">Accra, Kumasi and Tamale.</h2><p class="hc-intro">Head office in Adenta, Accra, with branch offices serving the middle and northern belts.</p>${branchCards(branchesData)}<p class="hc-note" style="margin-top:1rem"><a href="/branches/">All office details →</a></p></div></section>` : '';
  // Before the technical-review form, so it stays the last thing on the page.
  if (/<section class="request-section"/.test(out)) return out.replace(/<section class="request-section"/, work + branches + '<section class="request-section"');
  return out.replace(/<\/main>/, work + branches + '</main>');
}
export function addSitemapUrls(xml) {
  if (!/<\/urlset>/.test(xml) || xml.includes(BASE + 'careers/')) return xml;
  return xml.replace(/<\/urlset>/, NEW_PAGES.map(p => `<url><loc>${BASE}${p.slug}/</loc></url>`).join('') + '</urlset>');
}
export function sitePage(page, layout, body, scripts, year = new Date().getFullYear()) {
  const v = { TITLE: page.title, DESCRIPTION: page.description, SLUG: page.slug, BASE, EYEBROW: page.eyebrow, HEADING: page.heading, LEAD: page.lead,
    HERO_ACTIONS: page.actions, BODY: body, YEAR: String(year), NAV_CAREERS: '', NAV_OUR_WORK: '',
    SCRIPTS: scripts.map(s => `<script src="${s}" defer></script>`).join('') };
  if (page.nav) v[page.nav] = ' aria-current="page"';
  return layout.replace(/\{\{([A-Z_]+)\}\}/g, (m, k) => (k in v ? v[k] : m));
}

// /privacy/ and /cookies/ from legal/*.body.html in the shared layout.
export const LEGAL_PAGES = [
  { slug: 'privacy', title: 'Privacy policy', description: 'How Hover Consult and SolarMallGH collect, use and protect your personal data under Ghana\'s Data Protection Act, 2012 (Act 843).' },
  { slug: 'cookies', title: 'Cookie policy', description: 'The cookies and browser storage hoverconsult.com and SolarMallGH use, and how to control them.' },
];
export const LEGAL_EFFECTIVE = '16 December 2026';
export function legalPage(page, layout, body, year = new Date().getFullYear()) {
  const v = { TITLE: page.title, DESCRIPTION: page.description, SLUG: page.slug, EFFECTIVE: LEGAL_EFFECTIVE, YEAR: String(year), BODY: body,
    NAV_PRIVACY: page.slug === 'privacy' ? ' aria-current="page"' : '', NAV_COOKIES: page.slug === 'cookies' ? ' aria-current="page"' : '' };
  return layout.replace(/\{\{([A-Z_]+)\}\}/g, (m, k) => (k in v ? v[k] : m));
}

function getSite() {
  if (process.env.SITE_DIR) return { dir: process.env.SITE_DIR, cleanup: () => {} };
  const dir = mkdtempSync(join(tmpdir(), 'hc-site-'));
  const repo = process.env.SITE_REPO_URL || 'https://github.com/hoverconsult/site.git';
  const ref = process.env.SITE_REF || 'main';
  execFileSync('git', ['clone', '--depth', '1', '--branch', ref, repo, dir], { stdio: 'inherit' });
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

function walk(dir, base = dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === '.git' || name === '.github' || name === 'node_modules') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, base, out); else out.push(relative(base, p));
  }
  return out;
}

function goPage() {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>SolarMallGH</title>
<meta name="viewport" content="width=device-width, initial-scale=1"></head><body>
<p>Opening SolarMallGH… <a id="go" href="${SOLAR}/">Continue</a></p>
<script>
(function () {
  var base = ${JSON.stringify(SOLAR)}, map = ${JSON.stringify(SECTION_HASH)};
  var parts = location.pathname.slice(base.length).split('/').filter(Boolean), section = parts[0] || '', rest = parts.slice(1).join('/');
  var target;
  if (section === 'supplier') target = base + '/supplier.html' + location.search + (rest ? '#' + rest : location.hash);
  else if (map[section]) {
    var hash = map[section];
    if ((section === 'packages' || section === 'pay') && rest) hash += '/' + rest;
    target = base + '/' + location.search + (location.hash && location.hash.length > 1 ? location.hash : hash);
  } else target = base + '/' + location.search;
  document.getElementById('go').href = target;
  location.replace(target);
})();
</script></body></html>
`;
}

export function build() {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const site = getSite();
  try {
    const branchesData = JSON.parse(readFileSync(join(ROOT, 'website', 'branches.json'), 'utf8'));
    const missing = branchWarnings(branchesData);
    if (missing.length) console.warn('website/branches.json still [TO BE UPDATED] (hidden on the site): ' + missing.join(', '));
    const files = walk(site.dir).filter(f => f !== 'README.md' && f !== 'CNAME');
    if (!files.includes('index.html')) throw Error('Corporate site checkout has no index.html');
    for (const rel of files) {
      if (rel === 'solarmallgh' || rel.startsWith('solarmallgh/') || rel.startsWith('api/') || rel.startsWith('site-addons/') || /^(privacy|cookies|careers|our-work|branches)(\/|\.html$)/.test(rel) || rel === 'legal.css') throw Error('Corporate site path collides with a reserved route: ' + rel);
      const src = join(site.dir, rel), dst = join(OUT, rel);
      mkdirSync(dirname(dst), { recursive: true });
      if (['.html', '.xml', '.txt', '.js', '.json', '.webmanifest', '.css'].includes(extname(rel))) writeFileSync(dst, transformSiteFile(rel, readFileSync(src, 'utf8'), { branchesData }));
      else cpSync(src, dst);
    }
  } finally { site.cleanup(); }

  const layout = readFileSync(join(ROOT, 'legal', '_layout.html'), 'utf8');
  for (const page of LEGAL_PAGES) {
    mkdirSync(join(OUT, page.slug), { recursive: true });
    writeFileSync(join(OUT, page.slug, 'index.html'), legalPage(page, layout, readFileSync(join(ROOT, 'legal', page.slug + '.body.html'), 'utf8')));
  }
  cpSync(join(ROOT, 'legal', 'legal.css'), join(OUT, 'legal.css'));

  const W = join(ROOT, 'website'), addons = join(OUT, 'site-addons');
  mkdirSync(addons, { recursive: true });
  for (const f of ['hc-site.css', 'hc-site.js', 'careers.js', 'our-work.js']) cpSync(join(W, f), join(addons, f));
  const siteLayout = readFileSync(join(W, '_layout.html'), 'utf8'), branches = JSON.parse(readFileSync(join(W, 'branches.json'), 'utf8'));
  for (const page of NEW_PAGES) {
    let body = readFileSync(join(W, page.slug + '.body.html'), 'utf8').replace('{{SAMPLE_TILES}}', sampleTiles()).replace('{{BRANCH_CARDS}}', branchCards(branches));
    mkdirSync(join(OUT, page.slug), { recursive: true });
    writeFileSync(join(OUT, page.slug, 'index.html'), fixRequiredLabels(sitePage(page, siteLayout, body, page.scripts)));
  }

  const sm = join(OUT, SOLAR.slice(1));
  cpSync(join(ROOT, 'customer-app'), sm, { recursive: true });
  const cfg = readFileSync(join(ROOT, 'customer-app', 'config.js'), 'utf8');
  writeFileSync(join(sm, 'config.js'), cfg + `\n// Added by tools/vercel-build.mjs: on hoverconsult.com requests go through the same-origin gateway.\nwindow.HC_CONFIG.gatewayUrl = '/api/public';\n`);
  writeFileSync(join(sm, 'go.html'), goPage());
  if (!existsSync(join(sm, 'index.html'))) throw Error('customer-app/index.html missing');
  console.log('Built', OUT, '— site + ' + SOLAR + '/');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) build();
