'use strict';
// صور لخانة «رأس مال افتتاحي» الجديدة — على نسخة pglite مؤقتة
const puppeteer = require('puppeteer-core');
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const DIR = '/tmp/2m-open-demo';
const PORT = 3215;
const env = { ...process.env, PGLITE_DIR: DIR, SESSION_SECRET: 'demo-secret', SEED_OWNER_PASSWORD: 'demo1234', SEED_OWNER_USERNAME: 'mohamed', API_TOKEN: 'demo-token', PORT: String(PORT) };
const out = '/downloads/2m-opening-demo';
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
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 1000, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto(base + '/login', { waitUntil: 'networkidle0' });
  await page.type('input[name="username"]', 'mohamed');
  await page.type('input[name="password"]', 'demo1234');
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.$eval('form', (f) => f.submit())]);

  await page.goto(base + '/entries/new', { waitUntil: 'networkidle0' });
  await sleep(300);
  await page.screenshot({ path: path.join(out, 'form-kinds-390.png'), fullPage: true });
  console.log('shot form-kinds-390');

  // اختيار «رأس مال افتتاحي»
  await page.evaluate(() => {
    const r = document.querySelector('input[name="kind"][value="opening"]');
    r.checked = true;
    r.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await sleep(300);
  const visible = await page.evaluate(() => [...document.querySelectorAll('[data-when]')]
    .filter((el) => el.style.display !== 'none')
    .map((el) => el.getAttribute('data-when')));
  console.log('visible blocks for opening:', JSON.stringify(visible));
  await page.screenshot({ path: path.join(out, 'form-opening-390.png'), fullPage: true });
  console.log('shot form-opening-390');

  // نحفظه ونتأكد إن الصفحة بتعرضه صح
  await page.type('input[name="amount"]', '500');
  await page.type('input[name="note"]', 'رأس مال افتتاحي تجريبي');
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.$eval('#entryForm', (f) => f.submit())]);
  const api = await (await fetch(base + '/api/entries?limit=5', { headers: { authorization: 'Bearer demo-token' } })).json();
  const row = api.entries.find((e) => (e.note || '') === 'رأس مال افتتاحي تجريبي');
  console.log('saved opening entry:', row && row.id, row && row.kind, row && row.amount);
  await page.goto(base + `/entries/${row.id}`, { waitUntil: 'networkidle0' });
  await page.screenshot({ path: path.join(out, 'entry-opening-390.png'), fullPage: true });
  console.log('shot entry-opening-390');
  const apiOpen = await (await fetch(base + '/api/entries?limit=5', { headers: { authorization: 'Bearer demo-token' } })).json();
  const openRow = apiOpen.entries.find((e) => (e.note || '') === 'رأس مال افتتاحي تجريبي');
  console.log('opening row:', JSON.stringify({ id: openRow.id, category: openRow.category, partner_id: openRow.partner_id, amount: openRow.amount }));
  const openHtml = await page.content();
  console.log('opening details list shows التصنيف?', /<span>التصنيف<\/span>/.test(openHtml), '| shows دفعها?', /<span>دفعها<\/span>/.test(openHtml));
  const sum = await (await fetch(base + '/api/summary', { headers: { authorization: 'Bearer demo-token' } })).json();
  console.log('cash after opening:', sum.summary.cash);

  // بيع من الفورم: لازم ميتسجلش بتصنيف ولا بشريك من الخانات المخفية
  await page.goto(base + '/entries/new', { waitUntil: 'networkidle0' });
  await page.type('.item-row:nth-child(1) .i-name', 'صنف تجريبي');
  await page.type('.item-row:nth-child(1) .i-price', '90');
  await page.type('input[name="customer_name"]', 'عميل تجريبي');
  await sleep(300);
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.$eval('#entryForm', (f) => f.submit())]);
  const api2 = await (await fetch(base + '/api/entries?limit=5', { headers: { authorization: 'Bearer demo-token' } })).json();
  const saleRow = api2.entries.find((e) => e.customer_name === 'عميل تجريبي');
  console.log('sale row:', JSON.stringify({ id: saleRow && saleRow.id, amount: saleRow && saleRow.amount, category: saleRow && saleRow.category, partner_id: saleRow && saleRow.partner_id, paid_amount: saleRow && saleRow.paid_amount }));
  await page.goto(base + `/entries/${saleRow.id}`, { waitUntil: 'networkidle0' });
  const saleHtml = await page.content();
  console.log('sale details list shows التصنيف?', /<span>التصنيف<\/span>/.test(saleHtml), '| shows دفعها?', /<span>دفعها<\/span>/.test(saleHtml));
  await page.screenshot({ path: path.join(out, 'entry-sale-390.png'), fullPage: true });

  await browser.close();
  srv.kill();
  console.log('done');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
