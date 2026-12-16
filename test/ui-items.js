'use strict';
const { spawn, spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const puppeteer = require('puppeteer-core');

const PORT = 3198;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-ui-'));
const env = { ...process.env, PORT: String(PORT), PGLITE_DIR: dir, SESSION_SECRET: 'ui-secret', API_TOKEN: 'ui-token', SEED_OWNER_PASSWORD: 'test1234', SEED_OWNER_USERNAME: 'mohamed' };
const base = `http://127.0.0.1:${PORT}`;
let cookie = '';
async function req(p, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (cookie) headers.cookie = cookie;
  if (opts.form) { headers['content-type'] = 'application/x-www-form-urlencoded'; headers.origin = base; opts.body = new URLSearchParams(opts.form).toString(); }
  const res = await fetch(base + p, { ...opts, headers, redirect: 'manual' });
  const set = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ');
  return { status: res.status, text: await res.text(), location: res.headers.get('location') };
}
(async () => {
  spawnSync(process.execPath, [path.join(__dirname, '..', 'seed.js')], { env, encoding: 'utf8' });
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  srv.stdout.on('data', () => {});
  srv.stderr.on('data', (d) => process.stderr.write('[srv] ' + d));
  for (let i = 0; i < 80; i++) { try { const r = await fetch(base + '/healthz'); if (r.ok) break; } catch (e) {} await new Promise((r) => setTimeout(r, 250)); }
  const login = await req('/login', { method: 'POST', form: { username: 'mohamed', password: 'test1234' } });
  console.log('login', login.status);
  await req('/stock', { method: 'POST', form: { name: 'صنف تجربة', category: 'خامات', qty: '0', unit: 'قطعة', unit_cost: '0' } });
  const mk = await req('/entries', { method: 'POST', form: new URLSearchParams({
    kind: 'purchase', entry_date: '2026-12-16', method: 'cash', category: 'خامات', note: 'تجربة تعديل الأصناف',
    item_name: 'صنف تجربة', item_qty: '2', item_price: '10', item_new_stock: '1',
  }).toString() });
  const list = await req('/entries');
  const id = (list.text.match(/\/entries\/(\d+)"[^>]*>[\s\S]{0,200}?تجربة تعديل الأصناف/) || [])[1] || (list.text.match(/\/entries\/(\d+)/g) || []).map((s) => s.split('/').pop())[0];
  console.log('mk', mk.status, 'entry', id);

  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  const ck = cookie.split('; ').map((kv) => { const i = kv.indexOf('='); return { name: kv.slice(0, i), value: kv.slice(i + 1), domain: '127.0.0.1', path: '/' }; });
  await page.setCookie(...ck);
  await page.setViewport({ width: 420, height: 1400, deviceScaleFactor: 2 });
  await page.goto(`${base}/entries/${id}`, { waitUntil: 'networkidle0' });
  const hasBlock = await page.evaluate(() => !!document.querySelector('#editItems'));
  console.log('editor present', hasBlock);
  await page.evaluate(() => { const d = document.querySelector('#itemsEditForm') && document.querySelector('#itemsEditForm').closest('details'); if (d) d.open = true; });
  await new Promise((r) => setTimeout(r, 400));
  await page.screenshot({ path: '/downloads/2m-haggag-money/editor-open.png', fullPage: true });

  // غيّر الاسم لصنف مش في المخزن وشوف السطر بيقول إيه
  await page.evaluate(() => { const n = document.querySelector('#editItems .i-name'); n.value = 'صنف جديد من الشاشة'; n.dispatchEvent(new Event('input', { bubbles: true })); });
  await new Promise((r) => setTimeout(r, 300));
  const lineTxt = await page.evaluate(() => document.querySelector('#editItems .stock-line').textContent);
  console.log('stock line:', lineTxt);
  const sumTxt = await page.evaluate(() => document.getElementById('itemsSum').textContent);
  console.log('items sum:', sumTxt);

  // ارجّع الاسم واضغط حفظ
  await page.evaluate(() => { const n = document.querySelector('#editItems .i-name'); n.value = 'صنف تجربة'; n.dispatchEvent(new Event('input', { bubbles: true })); });
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('#itemsEditForm button[type="submit"]')]);
  console.log('after save url:', page.url());
  const saved = await page.evaluate(() => document.body.innerText.includes('اتحفظت الأصناف'));
  console.log('saved toast:', saved);
  await page.screenshot({ path: '/downloads/2m-haggag-money/editor-saved.png', fullPage: true });
  await browser.close();
  srv.kill();
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
