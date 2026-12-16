'use strict';
const puppeteer = require('puppeteer-core');
const BASE = 'http://localhost:3999';
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto(BASE + '/login', { waitUntil: 'networkidle0' });
  await page.type('input[name="username"]', 'mohamed');
  await page.type('input[name="password"]', 'ledger1234');
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('button[type="submit"]')]);
  await page.goto(BASE + '/entries/new', { waitUntil: 'networkidle0' });
  await page.evaluate(() => { document.querySelector('input[name="customer_name"]').parentNode.querySelector('.sel-btn').click(); });
  await new Promise((r) => setTimeout(r, 500));
  await page.screenshot({ path: '/downloads/2m-picker-local/debug-open.png' });
  const px = await page.evaluate(() => {
    const p = document.querySelector('.picker-panel');
    const b = p.getBoundingClientRect();
    return { y: b.y, h: b.height, bottom: b.bottom, vh: window.innerHeight, vw: window.innerWidth, bodyW: document.body.getBoundingClientRect().width };
  });
  console.log(JSON.stringify(px));
  await browser.close();
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
