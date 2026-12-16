'use strict';
const { spawn, spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const PORT = 3199;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-test-'));
const env = {
  ...process.env,
  PORT: String(PORT),
  PGLITE_DIR: dir,
  SESSION_SECRET: 'test-secret',
  API_TOKEN: 'test-token',
  SEED_OWNER_PASSWORD: 'test1234',
  SEED_OWNER_USERNAME: 'mohamed',
};

const results = [];
function check(name, cond, extra) {
  results.push({ name, ok: Boolean(cond), extra });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  <-- ' + (extra || '')}`);
}

const base = `http://127.0.0.1:${PORT}`;
let cookie = '';

async function req(pathname, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (cookie) headers.cookie = cookie;
  if (opts.form) {
    headers['content-type'] = 'application/x-www-form-urlencoded';
    headers.origin = base;
    opts.body = new URLSearchParams(opts.form).toString();
  }
  const res = await fetch(base + pathname, { ...opts, headers, redirect: 'manual' });
  const set = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ');
  const text = await res.text();
  return { status: res.status, text, location: res.headers.get('location') };
}

(async () => {
  const seeded = spawnSync(process.execPath, [path.join(__dirname, '..', 'seed.js')], { env, encoding: 'utf8' });
  check('seed runs', seeded.status === 0, seeded.stderr);
  console.log(seeded.stdout.trim());

  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  srv.stdout.on('data', (d) => process.stdout.write('[srv] ' + d));
  srv.stderr.on('data', (d) => process.stderr.write('[srv-err] ' + d));

  let up = false;
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(base + '/healthz'); if (r.ok) { up = true; break; } } catch (e) {}
    await new Promise((r) => setTimeout(r, 250));
  }
  check('server starts', up);
  if (!up) { srv.kill(); process.exit(1); }

  const guard = await req('/');
  check('dashboard needs login', guard.status === 302 && guard.location === '/login', JSON.stringify(guard.status));

  const bad = await req('/login', { method: 'POST', form: { username: 'mohamed', password: 'wrong' } });
  check('wrong password rejected', bad.status === 401);

  const login = await req('/login', { method: 'POST', form: { username: 'mohamed', password: 'test1234' } });
  check('login works', login.status === 302 && login.location === '/', JSON.stringify(login));

  const dash = await req('/');
  check('dashboard renders', dash.status === 200 && dash.text.includes('فلوس الصندوق'));
  check('opening cash is zero', dash.text.includes('0 ج.م'), 'cash card');

  const partners = await req('/partners');
  check('partner owed 1,007', partners.text.includes('1,007'));
  check('partner owed 20', partners.text.includes('20 ج.م'));

  const sale = await req('/entries', { method: 'POST', form: { kind: 'sale', amount: '250', entry_date: '2026-12-10', customer_name: 'أحمد علي', method: 'cash' } });
  check('unpaid sale saves', sale.status === 302);

  const paid = await req('/entries', { method: 'POST', form: { kind: 'sale', amount: '100', entry_date: '2026-12-10', customer_name: 'سارة', method: 'cash', paid: 'on' } });
  check('paid sale saves', paid.status === 302);

  const api = await req('/api/entries', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer test-token' },
    body: JSON.stringify({ kind: 'sale', amount: 300, customer: 'منى', paid: false, note: 'برفان يارا' }),
  });
  check('api sale created', api.status === 201, api.text);

  const noAuth = await req('/api/summary');
  check('api needs token', noAuth.status === 401);

  const sum = await req('/api/summary', { headers: { authorization: 'Bearer test-token' } });
  const body = JSON.parse(sum.text);
  check('cash = 100', Number(body.summary.cash) === 100, JSON.stringify(body.summary));
  check('receivables = 550', Number(body.summary.receivables) === 550, JSON.stringify(body.summary));

  const customers = await req('/customers');
  check('customers listed', customers.text.includes('أحمد علي') && customers.text.includes('منى'));

  const cid = JSON.parse(sum.text).customers.find((c) => c.name === 'أحمد علي').id;
  const collect = await req(`/customers/${cid}/collect`, { method: 'POST', form: { amount: '200', entry_date: '2026-12-10', method: 'vodafone' } });
  check('collection saves', collect.status === 302);
  const after = JSON.parse((await req('/api/summary', { headers: { authorization: 'Bearer test-token' } })).text);
  check('receivables drop to 350', Number(after.summary.receivables) === 350, JSON.stringify(after.summary));
  check('cash back to 300', Number(after.summary.cash) === 300, JSON.stringify(after.summary));

  const reports = await req('/reports');
  check('reports render', reports.status === 200 && reports.text.includes('صافي الشهر'));

  const csv = await req('/reports.csv?month=2026-12');
  check('csv export', csv.status === 200 && csv.text.includes('التاريخ'));

  const settings = await req('/settings');
  check('settings render', settings.status === 200);

  const newUser = await req('/settings/users', { method: 'POST', form: { name: 'ابن عمي', username: 'cousin', password: 'cousin123' } });
  check('add partner user', newUser.status === 302);

  const entryPage = await req('/entries/new');
  check('entry form renders', entryPage.status === 200 && entryPage.text.includes('سجّل الحركة'));

  const delTarget = JSON.parse((await req('/api/entries?limit=1', { headers: { authorization: 'Bearer test-token' } })).text).entries[0].id;
  const del = await req(`/entries/${delTarget}/delete`, { method: 'POST' });
  check('delete entry', del.status === 302);

  const badAmount = await req('/entries', { method: 'POST', form: { kind: 'sale', amount: 'abc', entry_date: '2026-12-10', customer_name: 'x' } });
  check('bad amount rejected', badAmount.status === 400);

  const azaz = await req('/azaz');
  check('azaz page renders', azaz.status === 200 && azaz.text.includes('الأزاز'));
  const shots = (azaz.text.match(/img\/azaz\//g) || []).length;
  check('azaz shows every photo twice (grid + lightbox)', shots === 46, String(shots));
  const shot = await fetch(base + '/img/azaz/image-7019ad2b.jpg');
  check('azaz image served', shot.status === 200 && (shot.headers.get('content-type') || '').startsWith('image/'));

  // ---- lot cost: FIFO من دفعات الشراء ----
  const newProd = await req('/stock', { method: 'POST', form: { name: 'برفان دفعات', category: 'فواحات', unit: 'قطعة' } });
  check('lot test product created', newProd.status === 302);
  const stockHtml = (await req('/stock')).text;
  const ids = (stockHtml.match(/stock\/(\d+)\/move/g) || []).map((m) => Number(m.match(/\d+/)[0]));
  const prodId = Math.max.apply(null, ids);

  const buy1 = await req('/entries', { method: 'POST', form: { kind: 'purchase', amount: '1000', entry_date: '2026-12-11', method: 'cash', product_id: String(prodId), qty: '10' } });
  check('first purchase saves', buy1.status === 302);
  const buy2 = await req('/entries', { method: 'POST', form: { kind: 'purchase', amount: '1200', entry_date: '2026-12-12', method: 'cash', product_id: String(prodId), qty: '10' } });
  check('second purchase saves', buy2.status === 302);
  const lotSale = await req('/entries', { method: 'POST', form: { kind: 'sale', amount: '1800', entry_date: '2026-12-12', method: 'cash', paid: 'on', customer_name: 'تست الدفعات', product_id: String(prodId), qty: '15' } });
  check('sale of 15 saves', lotSale.status === 302);

  const saleId = JSON.parse((await req('/api/entries?limit=1', { headers: { authorization: 'Bearer test-token' } })).text).entries[0].id;
  const salePage = await req(`/entries/${saleId}`);
  check('sale shows which purchase it came from', salePage.text.includes('من أي شراء'));
  check('cost frozen at FIFO average 106.67', salePage.text.includes('106.67'), 'no 106.67 on the entry page');
  const stockAfter = await req('/stock');
  check('stock lists purchase lots', stockAfter.text.includes('دفعات الشراء'));

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  srv.kill();
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
