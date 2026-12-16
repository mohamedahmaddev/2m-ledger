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
  await page.evaluate(() => {
    const f = document.querySelector('input[name="customer_name"]');
    f.parentNode.querySelector('.sel-btn').click();
  });
  await new Promise((r) => setTimeout(r, 400));
  const info = await page.evaluate(() => {
    const p = document.querySelector('.picker-panel');
    const l = document.querySelector('.picker-list');
    const row = document.querySelector('.picker-row');
    const r = (el) => { const b = el.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; };
    return {
      theme: document.documentElement.getAttribute('data-theme'),
      panel: r(p), panelBg: getComputedStyle(p).backgroundColor, panelZ: getComputedStyle(p.parentNode).zIndex,
      list: r(l), row: row ? r(row) : null, rowCount: document.querySelectorAll('.picker-row').length,
      listScroll: l.scrollHeight, panelMaxH: getComputedStyle(p).maxHeight,
    };
  });
  console.log(JSON.stringify(info, null, 1));
  await browser.close();
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
