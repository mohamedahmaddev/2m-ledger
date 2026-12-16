'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const out = '/downloads/2m-invoice-onepage';
const BASE = 'http://localhost:3999';
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto(BASE + '/login', { waitUntil: 'networkidle0' });
  await page.type('input[name="username"]', 'mohamed');
  await page.type('input[name="password"]', 'ledger1234');
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('button[type="submit"]')]);
  for (const [id, name] of [[267, 'mobile-15'], [270, 'mobile-45']]) {
    await page.goto(`${BASE}/entries/${id}/invoice`, { waitUntil: 'networkidle0' });
    await new Promise((r) => setTimeout(r, 400));
    const info = await page.evaluate(() => {
      const sheets = document.querySelectorAll('.sheet');
      const b = sheets[0].getBoundingClientRect();
      return { sheets: sheets.length, firstBottom: Math.round(b.bottom), vh: window.innerHeight, scrollH: document.body.scrollHeight };
    });
    console.log(name, JSON.stringify(info));
    await page.screenshot({ path: `${out}/${name}.png`, fullPage: false });
  }
  await browser.close();
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
