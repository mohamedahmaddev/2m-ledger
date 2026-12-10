'use strict';
const puppeteer = require('puppeteer-core');
const { spawn, spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const PORT = 3210;
const dir = fs.mkdtempSync('/tmp/ledger-shots-');
const out = process.env.OUT || '/downloads/2m-ledger-shots';
fs.mkdirSync(out, { recursive: true });
const env = { ...process.env, PORT: String(PORT), PGLITE_DIR: dir, SESSION_SECRET: 'shots', API_TOKEN: 'shots-token', SEED_OWNER_PASSWORD: 'shots1234' };

(async () => {
  spawnSync(process.execPath, [path.join(__dirname, '..', 'seed.js')], { env });
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env, stdio: 'ignore' });
  const base = `http://127.0.0.1:${PORT}`;
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch(base + '/healthz'); if (r.ok) break; } catch (e) {}
    await new Promise((r) => setTimeout(r, 200));
  }
  // a little real activity so the screens show something
  const api = (body) => fetch(base + '/api/entries', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer shots-token' }, body: JSON.stringify(body) });
  await api({ kind: 'sale', amount: 450, customer: 'أحمد عبد الله', paid: true, note: 'برفان بلو دي شانل 30 مل', method: 'vodafone' });
  await api({ kind: 'sale', amount: 380, customer: 'منى سعيد', paid: false, note: 'برفان يارا كاندي', method: 'cash' });
  await api({ kind: 'sale', amount: 260, customer: 'كريم فتحي', paid: false, note: 'فواحة خشب', method: 'cash' });
  await api({ kind: 'expense', amount: 60, category: 'شحن', note: 'شحن أوردر الإسكندرية', method: 'cash' });

  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const shot = async (name, fullPage = true) => {
    await new Promise((r) => setTimeout(r, 350));
    await page.screenshot({ path: path.join(out, name + '.png'), fullPage });
    console.log('shot', name);
  };

  await page.goto(base + '/login', { waitUntil: 'networkidle0' });
  await shot('01-login');
  await page.type('input[name="username"]', 'mohamed');
  await page.type('input[name="password"]', 'shots1234');
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('button[type="submit"]')]);
  await shot('02-dashboard');
  await page.goto(base + '/entries', { waitUntil: 'networkidle0' });
  await shot('03-entries');
  await page.goto(base + '/entries/new', { waitUntil: 'networkidle0' });
  await shot('04-entry-new');
  await page.goto(base + '/customers', { waitUntil: 'networkidle0' });
  await shot('05-customers');
  const link = await page.$eval('a.grow', (a) => a.getAttribute('href'));
  await page.goto(base + link, { waitUntil: 'networkidle0' });
  await shot('06-customer');
  await page.goto(base + '/partners', { waitUntil: 'networkidle0' });
  await shot('07-partners');
  await page.goto(base + '/reports', { waitUntil: 'networkidle0' });
  await shot('08-reports');
  await page.goto(base + '/settings', { waitUntil: 'networkidle0' });
  await shot('09-settings');
  await browser.close();
  srv.kill();
  console.log('done ->', out);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
