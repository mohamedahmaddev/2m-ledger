'use strict';
const puppeteer = require('puppeteer-core');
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
  const m = await page.evaluate(() => {
    return [].slice.call(document.querySelectorAll('.sheet')).map(sheet => {
      const sRect = sheet.getBoundingClientRect();
      const main = sheet.querySelector('main'), footer = sheet.querySelector('footer');
      const blocks = [].slice.call(main.querySelectorAll('table, .totals, .inv-note, .paid, .pays, .note'));
      let lastBottom = main.getBoundingClientRect().top - sRect.top;
      const each = blocks.map(b => { const r = b.getBoundingClientRect(); return { tag: b.className || b.tagName, bottom: Math.round(r.bottom - sRect.top), h: Math.round(r.height) }; });
      each.forEach(e => { lastBottom = Math.max(lastBottom, e.bottom); });
      const footerTop = footer.getBoundingClientRect().top - sRect.top;
      return { h: Math.round(sRect.height), lastBottom: Math.round(lastBottom), footerTop: Math.round(footerTop), gapTop: +(lastBottom/sRect.height).toFixed(3), gapBottom: +(1-footerTop/sRect.height).toFixed(3), blocks: each };
    });
  });
  console.log(JSON.stringify(m, null, 1));
  await browser.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
