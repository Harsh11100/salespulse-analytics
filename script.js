'use strict';

/* ---------- Fields ---------- */
const FIELDS = [
  { key: 'orderId', label: 'Order ID', required: true, names: ['orderid', 'order', 'orderno', 'ordernumber', 'invoiceno', 'invoicenumber', 'invoiceid', 'transactionid'] },
  { key: 'date', label: 'Order Date', required: true, names: ['orderdate', 'date', 'saledate', 'salesdate', 'invoicedate', 'transactiondate'] },
  { key: 'product', label: 'Product Name', required: true, names: ['productname', 'product', 'item', 'itemname', 'description'] },
  { key: 'category', label: 'Category', required: true, names: ['category', 'productcategory', 'segment', 'department'] },
  { key: 'region', label: 'Region', required: true, names: ['region', 'salesregion', 'area', 'zone', 'territory'] },
  { key: 'sales', label: 'Sales', required: true, names: ['sales', 'revenue', 'salesamount', 'amount', 'totalsales', 'netsales'] },
  { key: 'profit', label: 'Profit', required: true, names: ['profit', 'netprofit', 'grossprofit', 'profitamount'] },
  { key: 'quantity', label: 'Quantity', required: false, names: ['quantity', 'qty', 'units', 'unitssold'] },
];
const MAX_BYTES = 25 * 1024 * 1024;
const PAGE_SIZE = 25;
const BLUE = '#2a5db0', NAVY = '#0f2a4a', RED = '#c2413a';

/* ---------- Parsing and calculations (no page code here) ---------- */
const clean = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const text = v => String(v ?? '').trim();

function guessMapping(headers) {
  const map = {};
  const used = new Set();
  for (const f of FIELDS) {
    for (const name of f.names) {
      const i = headers.findIndex((h, n) => !used.has(n) && clean(h) === name);
      if (i >= 0) { map[f.key] = i; used.add(i); break; }
    }
  }
  return map;
}

function toNumber(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
  let s = text(v).replace(/[₹$€£\s]|^(INR|Rs\.?)/gi, '');
  let sign = 1;
  if (/^\(.*\)$/.test(s)) { sign = -1; s = s.slice(1, -1); }
  if (!/^-?(\d+|\d{1,3}(,\d{2,3})+)(\.\d+)?$/.test(s)) return NaN;
  return sign * Number(s.replace(/,/g, ''));
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
function isoDate(y, m, d) {
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
  return t.toISOString().slice(0, 10);
}

function toDate(v, order) {
  if (typeof v === 'number') { // Excel date serial number
    if (v < 20000 || v > 80000) return null;
    return new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000).toISOString().slice(0, 10);
  }
  const s = text(v);
  const time = '(?:[ T]\\d{1,2}:\\d{2}.*)?';
  let m = s.match(new RegExp('^(\\d{4})[-/.](\\d{1,2})[-/.](\\d{1,2})' + time + '$'));
  if (m) return isoDate(+m[1], +m[2], +m[3]);
  m = s.match(new RegExp('^(\\d{1,2})[-/.](\\d{1,2})[-/.](\\d{4})' + time + '$'));
  if (m) return order === 'mdy' ? isoDate(+m[3], +m[1], +m[2]) : isoDate(+m[3], +m[2], +m[1]);
  m = s.match(/^(\d{1,2})[- ]([A-Za-z]{3,9})[- ,]+(\d{4})$/);
  if (m) {
    const month = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1;
    return month ? isoDate(+m[3], month, +m[1]) : null;
  }
  return null;
}

// Looks at every slash-style date to decide whether the day or the month comes first.
function detectOrder(values) {
  let dmy = false, mdy = false, ambiguous = false;
  for (const v of values) {
    const m = typeof v === 'string' && v.trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.]\d{4}/);
    if (!m) continue;
    if (+m[1] > 12) dmy = true;
    else if (+m[2] > 12) mdy = true;
    else ambiguous = true;
  }
  return { order: mdy && !dmy ? 'mdy' : 'dmy', assumed: ambiguous && !dmy && !mdy };
}

