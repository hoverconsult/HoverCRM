#!/usr/bin/env node
// Vercel build for hoverconsult.com. Produces ./public:
//   /                 corporate website, taken unchanged from github.com/hoverconsult/site (SITE_REF branch)
//                     with GitHub Pages absolute URLs moved to APP_BASE_URL, the old "Shop" nav link removed
//                     (SolarMallGH replaces it) and a SolarMallGH nav link added
//   /solarmallgh/     Solar Mall PWA (customer-app/), gateway turned on in config.js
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

// SolarMallGH is the shop, so drop the site's own "Shop" link (shop.html, any ../ depth) from every <nav>.
// shop.html itself stays published for old bookmarks and search results.
export function removeShopNav(html) {
  return html.replace(/<nav\b[^>]*>[\s\S]*?<\/nav>/g, nav => nav.replace(/<a\b[^>]*\bhref="(?:\.\.\/)*shop\.html"[^>]*>\s*Shop\s*<\/a>/g, ''));
}

export function transformSiteFile(rel, text) {
  let out = text.split(OLD_SITE).join(BASE);
  if (rel.endsWith('.html')) out = addSolarMallNav(removeShopNav(out), SOLAR + '/');
  return out;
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
      if (rel === 'solarmallgh' || rel.startsWith('solarmallgh/') || rel.startsWith('api/')) throw Error('Corporate site path collides with a reserved route: ' + rel);
      const src = join(site.dir, rel), dst = join(OUT, rel);
      mkdirSync(dirname(dst), { recursive: true });
      if (['.html', '.xml', '.txt', '.js', '.json', '.webmanifest', '.css'].includes(extname(rel))) writeFileSync(dst, transformSiteFile(rel, readFileSync(src, 'utf8')));
      else cpSync(src, dst);
    }
  } finally { site.cleanup(); }

  const sm = join(OUT, SOLAR.slice(1));
  cpSync(join(ROOT, 'customer-app'), sm, { recursive: true });
  const cfg = readFileSync(join(ROOT, 'customer-app', 'config.js'), 'utf8');
  writeFileSync(join(sm, 'config.js'), cfg + `\n// Added by tools/vercel-build.mjs: on hoverconsult.com requests go through the same-origin gateway.\nwindow.HC_CONFIG.gatewayUrl = '/api/public';\n`);
  writeFileSync(join(sm, 'go.html'), goPage());
  if (!existsSync(join(sm, 'index.html'))) throw Error('customer-app/index.html missing');
  console.log('Built', OUT, '— site + ' + SOLAR + '/');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) build();
