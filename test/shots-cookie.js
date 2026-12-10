'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');

const base = process.env.BASE_URL || 'https://2m-ledger.netlify.app';
const out = process.env.OUT || '/downloads/2m-ledger-live3';
const jar = process.env.JAR || '/tmp/cj.txt';
fs.mkdirSync(out, { recursive: true });

const cookies = fs.readFileSync(jar, 'utf8').split('\n')
  .filter((l) => l && (!l.startsWith('#') || l.startsWith('#HttpOnly_')))
  .map((l) => l.split('\t'))
  .filter((p) => p.length >= 7)
  .map((p) => ({ name: p[5], value: p[6], url: base, httpOnly: true, secure: true }));

(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.setCookie(...cookies);
  const shot = async (name) => {
    await new Promise((r) => setTimeout(r, 700));
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `${out}/${name}.png` });
    console.log('shot', name);
  };

  await page.goto(base + '/login', { waitUntil: 'networkidle0' });
  await shot('01-login');
  await page.goto(base + '/', { waitUntil: 'networkidle0' });
  await shot('02-dashboard');
  for (const [name, p] of [['03-entries', '/entries'], ['04-entry-new', '/entries/new'], ['05-partners', '/partners'], ['06-reports', '/reports'], ['07-settings', '/settings'], ['08-customers', '/customers']]) {
    await page.goto(base + p, { waitUntil: 'networkidle0' });
    await shot(name);
  }
  // filled sale form (not submitted)
  await page.goto(base + '/entries/new', { waitUntil: 'networkidle0' });
  await page.type('input[name="amount"]', '450');
  await page.type('input[name="customer_name"]', 'أحمد');
  await page.evaluate(() => {
    const paid = document.querySelector('input[name="paid"]');
    if (paid && !paid.checked) paid.click();
    const m = document.querySelector('input[name="method"][value="vodafone"]');
    if (m && !m.checked) m.click();
  });
  await page.type('input[name="note"]', 'برفان بلو دي شانل');
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('09-sale-filled');
  await browser.close();
  console.log('done', out);
})().catch((e) => { console.error(e); process.exit(1); });