function buildRecords(headers, rows, map, chosenOrder) {
  const detected = detectOrder(rows.map(r => r[map.date]));
  const order = chosenOrder === 'auto' ? detected.order : chosenOrder;
  const records = [];
  const seen = new Set();
  const missing = headers.map(() => 0);
  const bad = { date: 0, sales: 0, profit: 0, orderId: 0 };
  let duplicates = 0, skipped = 0;

  rows.forEach(raw => {
    headers.forEach((h, i) => { if (text(raw[i]) === '') missing[i]++; });
    const signature = JSON.stringify(headers.map((h, i) => text(raw[i])));
    const duplicate = seen.has(signature);
    if (duplicate) duplicates++; else seen.add(signature);

    const date = toDate(raw[map.date], order);
    const sales = toNumber(raw[map.sales]);
    const profit = toNumber(raw[map.profit]);
    const orderId = text(raw[map.orderId]);
    if (!date) bad.date++;
    if (Number.isNaN(sales)) bad.sales++;
    if (Number.isNaN(profit)) bad.profit++;
    if (!orderId) bad.orderId++;
    if (!date || Number.isNaN(sales) || Number.isNaN(profit) || !orderId) { skipped++; return; }

    records.push({
      raw, date, sales, profit, orderId, duplicate,
      product: text(raw[map.product]) || '(blank)',
      category: text(raw[map.category]) || '(blank)',
      region: text(raw[map.region]) || '(blank)',
    });
  });
  return { records, missing, bad, duplicates, skipped, total: rows.length, dateAssumed: chosenOrder === 'auto' && detected.assumed };
}

function totals(list) {
  let revenue = 0, profit = 0;
  const orders = new Set();
  for (const r of list) { revenue += r.sales; profit += r.profit; orders.add(r.orderId); }
  return { revenue, profit, orders: orders.size, aov: orders.size ? revenue / orders.size : 0, margin: revenue ? profit / revenue : 0 };
}

function groupBy(list, key) {
  const groups = new Map();
  for (const r of list) {
    const name = key(r);
    const g = groups.get(name) || { name, revenue: 0, profit: 0 };
    g.revenue += r.sales;
    g.profit += r.profit;
    groups.set(name, g);
  }
  return [...groups.values()].map(g => ({ ...g, margin: g.revenue ? g.profit / g.revenue : 0 }));
}

// Every month between the first and last record, so quiet months show as zero.
function monthly(list) {
  if (!list.length) return [];
  const found = new Map(groupBy(list, r => r.date.slice(0, 7)).map(g => [g.name, g]));
  const names = [...found.keys()].sort();
  let [y, m] = names[0].split('-').map(Number);
  const out = [];
  for (;;) {
    const name = `${y}-${String(m).padStart(2, '0')}`;
    out.push(found.get(name) || { name, revenue: 0, profit: 0, margin: 0 });
    if (name >= names[names.length - 1]) return out;
    if (++m > 12) { m = 1; y++; }
  }
}

// Stops a spreadsheet from running text in a cell as a formula.
function csvSafe(v) {
  const s = String(v ?? '');
  return /^[=@\t\r]|^[+-](?![\d.,]+$)/.test(s) ? "'" + s : s;
}

/* ---------- Page ---------- */
const $ = id => document.getElementById(id);
const state = { headers: [], rows: [], map: {}, order: 'auto', data: null, filtered: [], view: 'overview', page: 0, name: '' };

const locale = () => ({ INR: 'en-IN', USD: 'en-US', EUR: 'en-IE', GBP: 'en-GB' })[$('currency').value];
const money = v => new Intl.NumberFormat(locale(), { style: 'currency', currency: $('currency').value, maximumFractionDigits: 0 }).format(v);
const percent = v => ((Math.round(v * 1000) || 0) / 10).toFixed(1) + '%';

function el(tag, content, className) {
  const node = document.createElement(tag);
  if (content !== undefined) node.textContent = content;
  if (className) node.className = className;
  return node;
}

function table(node, headers, rows, numeric = []) {
  node.replaceChildren();
  const head = node.createTHead().insertRow();
  headers.forEach((h, i) => head.appendChild(el('th', h, numeric.includes(i) ? 'num' : '')));
  const body = node.createTBody();
  rows.forEach(r => {
    const tr = body.insertRow();
    r.forEach((v, i) => {
      const td = tr.insertCell();
      td.textContent = v;
      if (numeric.includes(i)) td.className = 'num' + (String(v).startsWith('-') ? ' neg' : '');
    });
  });
}

