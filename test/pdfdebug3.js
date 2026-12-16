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
  for (const id of [199, 200, 201, 202, 203, 204]) {
    await page.goto(BASE + '/entries/' + id + '/invoice', { waitUntil: 'networkidle0' });
    const info = await page.evaluate(() => {
      var sheets = document.querySelectorAll('.sheet');
      var s = sheets[0];
      var rows = s.querySelectorAll('tbody tr');
      var table = s.querySelector('table');
      return {
        sheets: sheets.length,
        rows: rows.length,
        d: s.dataset.d,
        rowH: rows[0] ? rows[0].offsetHeight : null,
        tableZoom: table ? table.style.zoom : null,
        sheetH: s.scrollHeight,
        headerH: Math.round(s.querySelector('header').getBoundingClientRect().height),
        footerH: Math.round(s.querySelector('footer').getBoundingClientRect().height),
        mainH: Math.round(s.querySelector('main').getBoundingClientRect().height),
      };
    });
    console.log(id, JSON.stringify(info));
  }
  await browser.close();
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
