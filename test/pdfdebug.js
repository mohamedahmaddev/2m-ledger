'use strict';
const puppeteer = require('puppeteer-core');
const BASE = 'http://localhost:3999';
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1200, height: 900 });
  await page.goto(BASE + '/login', { waitUntil: 'networkidle0' });
  await page.type('input[name="username"]', 'mohamed');
  await page.type('input[name="password"]', 'ledger1234');
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('button[type="submit"]')]);
  await page.goto(BASE + '/entries/167/invoice', { waitUntil: 'networkidle0' });
  const info = await page.evaluate(() => {
    var sheets = document.querySelectorAll('.sheet');
    var s = sheets[0];
    var rows = s.querySelectorAll('tbody tr');
    return {
      sheets: sheets.length,
      rowsInFirst: rows.length,
      sheetH: s.scrollHeight,
      zoom: getComputedStyle(s).zoom,
      minH: getComputedStyle(s).minHeight,
      rowH: rows[0] ? rows[0].offsetHeight : null,
      A4: 297 * 96 / 25.4,
      d: s.dataset.d,
    };
  });
  console.log(JSON.stringify(info, null, 1));
  await browser.close();
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
