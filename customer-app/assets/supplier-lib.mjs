// Pure helpers for the supplier portal: money parsing, CSV and XLSX reading, and turning a bulk
// price list into rows the server accepts. No network, no DOM, so they run in Node tests too.

export const CATEGORIES = ['INVERTER', 'BATTERY', 'PANEL', 'MOUNTING', 'CABLE', 'PROTECTION', 'CHARGE_CONTROLLER', 'ACCESSORY', 'OTHER'];
export const CATEGORY_LABEL = { INVERTER: 'Inverter', BATTERY: 'Battery', PANEL: 'Solar panel', MOUNTING: 'Mounting / racking', CABLE: 'Cable', PROTECTION: 'Protection (breakers, SPD, fuses)', CHARGE_CONTROLLER: 'Charge controller', ACCESSORY: 'Accessory', OTHER: 'Other' };
export const STOCK = ['IN_STOCK', 'LOW_STOCK', 'OUT_OF_STOCK', 'ON_ORDER'];
export const STOCK_LABEL = { IN_STOCK: 'In stock', LOW_STOCK: 'Low stock', OUT_OF_STOCK: 'Out of stock', ON_ORDER: 'On order' };

// Column order of the bulk template (xlsx "Items" sheet and the CSV). Headers are matched loosely.
export const TEMPLATE_COLUMNS = [
  ['supplierSku', 'Your item code'], ['name', 'Item name'], ['category', 'Category'], ['brand', 'Brand'], ['model', 'Model'],
  ['hoverSku', 'Matches Hover item (code)'], ['unit', 'Unit'], ['price', 'Price to Hover Consult (GHS per unit)'], ['moq', 'Minimum order quantity'],
  ['stockStatus', 'Stock status'], ['stockQty', 'Quantity in stock'], ['leadDays', 'Lead time (days)'], ['warrantyMonths', 'Warranty (months)'],
  ['replenishOn', 'Restock date (YYYY-MM-DD)'], ['priceValidUntil', 'Price valid until (YYYY-MM-DD)'], ['specs', 'Key specs'], ['notes', 'Notes'],
];

// "1,250.50" / "GH¢ 1250" -> pesewas (integer). null when not a positive amount with at most 2 decimals.
export function ghsToPesewas(text) {
  if (typeof text === 'number') text = String(Math.round(text * 100) / 100);
  const s = String(text ?? '').replace(/[,\s]/g, '').replace(/^GH[S¢₵]?/i, '').replace(/^₵/, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [w, f = ''] = s.split('.');
  const n = Number(w) * 100 + Number((f + '00').slice(0, 2));
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}
export const pesewasToGhs = p => (p == null || p === '' ? '' : (Number(p) / 100).toFixed(2));

const norm = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
export function pickCategory(v) {
  const n = norm(v); if (!n) return '';
  for (const c of CATEGORIES) if (norm(c) === n || norm(CATEGORY_LABEL[c]) === n) return c;
  const loose = { panel: 'PANEL', panels: 'PANEL', solarpanels: 'PANEL', pv: 'PANEL', module: 'PANEL', inverters: 'INVERTER', batteries: 'BATTERY', cables: 'CABLE', breaker: 'PROTECTION', breakers: 'PROTECTION', protection: 'PROTECTION', mounting: 'MOUNTING', racking: 'MOUNTING', controller: 'CHARGE_CONTROLLER', mppt: 'CHARGE_CONTROLLER', accessories: 'ACCESSORY' };
  return loose[n] || '';
}
export function pickStock(v) {
  const n = norm(v); if (!n) return '';
  for (const c of STOCK) if (norm(c) === n || norm(STOCK_LABEL[c]) === n) return c;
  return { available: 'IN_STOCK', yes: 'IN_STOCK', low: 'LOW_STOCK', out: 'OUT_OF_STOCK', no: 'OUT_OF_STOCK', none: 'OUT_OF_STOCK', onorder: 'ON_ORDER', ordered: 'ON_ORDER', incoming: 'ON_ORDER' }[n] || '';
}
// Excel stores dates as serial day numbers (1900 system). Accept those, ISO dates and dd/mm/yyyy.
export function toIsoDate(v) {
  if (v === '' || v == null) return '';
  if (typeof v === 'number' || /^\d{5}(\.\d+)?$/.test(String(v))) { const d = new Date(Date.UTC(1899, 11, 30) + Math.round(Number(v)) * 86400000); return d.toISOString().slice(0, 10); }
  const s = String(v).trim();
  const ok = (y, mo, d) => { const iso = `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`, t = new Date(iso + 'T00:00:00Z'); return !isNaN(t) && t.toISOString().slice(0, 10) === iso ? iso : null; };
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(T|$|\s)/); if (m) return ok(m[1], m[2], m[3]);
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/); if (m) return ok(m[3], m[2], m[1]); // Ghana writes day first
  return null;
}
const intOrBlank = (v, min, max) => { if (v === '' || v == null) return ''; const n = Number(String(v).replace(/,/g, '')); return Number.isInteger(n) && n >= min && n <= max ? n : null; };