function showMessage(message, isError) {
  const box = $('message');
  box.textContent = message || '';
  box.hidden = !message;
  box.classList.toggle('error', !!isError);
}

/* Reading files */
function parseCsv(content) {
  if (content.includes('\u0000')) throw new Error('This does not look like a text CSV file. Save it again as CSV and retry.');
  const result = Papa.parse(content.replace(/^﻿/, ''), { skipEmptyLines: 'greedy' });
  if (result.errors.some(e => e.type === 'Quotes')) throw new Error('The CSV has an unclosed quote, so rows cannot be read correctly.');
  return result.data;
}

function parseExcel(buffer) {
  const bytes = new Uint8Array(buffer);
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error('This is not a valid .xlsx file. It may be damaged, renamed or password protected.');
  const book = XLSX.read(buffer, { type: 'array' });
  return XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1, raw: true, defval: '', blankrows: false });
}

function acceptGrid(grid, name) {
  if (!grid.length) throw new Error('The file is empty.');
  if (grid.length < 2) throw new Error('The file has a header row but no data rows.');
  if (grid[0].length < 2) throw new Error('Only one column was found. Check that the file has a header row and separate columns.');
  state.headers = grid[0].map((h, i) => text(h) || `Column ${i + 1}`);
  state.rows = grid.slice(1).filter(r => r.some(v => text(v) !== ''));
  state.name = name;
  state.map = guessMapping(state.headers);
  state.order = 'auto';
  state.data = null;
  $('date-order').value = 'auto';
  $('dedupe').checked = false;
  buildMappingForm();
  process();
}

async function load(read, name) {
  showMessage('');
  $('loading').hidden = false;
  await new Promise(resolve => setTimeout(resolve, 30)); // let the spinner draw
  try {
    acceptGrid(await read(), name);
  } catch (error) {
    clearData();
    showMessage(error.message || 'The file could not be read.', true);
  } finally {
    $('loading').hidden = true;
  }
}

function clearData() {
  Object.assign(state, { headers: [], rows: [], map: {}, data: null, filtered: [], name: '' });
  $('source').textContent = 'No data loaded';
  $('mapping').hidden = true;
  showSections();
}

/* Column mapping */
function buildMappingForm() {
  $('map-fields').replaceChildren(...FIELDS.map(f => {
    const label = el('label', f.label + (f.required ? ' *' : ' (optional)'));
    const select = el('select');
    select.dataset.field = f.key;
    select.add(new Option('Not selected', ''));
    state.headers.forEach((h, i) => select.add(new Option(h, i)));
    select.value = state.map[f.key] ?? '';
    label.appendChild(select);
    return label;
  }));
}

function process() {
  const missing = FIELDS.filter(f => f.required && state.map[f.key] === undefined).map(f => f.label);
  if (missing.length) {
    state.data = null;
    $('mapping').hidden = false;
    showMessage(`Missing column: ${missing.join(', ')}. Match the columns below, or add them to your file and upload again.`, true);
    $('source').textContent = state.name;
    showSections();
    return;
  }
  const data = buildRecords(state.headers, state.rows, state.map, state.order);
  if (!data.records.length) {
    state.data = null;
    $('mapping').hidden = false;
    showMessage(`No usable rows. Unreadable values: ${data.bad.date} dates, ${data.bad.sales} sales, ${data.bad.profit} profit, ${data.bad.orderId} order IDs. Check the column choices and date order.`, true);
    showSections();
    return;
  }
  state.data = data;
  $('mapping').hidden = true;
  const notes = [];
  if (data.skipped) notes.push(`${data.skipped} of ${data.total} rows were left out because of a missing or unreadable date, sales, profit or order ID.`);
  if (data.dateAssumed) notes.push('Dates were read as Day/Month/Year. If that is wrong, change it under Data Management, Change columns.');
  showMessage(notes.join(' '));
  fillFilters();
  render();
}

/* Filters */
const activeRecords = () => $('dedupe').checked ? state.data.records.filter(r => !r.duplicate) : state.data.records;

