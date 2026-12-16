#!/usr/bin/env node
// Vercel build for hoverconsult.com. Produces ./public:
//   /                 corporate website, taken unchanged from github.com/hoverconsult/site (SITE_REF branch)
//                     with GitHub Pages absolute URLs moved to APP_BASE_URL, a SolarMallGH nav link added and the old Shop link removed
//   /solarmallgh/     Solar Mall PWA (customer-app/), gateway turned on in config.js
//   /privacy/, /cookies/  policy pages from legal/ (footer links and the cookie notice are added to every site page)
//   /solarmallgh/go.html  path → hash router for /solarmallgh/products, /packages, /calculator, /pay, /track, /supplier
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

// SolarMallGH is the shop: the old "Shop" nav link goes (or becomes the SolarMallGH link on pages without a CTA),
// and any other link to shop.html points at the SolarMallGH component list. /shop.html itself redirects (vercel.json).
const SHOP_HREF = /href="(?:\.\.\/)*\/?shop\.html(?:#[^"]*)?"/;
export function replaceShop(html, solar) {
  const navShop = /<a href="(?:\.\.\/)*\/?shop\.html"(?: aria-current="page")?>Shop<\/a>/g;
  let first = !html.includes('data-solarmallgh');
  let out = html.replace(navShop, () => { if (!first) return ''; first = false; return `<a data-solarmallgh href="${solar}">SolarMallGH</a>`; });
  out = out.replace(/>Hardware guide and shop</g, '>SolarMallGH shop<');
  while (SHOP_HREF.test(out)) out = out.replace(SHOP_HREF, `href="${solar}#/components"`);
  return out;
}

// Privacy / cookie policy links at the end of every footer, and the shared cookie notice on every page.
export function addLegal(html, solar) {
  let out = html;
  if (!out.includes('data-hc-legal')) {
    const links = '<a href="/privacy/">Privacy policy</a> · <a href="/cookies/">Cookie policy</a>';
    const base = /(<div class="container footer-base">(?:(?!<\/div>)[\s\S])*?)(<\/div><\/footer>)/;
    const i = out.lastIndexOf('</footer>');
    if (base.test(out)) out = out.replace(base, `$1<span data-hc-legal>${links}</span>$2`);
    else if (i >= 0) out = out.slice(0, i) + '<p data-hc-legal style="flex-basis:100%;width:100%;grid-column:1/-1;margin:14px 0 0;font-size:.9em;text-align:center"><a href="/privacy/">Privacy policy</a> · <a href="/cookies/">Cookie policy</a></p>' + out.slice(i);
  }
  if (!out.includes('assets/cookies.js') && out.includes('</body>')) out = out.replace('</body>', `<script src="${solar}/assets/cookies.js" defer></script></body>`);
  return out;
}

export function transformSiteFile(rel, text) {
  let out = text.split(OLD_SITE).join(BASE);
  if (rel.endsWith('.html')) out = addLegal(replaceShop(addSolarMallNav(out, SOLAR + '/'), SOLAR + '/'), SOLAR);
  if (rel === 'sitemap.xml') out = out.split(BASE + 'shop.html').join(BASE + SOLAR.slice(1) + '/');
  return out;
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
    const files = walk(site.dir).filter(f => f !== 'README.md' && f !== 'CNAME');
    if (!files.includes('index.html')) throw Error('Corporate site checkout has no index.html');
    for (const rel of files) {
      if (rel === 'solarmallgh' || rel.startsWith('solarmallgh/') || rel.startsWith('api/') || /^(privacy|cookies)(\/|\.html$)/.test(rel) || rel === 'legal.css') throw Error('Corporate site path collides with a reserved route: ' + rel);
      const src = join(site.dir, rel), dst = join(OUT, rel);
      mkdirSync(dirname(dst), { recursive: true });
      if (['.html', '.xml', '.txt', '.js', '.json', '.webmanifest', '.css'].includes(extname(rel))) writeFileSync(dst, transformSiteFile(rel, readFileSync(src, 'utf8')));
      else cpSync(src, dst);
    }
  } finally { site.cleanup(); }

  const layout = readFileSync(join(ROOT, 'legal', '_layout.html'), 'utf8');
  for (const page of LEGAL_PAGES) {
    mkdirSync(join(OUT, page.slug), { recursive: true });
    writeFileSync(join(OUT, page.slug, 'index.html'), legalPage(page, layout, readFileSync(join(ROOT, 'legal', page.slug + '.body.html'), 'utf8')));
  }
  cpSync(join(ROOT, 'legal', 'legal.css'), join(OUT, 'legal.css'));

  const sm = join(OUT, SOLAR.slice(1));
  cpSync(join(ROOT, 'customer-app'), sm, { recursive: true });
  const cfg = readFileSync(join(ROOT, 'customer-app', 'config.js'), 'utf8');
  writeFileSync(join(sm, 'config.js'), cfg + `\n// Added by tools/vercel-build.mjs: on hoverconsult.com requests go through the same-origin gateway.\nwindow.HC_CONFIG.gatewayUrl = '/api/public';\n`);
  writeFileSync(join(sm, 'go.html'), goPage());
  if (!existsSync(join(sm, 'index.html'))) throw Error('customer-app/index.html missing');
  console.log('Built', OUT, '— site + ' + SOLAR + '/');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) build();