/* ---------- CSV ---------- */
export function parseCsv(text) {
  text = String(text).replace(/^﻿/, '');
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"') q = true; else if (c === ',' || c === ';' || c === '\t') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(v => String(v).trim() !== ''));
}
const csvCell = v => { const s = String(v ?? ''); return /[",\n\r;]/.test(s) || /^[=+@-]/.test(s) ? '"' + (/^[=+@-]/.test(s) ? "'" : '') + s.replace(/"/g, '""') + '"' : s; };
export const toCsv = rows => rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
export const templateCsv = () => toCsv([TEMPLATE_COLUMNS.map(c => c[1])]);

/* ---------- XLSX (zip + XML, read only) ---------- */
async function inflateRaw(bytes) {
  const ds = new DecompressionStream('deflate-raw');
  const out = new Response(new Blob([bytes]).stream().pipeThrough(ds));
  return new Uint8Array(await out.arrayBuffer());
}
async function unzip(buf) {
  const b = new Uint8Array(buf), dv = new DataView(b.buffer, b.byteOffset, b.byteLength), files = new Map();
  let eocd = -1; for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw Error('NOT_ZIP');
  const count = dv.getUint16(eocd + 10, true); let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw Error('BAD_ZIP');
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    const name = dec.decode(b.subarray(p + 46, p + 46 + nlen));
    files.set(name, { method, csize, off });
    p += 46 + nlen + xlen + clen;
  }
  return {
    has: n => files.has(n),
    async text(name) {
      const f = files.get(name); if (!f) return '';
      const start = f.off + 30 + dv.getUint16(f.off + 26, true) + dv.getUint16(f.off + 28, true), data = b.subarray(start, start + f.csize);
      const raw = f.method === 0 ? data : f.method === 8 ? await inflateRaw(data) : (() => { throw Error('ZIP_METHOD'); })();
      return dec.decode(raw);
    },
  };
}
const xmlText = s => s.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(d)).replace(/&amp;/g, '&');
const colIndex = ref => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
// Returns the rows (arrays of cell values) of the sheet named `preferred` or else the first sheet.
export async function readXlsx(buf, preferred = 'Items') {
  const z = await unzip(buf);
  const wb = await z.text('xl/workbook.xml'), rels = await z.text('xl/_rels/workbook.xml.rels');
  const sheets = [...wb.matchAll(/<sheet\b[^>]*>/g)].map(m => ({ name: (m[0].match(/name="([^"]*)"/) || [])[1], rid: (m[0].match(/r:id="([^"]*)"/) || [])[1] }));
  if (!sheets.length) throw Error('NO_SHEET');
  const pick = sheets.find(s => xmlText(s.name || '').toLowerCase() === preferred.toLowerCase()) || sheets[0];
  const rel = [...rels.matchAll(/<Relationship\b[^>]*>/g)].map(m => m[0]).find(r => r.includes(`Id="${pick.rid}"`));
  let target = rel ? (rel.match(/Target="([^"]*)"/) || [])[1] : 'worksheets/sheet1.xml';
  target = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
  const shared = [...(await z.text('xl/sharedStrings.xml')).matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => [...m[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(t => xmlText(t[1])).join(''));
  const xml = await z.text(target), rows = [];
  for (const rm of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const row = [];
    for (const cm of rm[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1], body = cm[2] || '', ref = (attrs.match(/r="([A-Z]+\d+)"/) || [])[1], t = (attrs.match(/t="(\w+)"/) || [])[1];
      const v = (body.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
      let val = '';
      if (t === 's') val = shared[Number(v)] ?? '';
      else if (t === 'inlineStr') val = [...body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(x => xmlText(x[1])).join('');
      else if (t === 'str' || t === 'e') val = v == null ? '' : xmlText(v);
      else if (t === 'b') val = v === '1';
      else val = v == null || v === '' ? '' : Number(v); // a formula never calculated has an empty <v>
      row[ref ? colIndex(ref) : row.length] = val;
    }
    rows.push(Array.from(row, x => (x === undefined ? '' : x)));
  }
  return rows.filter(r => r.some(v => String(v).trim() !== ''));
}

/* ---------- bulk rows -> server items ---------- */
const SUPPLIER_FIELDS = ['supplierSku', 'price', 'stockStatus', 'stockQty', 'brand', 'model', 'moq', 'warrantyMonths', 'replenishOn', 'notes'];
// Header row is matched by name (any order). Rows whose "Your item code" matches a product you already
// have become updates of that product; other rows are new products.
export function rowsToItems(rows, { products = [], catalogue = [] } = {}) {
  if (!rows.length) return { items: [], errors: [{ row: 0, message: 'The file is empty.' }] };
  const head = rows[0].map(h => norm(h)), idx = {};
  for (const [key, label] of TEMPLATE_COLUMNS) { const i = head.findIndex(h => h === norm(label) || h === norm(key)); if (i >= 0) idx[key] = i; }
  if (idx.price === undefined && idx.stockStatus === undefined) return { items: [], errors: [{ row: 1, message: 'Header row not recognised. Use the Hover Consult template (first row must be the column names).' }] };
  const bySku = new Map(products.filter(p => p.status !== 'DISCONTINUED' && p.supplierSku).map(p => [String(p.supplierSku).toLowerCase(), p]));
  const skus = new Set(catalogue.map(c => c.sku)), seen = new Set(), items = [], errors = [];
  // A line without "Your item code" (typical for the pre-listed price book) updates the product it was
  // created from on an earlier upload: same Hover code, else same item name. Only when exactly one matches.
  const active = products.filter(p => p.status !== 'DISCONTINUED'), one = list => (list.length === 1 ? list[0] : null);
  const matchNoCode = (hs, name) => {
    const h = String(hs ?? '').trim().toUpperCase(), n = norm(name);
    return (h && one(active.filter(p => String(p.hoverSku || '').toUpperCase() === h))) || (n && one(active.filter(p => norm(p.name) === n))) || null;
  };
  rows.slice(1).forEach((r, n) => {
    const line = n + 2, get = k => (idx[k] === undefined ? '' : (typeof r[idx[k]] === 'string' ? r[idx[k]].trim() : r[idx[k]] ?? ''));
    // Price book lines arrive pre-filled by Hover (name, category, specs, Hover code) and may carry the
    // supplier's default lead time and validity. A line with none of the supplier's own fields is one they
    // do not stock: skip it instead of reporting it.
    if (SUPPLIER_FIELDS.every(k => String(get(k)).trim() === '')) return;
    const problems = [], sku = String(get('supplierSku')), existing = sku ? bySku.get(sku.toLowerCase()) : matchNoCode(get('hoverSku'), get('name'));
    if (sku) { if (seen.has(sku.toLowerCase())) problems.push('item code appears twice in the file'); seen.add(sku.toLowerCase()); }
    const it = existing ? { productId: existing.productId, supplierSku: sku } : { supplierSku: sku, name: String(get('name')), category: pickCategory(get('category')), unit: String(get('unit') || 'Unit'), brand: String(get('brand')), model: String(get('model')), specs: String(get('specs')) };
    if (!existing) { if (!it.name) problems.push('item name is missing'); if (!it.category) problems.push('category not recognised (use: ' + CATEGORIES.map(c => CATEGORY_LABEL[c]).join(', ') + ')'); }
    const price = get('price');
    if (price !== '') { const p = ghsToPesewas(price); if (p == null || p < 100) problems.push('price must be an amount in GHS, e.g. 6500 or 6500.00'); else it.pricePesewas = p; }
    else if (!existing) problems.push('price is missing');
    const st = get('stockStatus');
    if (st !== '') { const s = pickStock(st); if (!s) problems.push('stock status must be In stock, Low stock, Out of stock or On order'); else it.stockStatus = s; }
    else if (!existing) problems.push('stock status is missing');
    for (const [k, min, max, msg] of [['stockQty', 0, 1000000, 'quantity'], ['leadDays', 0, 365, 'lead time (days)'], ['warrantyMonths', 0, 360, 'warranty (months)'], ['moq', 1, 100000, 'minimum order quantity']]) {
      const v = intOrBlank(get(k), min, max); if (v === null) problems.push(msg + ' must be a whole number'); else if (v !== '') it[k] = v;
    }
    if (it.stockStatus === 'OUT_OF_STOCK') { if (it.stockQty === undefined) it.stockQty = 0; else if (it.stockQty !== 0) problems.push('out of stock but quantity is not 0'); }
    for (const k of ['replenishOn', 'priceValidUntil']) { const d = toIsoDate(get(k)); if (d === null) problems.push((k === 'replenishOn' ? 'restock date' : 'price valid until') + ' must be a date like 2027-01-31'); else if (d) it[k] = d; }
    const hs = String(get('hoverSku')).toUpperCase();
    if (hs) { if (skus.size && !skus.has(hs)) problems.push('Hover item code ' + hs + ' not found (see the "Hover items" sheet, or leave blank)'); else it.hoverSku = hs; }
    const notes = String(get('notes')); if (notes) it.notes = notes.slice(0, 500);
    if (existing && Object.keys(it).length <= 2) problems.push('nothing to update on this row');
    if (problems.length) errors.push({ row: line, message: (sku || it.name || 'row') + ': ' + problems.join('; ') });
    else items.push(Object.assign(it, { _line: line, _label: existing ? existing.name : it.name, _update: !!existing }));
  });
  return { items, errors };
}
export const stripMeta = it => Object.fromEntries(Object.entries(it).filter(([k]) => !k.startsWith('_')));