function fillFilters() {
  const dates = state.data.records.map(r => r.date).sort();
  const [min, max] = [dates[0], dates[dates.length - 1]];
  for (const [id, value] of [['from', min], ['to', max]]) {
    Object.assign($(id), { min, max, value });
  }
  for (const id of ['category', 'region']) {
    const values = [...new Set(state.data.records.map(r => r[id]))].sort();
    $(id).replaceChildren(new Option('All', ''), ...values.map(v => new Option(v, 'v:' + v)));
  }
}

function applyFilters() {
  const from = $('from').value, to = $('to').value;
  const category = $('category').value.slice(2), region = $('region').value.slice(2);
  const hasCategory = $('category').value !== '', hasRegion = $('region').value !== '';
  state.filtered = activeRecords().filter(r =>
    (!from || r.date >= from) && (!to || r.date <= to) &&
    (!hasCategory || r.category === category) && (!hasRegion || r.region === region));
}

/* Charts */
const escapeHtml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const short = s => s.length > 24 ? s.slice(0, 23) + '…' : s;
const CONFIG = { responsive: true, displayModeBar: false };

function layout(extra) {
  return {
    margin: { l: 10, r: 14, t: 8, b: 30 }, showlegend: false, bargap: .35,
    paper_bgcolor: 'rgba(0,0,0,0)', plot_bgcolor: 'rgba(0,0,0,0)',
    font: { family: 'system-ui, sans-serif', size: 12, color: '#5b6a80' },
    separators: '.,', hoverlabel: { bgcolor: '#fff', bordercolor: NAVY, font: { color: '#16263d' } },
    ...extra,
  };
}
const valueAxis = extra => ({ gridcolor: '#e9eef5', zerolinecolor: '#aab8cc', automargin: true, fixedrange: true, ...extra });

function trend(id, rows, key, label) {
  const labels = rows.map(r => `${MONTHS[r.name.slice(5) - 1].replace(/^./, c => c.toUpperCase())} ’${r.name.slice(2, 4)}`);
  Plotly.react(id, [{
    type: 'scatter', mode: 'lines+markers', cliponaxis: false, x: labels, y: rows.map(r => r[key]),
    line: { color: key === 'profit' ? NAVY : BLUE, width: 2 }, marker: { size: 7 },
    fill: 'tozeroy', fillcolor: 'rgba(42,93,176,.09)',
    customdata: rows.map(r => money(r[key])), hovertemplate: `%{x}<br>${label}: %{customdata}<extra></extra>`,
  }], layout({ xaxis: { type: 'category', automargin: true, fixedrange: true, nticks: 12 }, yaxis: valueAxis({ rangemode: 'tozero' }) }), CONFIG);
}

// Horizontal bars, largest at the top. Negative values are red.
function bars(id, rows, key, format) {
  const sorted = [...rows].sort((a, b) => a[key] - b[key]);
  const positions = sorted.map((r, i) => i);
  Plotly.react(id, [{
    type: 'bar', orientation: 'h', y: positions, x: sorted.map(r => r[key]),
    marker: { color: sorted.map(r => r[key] < 0 ? RED : BLUE) },
    customdata: sorted.map(r => [escapeHtml(r.name), format(r[key])]),
    text: sorted.map(r => format(r[key])), textposition: 'auto', textangle: 0,
    hovertemplate: '%{customdata[0]}<br>%{customdata[1]}<extra></extra>',
  }], layout({
    yaxis: { tickmode: 'array', tickvals: positions, ticktext: sorted.map(r => escapeHtml(short(r.name))), automargin: true, fixedrange: true },
    xaxis: valueAxis(format === percent ? { tickformat: '.0%' } : { tickformat: '~s', nticks: 6 }),
  }), CONFIG);
}

// Keeps long lists readable: the 11 largest plus "Other".
function topWithOther(groups) {
  const sorted = [...groups].sort((a, b) => b.revenue - a.revenue);
  if (sorted.length <= 12) return sorted;
  const rest = sorted.slice(11);
  const other = rest.reduce((s, g) => ({ name: 'Other', revenue: s.revenue + g.revenue, profit: s.profit + g.profit }), { revenue: 0, profit: 0 });
  other.margin = other.revenue ? other.profit / other.revenue : 0;
  return [...sorted.slice(0, 11), other];
}

