'use strict';
// صورة سطر «صافي الحساب» في صفحة الشركاء — نسخة pglite مؤقتة بأسماء محمد الحقيقية
const puppeteer = require('puppeteer-core');
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const DIR = '/tmp/2m-net-demo';
const PORT = 3216;
const env = {
  ...process.env, PGLITE_DIR: DIR, SESSION_SECRET: 'demo-secret', SEED_OWNER_PASSWORD: 'demo1234',
  SEED_OWNER_USERNAME: 'mohamed', SEED_OWNER_NAME: 'محمد أحمد', SEED_PARTNER_NAME: 'محمد حجاج',
  API_TOKEN: 'demo-token', PORT: String(PORT),
};
const out = '/downloads/2m-net-demo';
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

  // سحب 680 من الصندوق زي اللي حصل النهاردة
  await page.goto(base + '/entries/new', { waitUntil: 'networkidle0' });
  await page.evaluate(() => {
    const r = document.querySelector('input[name="kind"][value="withdrawal"]');
    r.checked = true;
    r.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await sleep(200);
  await page.type('input[name="amount"]', '680');
  await page.type('input[name="note"]', 'محمد أحمد خد 680 ج.م من كاش الصندوق');
  await sleep(200);
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.$eval('#entryForm', (f) => f.submit())]);

  await page.goto(base + '/partners', { waitUntil: 'networkidle0' });
  await sleep(300);
  await page.screenshot({ path: path.join(out, 'partners-net-390.png'), fullPage: true });
  console.log('shot partners-net-390');
  await page.setViewport({ width: 1100, height: 1400, deviceScaleFactor: 1 });
  await page.goto(base + '/partners', { waitUntil: 'networkidle0' });
  await sleep(300);
  await page.screenshot({ path: path.join(out, 'partners-net-1100.png'), fullPage: true });
  console.log('shot partners-net-1100');
  await page.goto(base + '/', { waitUntil: 'networkidle0' });
  await sleep(300);
  await page.screenshot({ path: path.join(out, 'home-partners-1100.png'), fullPage: true });
  console.log('shot home-partners-1100');

  await browser.close();
  srv.kill();
  console.log('done');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
