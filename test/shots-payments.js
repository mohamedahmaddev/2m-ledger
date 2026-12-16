'use strict';
// صور تجريبية لخانة «المدفوع» والدفعات على الفاتورة — على نسخة pglite مؤقتة، مش على دفاتر محمد الحقيقية
const puppeteer = require('puppeteer-core');
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const DIR = '/tmp/2m-pay-demo';
const PORT = 3212;
const env = { ...process.env, PGLITE_DIR: DIR, SESSION_SECRET: 'demo-secret', SEED_OWNER_PASSWORD: 'demo1234', SEED_OWNER_USERNAME: 'mohamed', API_TOKEN: 'demo-token', PORT: String(PORT) };
const out = '/downloads/2m-payments-demo';
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  fs.rmSync(DIR, { recursive: true, force: true });
  const seed = spawnSync(process.execPath, [path.join(__dirname, '..', 'seed.js')], { env, encoding: 'utf8' });
  if (seed.status !== 0) { console.log('seed failed', seed.stderr); process.exit(1); }
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env, stdio: 'ignore' });
  const base = `http://127.0.0.1:${PORT}`;
  let up = false;
  for (let i = 0; i < 80; i++) { try { const r = await fetch(base + '/healthz'); if (r.ok) { up = true; break; } } catch (e) {} await sleep(250); }
  if (!up) { console.log('server failed'); srv.kill(); process.exit(1); }

  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });

  // صفحة الموبايل: بنظبط مقاسها مرة واحدة، لأن تغيير isMobile بعد التحميل بيعيد تحميل الصفحة
  // صفحة واحدة: تغيير المقاس بعد التحميل بيعيد تحميل الصفحة، فبنغيّره بس قبل أي تنقّل
  const mob = await browser.newPage();
  await mob.setViewport({ width: 390, height: 1000, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const deskView = () => mob.setViewport({ width: 1100, height: 1400, deviceScaleFactor: 1 });
  const mobView = () => mob.setViewport({ width: 390, height: 1000, deviceScaleFactor: 2, isMobile: true, hasTouch: true });

  const shot = async (page, name, full = true) => {
    await sleep(350);
    const file = path.join(out, name + '.png');
    await page.screenshot({ path: file, fullPage: full });
    console.log('shot', file);
  };
  const login = async (page) => {
    await page.goto(base + '/login', { waitUntil: 'networkidle0' });
    await page.type('input[name="username"]', 'mohamed');
    await page.type('input[name="password"]', 'demo1234');
    await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.$eval('form', (f) => f.submit())]);
  };

  await login(mob);

  // ---------- 1) فورم البيع بمدفوع جزئي ----------
  await mob.goto(base + '/entries/new', { waitUntil: 'networkidle0' });
  await mob.type('.item-row:nth-child(1) .i-name', 'بلو دى شانل 10 مل');
  await mob.type('.item-row:nth-child(1) .i-price', '80');
  await mob.evaluate(() => document.getElementById('addItem').click());
  await mob.type('.item-row:nth-child(2) .i-name', 'يارا كاندي 20 مل');
  await mob.type('.item-row:nth-child(2) .i-qty', '2');
  await mob.type('.item-row:nth-child(2) .i-price', '120');
  await mob.type('input[name="customer_name"]', 'أحمد سمير');
  await mob.evaluate(() => { const r = document.querySelector('input[name="method"][value="instapay"]'); if (r) { r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); } });
  await sleep(400);
  console.log('default paid =', await mob.$eval('#paidAmount', (el) => el.value), '| total =', await mob.$eval('input[name="amount"]', (el) => el.value));
  await shot(mob, 'form-default-full');

  // المدفوع = 100، والباقي يظهر لوحده
  await mob.$eval('#paidAmount', (el) => { el.value = '100'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await sleep(250);
  console.log('form state =', JSON.stringify(await mob.evaluate(() => ({
    amount: document.querySelector('input[name="amount"]').value,
    paid: document.getElementById('paidAmount').value,
    remain: document.getElementById('remainLine').textContent.trim(),
  }))));
  await shot(mob, 'form-partial-390');

  // ---------- 2) الفاتورة بعد الحفظ ----------
  await Promise.all([mob.waitForNavigation({ waitUntil: 'networkidle0' }), mob.$eval('#entryForm', (f) => f.submit())]);
  const api = await (await fetch(base + '/api/entries?limit=50', { headers: { authorization: 'Bearer demo-token' } })).json();
  const sale = api.entries.filter((e) => e.kind === 'sale' && e.customer_name === 'أحمد سمير').sort((a, b) => b.id - a.id)[0];
  if (!sale) { console.log('sale not found', JSON.stringify(api.entries.slice(0, 3))); process.exit(1); }
  console.log('sale', sale.id, 'total', sale.amount, 'paid', sale.paid_amount, 'flag', sale.paid);
  const invNo = '2M-2026-' + String(sale.id).padStart(4, '0');
  const invUrl = `${base}/entries/${sale.id}/invoice`;

  await mob.goto(invUrl, { waitUntil: 'networkidle0' });
  await shot(mob, 'invoice-partial-390');
  await deskView();
  await mob.goto(invUrl, { waitUntil: 'networkidle0' });
  await shot(mob, 'invoice-partial-1100');
  await mob.pdf({ path: path.join(out, `invoice-${invNo}-partial.pdf`), printBackground: true, format: 'A4', margin: { top: 0, right: 0, bottom: 0, left: 0 } });
  await mobView();
  await mob.goto(invUrl, { waitUntil: 'networkidle0' });
  console.log('pay box prefilled =', await mob.$eval('form.paybox input[name="amount"]', (el) => el.value));

  // ---------- 3) دفعة على الفاتورة ----------
  await mob.$eval('form.paybox input[name="amount"]', (el) => { el.value = '120'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await mob.type('form.paybox input[name="note"]', 'دفعة أولى كاش');
  await sleep(250);
  await shot(mob, 'paybox-390', false);
  await Promise.all([mob.waitForNavigation({ waitUntil: 'networkidle0' }), mob.$eval('form.paybox', (f) => f.submit())]);
  await shot(mob, 'invoice-after-payment-390');
  await deskView();
  await mob.goto(invUrl, { waitUntil: 'networkidle0' });
  await shot(mob, 'invoice-after-payment-1100');
  await mob.pdf({ path: path.join(out, `invoice-${invNo}-after-payment.pdf`), printBackground: true, format: 'A4', margin: { top: 0, right: 0, bottom: 0, left: 0 } });
  await mobView();

  // ---------- 4) تسديد الباقي ----------
  await mob.goto(invUrl, { waitUntil: 'networkidle0' });
  await mob.$eval('form.paybox input[name="amount"]', (el) => { el.value = '100'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await mob.type('form.paybox input[name="note"]', 'الباقي كاش');
  await Promise.all([mob.waitForNavigation({ waitUntil: 'networkidle0' }), mob.$eval('form.paybox', (f) => f.submit())]);
  await shot(mob, 'invoice-settled-390');
  await deskView();
  await mob.goto(invUrl, { waitUntil: 'networkidle0' });
  await shot(mob, 'invoice-settled-1100');
  await mob.pdf({ path: path.join(out, `invoice-${invNo}-settled.pdf`), printBackground: true, format: 'A4', margin: { top: 0, right: 0, bottom: 0, left: 0 } });
  await mobView();

  // ---------- 5) صفحة الحركة + صفحة العميل ----------
  await mob.goto(`${base}/entries/${sale.id}`, { waitUntil: 'networkidle0' });
  await shot(mob, 'entry-with-payments-390');
  const sum = await (await fetch(base + '/api/summary', { headers: { authorization: 'Bearer demo-token' } })).json();
  const cust = sum.customers.find((c) => c.name === 'أحمد سمير');
  console.log('customer balance after settling =', cust && cust.balance);
  console.log('summary =', JSON.stringify(sum.summary));
  await mob.goto(`${base}/customers/${cust.id}`, { waitUntil: 'networkidle0' });
  await shot(mob, 'customer-settled-390');

  // ---------- 6) فورم المشتريات بأصناف ----------
  await mob.goto(base + '/entries/new?kind=purchase', { waitUntil: 'networkidle0' });
  await mob.type('.item-row:nth-child(1) .i-name', 'كحول 96%');
  await mob.type('.item-row:nth-child(1) .i-qty', '5');
  await mob.type('.item-row:nth-child(1) .i-price', '30');
  await mob.evaluate(() => document.getElementById('addItem').click());
  await mob.type('.item-row:nth-child(2) .i-name', 'أزايز 50 مل');
  await mob.type('.item-row:nth-child(2) .i-qty', '10');
  await mob.type('.item-row:nth-child(2) .i-price', '12');
  await sleep(400);
  console.log('purchase total =', await mob.$eval('input[name="amount"]', (el) => el.value));
  await shot(mob, 'purchase-items-390');

  await browser.close();
  srv.kill();
  console.log('done');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