/* Rendering */
function showSections() {
  const ready = !!state.data;
  const about = state.view === 'about';
  $('content').hidden = !ready || about;
  $('filters').hidden = !ready || about;
  $('empty').hidden = ready || about || !$('mapping').hidden;
  document.querySelectorAll('.view').forEach(v => { v.hidden = v.dataset.view !== state.view; });
  if (about) $('mapping').hidden = true;
}

function render() {
  showSections();
  if (!state.data || state.view === 'about') return;
  applyFilters();
  const list = state.filtered;
  const t = totals(list);
  $('source').textContent = `${state.name} · ${list.length.toLocaleString()} of ${activeRecords().length.toLocaleString()} records shown`;
  $('kpis').replaceChildren(...[
    ['Total Revenue', money(t.revenue)], ['Total Profit', money(t.profit)], ['Total Orders', t.orders.toLocaleString()],
    ['Average Order Value', money(t.aov)], ['Profit Margin', list.length ? percent(t.margin) : '–'],
  ].map(([label, value]) => {
    const card = el('div', undefined, 'kpi');
    card.append(el('span', label), el('strong', value));
    return card;
  }));
  $('nomatch').hidden = list.length > 0;
  $('export-data').disabled = !list.length;
  $('export-summary').disabled = !list.length;

  const byCategory = topWithOther(groupBy(list, r => r.category));
  const byRegion = topWithOther(groupBy(list, r => r.region));
  if (state.view === 'overview') {
    trend('c-revenue', monthly(list), 'revenue', 'Revenue');
    bars('c-category', byCategory, 'revenue', money);
    bars('c-region', byRegion, 'revenue', money);
  } else if (state.view === 'analytics') {
    const products = groupBy(list, r => r.product);
    trend('c-profit', monthly(list), 'profit', 'Profit');
    bars('c-top', [...products].sort((a, b) => b.revenue - a.revenue).slice(0, 10), 'revenue', money);
    bars('c-catprofit', byCategory, 'profit', money);
    bars('c-regmargin', byRegion, 'margin', percent);
    table($('t-products'), ['Product', 'Revenue', 'Profit', 'Margin'],
      products.sort((a, b) => a.margin - b.margin).slice(0, 500).map(p => [p.name, money(p.revenue), money(p.profit), percent(p.margin)]), [1, 2, 3]);
  } else {
    renderData();
  }
}

function qualityRows() {
  const d = state.data;
  return [
    ['Rows in file', d.total], ['Rows used', activeRecords().length], ['Rows left out (unreadable)', d.skipped],
    ['Exact duplicate rows', d.duplicates],
    ['Unreadable or missing dates', d.bad.date], ['Unreadable or missing sales', d.bad.sales],
    ['Unreadable or missing profit', d.bad.profit], ['Missing order IDs', d.bad.orderId],
    ...state.headers.map((h, i) => [`Empty cells in "${h}"`, d.missing[i]]).filter(r => r[1] > 0),
    ...(d.missing.every(n => !n) ? [['Empty cells', 0]] : []),
  ];
}

function renderData() {
  const q = el('table');
  table(q, ['Check', 'Result'], qualityRows(), [1]);
  $('quality').replaceChildren(q);
  $('matched').textContent = FIELDS.map(f => `${f.label} → ${state.headers[state.map[f.key]] ?? 'not used'}`).join(' · ');

  const pages = Math.max(1, Math.ceil(state.filtered.length / PAGE_SIZE));
  state.page = Math.min(state.page, pages - 1);
  const dateColumn = state.map.date;
  table($('t-preview'), state.headers,
    state.filtered.slice(state.page * PAGE_SIZE, (state.page + 1) * PAGE_SIZE)
      .map(r => state.headers.map((h, i) => i === dateColumn ? r.date : r.raw[i] ?? '')));
  $('preview-note').textContent = 'Filtered records. Dates are shown as Year-Month-Day.';
  $('page').textContent = `Page ${state.page + 1} of ${pages}`;
  $('prev').disabled = state.page === 0;
  $('next').disabled = state.page >= pages - 1;
}

