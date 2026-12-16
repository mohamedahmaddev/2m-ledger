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
  await page.goto(BASE + '/entries/166/invoice', { waitUntil: 'networkidle0' });
  const info = await page.evaluate(() => {
    var s = document.querySelector('.sheet');
    var px = (v) => Math.round(v / (96 / 25.4) * 10) / 10;
    var out = {};
    ['header', 'main', 'footer', '.meta', 'table', 'thead', '.totals', '.paid', '.note', '.signs', '.footrow'].forEach(function (sel) {
      var n = s.querySelector(sel);
      if (n) out[sel] = { px: Math.round(n.getBoundingClientRect().height), mm: px(n.getBoundingClientRect().height) };
    });
    out.sheet = { px: s.getBoundingClientRect().height, mm: px(s.getBoundingClientRect().height) };
    out.mainPad = getComputedStyle(s.querySelector('main')).padding;
    return out;
  });
  console.log(JSON.stringify(info, null, 1));
  await browser.close();
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
