'use strict';
const puppeteer = require('puppeteer-core');
const out = '/downloads/2m-watermark';
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 900, height: 1200, deviceScaleFactor: 2 });
  await page.goto('http://127.0.0.1:3999/login', { waitUntil: 'networkidle0' });
  await page.type('input[name="username"]', 'mohamed');
  await page.type('input[name="password"]', 'ledger1234');
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('button[type="submit"]')]);
  await page.goto('http://127.0.0.1:3999/entries/34/invoice', { waitUntil: 'networkidle0' });
  await new Promise(r => setTimeout(r, 900));
  const info = await page.evaluate(() => [].slice.call(document.querySelectorAll('.sheet')).map(s => {
    const wm = s.querySelector('.wm'), img = wm.querySelector('.wm-logo');
    return { top: wm.style.top, bottom: wm.style.bottom, w: img.style.width, sheets: document.querySelectorAll('.sheet').length };
  }));
  console.log(JSON.stringify(info));
  await page.emulateMediaType('print');
  await new Promise(r => setTimeout(r, 500));
  await page.pdf({ path: `${out}/place-long.pdf`, printBackground: true, preferCSSPageSize: true });
  await browser.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