/* Export */
function download(filename, rows) {
  const csv = '﻿' + Papa.unparse(rows.map(r => r.map(csvSafe)));
  const link = el('a');
  link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function exportData() {
  const dateColumn = state.map.date;
  download('salespulse_filtered_data.csv', [
    state.headers,
    ...state.filtered.map(r => state.headers.map((h, i) => i === dateColumn ? r.date : r.raw[i] ?? '')),
  ]);
}

function exportSummary() {
  const list = state.filtered;
  const t = totals(list);
  const two = v => v.toFixed(2);
  const pct = v => (v * 100).toFixed(2);
  const chosen = id => $(id).value === '' ? 'All' : $(id).value.slice(2);
  const section = (title, groups) => [[], [title], ['Name', 'Revenue', 'Profit', 'Margin %'],
    ...groups.map(g => [g.name, two(g.revenue), two(g.profit), pct(g.margin)])];
  const byRevenue = key => groupBy(list, key).sort((a, b) => b.revenue - a.revenue);
  download('salespulse_summary.csv', [
    ['SalesPulse summary'], ['Source file', state.name], ['Currency', $('currency').value],
    ['From', $('from').value], ['To', $('to').value], ['Category', chosen('category')], ['Region', chosen('region')],
    [], ['Metric', 'Value'],
    ['Total revenue', two(t.revenue)], ['Total profit', two(t.profit)], ['Total orders', t.orders],
    ['Average order value', two(t.aov)], ['Profit margin %', pct(t.margin)],
    ...section('Monthly', monthly(list)),
    ...section('By category', byRevenue(r => r.category)),
    ...section('By region', byRevenue(r => r.region)),
    ...section('Top 10 products', byRevenue(r => r.product).slice(0, 10)),
    [], ['Data quality (whole file)'], ...qualityRows(),
  ]);
}

/* Events */
document.querySelectorAll('nav button').forEach(button => button.addEventListener('click', () => {
  state.view = button.dataset.view;
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('active', b === button));
  $('title').textContent = button.textContent;
  if (!state.data && state.rows.length && state.view !== 'about') $('mapping').hidden = false;
  render();
}));

$('file').addEventListener('change', event => {
  const file = event.target.files[0];
  event.target.value = ''; // allow the same file to be chosen again
  if (!file) return;
  load(async () => {
    const type = file.name.toLowerCase().split('.').pop();
    if (type !== 'csv' && type !== 'xlsx') throw new Error('Please choose a .csv or .xlsx file.');
    if (file.size > MAX_BYTES) throw new Error('The file is larger than 25 MB. Split it into smaller files.');
    return type === 'csv' ? parseCsv(await file.text()) : parseExcel(await file.arrayBuffer());
  }, file.name);
});

$('demo').addEventListener('click', () => load(async () => {
  let response;
  try { response = await fetch('sample_sales.csv'); } catch { response = null; }
  if (!response || !response.ok) throw new Error('Demo data could not be loaded. If you opened index.html straight from your computer, use Upload file and choose sample_sales.csv.');
  return parseCsv(await response.text());
}, 'Demo data (made up)'));

for (const id of ['from', 'to', 'category', 'region', 'dedupe']) {
  $(id).addEventListener('change', () => { state.page = 0; render(); });
}
$('currency').addEventListener('change', render);
$('reset').addEventListener('click', () => { fillFilters(); state.page = 0; render(); });
$('prev').addEventListener('click', () => { state.page--; renderData(); });
$('next').addEventListener('click', () => { state.page++; renderData(); });
$('export-data').addEventListener('click', exportData);
$('export-summary').addEventListener('click', exportSummary);
$('edit-map').addEventListener('click', () => { buildMappingForm(); $('mapping').hidden = false; $('mapping').scrollIntoView(); });
$('apply-map').addEventListener('click', () => {
  const map = {};
  document.querySelectorAll('#map-fields select').forEach(s => { if (s.value !== '') map[s.dataset.field] = Number(s.value); });
  if (new Set(Object.values(map)).size !== Object.values(map).length) {
    showMessage('Each column can be used for only one field.', true);
    return;
  }
  state.map = map;
  state.order = $('date-order').value;
  process();
});

if (!window.Plotly || !window.Papa || !window.XLSX) {
  showMessage('A chart or file library did not load. Check your internet connection and refresh the page.', true);
  $('demo').disabled = true;
  $('file').disabled = true;
}
