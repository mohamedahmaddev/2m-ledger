'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');

const base = process.env.BASE_URL;
const pass = process.env.OWNER_PASSWORD;
const out = process.env.OUT || '/downloads/2m-ledger-live';
fs.mkdirSync(out, { recursive: true });

(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const shot = async (name) => {
    await new Promise((r) => setTimeout(r, 400));
    await page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
    console.log('shot', name);
  };
  await page.goto(base + '/login', { waitUntil: 'networkidle0' });
  await shot('01-login');
  await page.type('input[name="username"]', 'mohamed');
  await page.type('input[name="password"]', pass);
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('button[type="submit"]')]);
  await shot('02-dashboard');
  for (const [name, p] of [['03-entries', '/entries'], ['04-entry-new', '/entries/new'], ['05-partners', '/partners'], ['06-reports', '/reports'], ['07-settings', '/settings'], ['08-customers', '/customers']]) {
    await page.goto(base + p, { waitUntil: 'networkidle0' });
    await shot(name);
  }
  await browser.close();
  console.log('done', out);
})().catch((e) => { console.error(e); process.exit(1); });
