'use strict';
const puppeteer = require('puppeteer-core');
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  page.on('console', m => console.log('CONSOLE', m.type(), m.text().slice(0,200)));
  page.on('pageerror', e => console.log('PAGEERROR', String(e).slice(0,300)));
  await page.setViewport({ width: 900, height: 1200, deviceScaleFactor: 2 });
  await page.goto('http://127.0.0.1:3999/login', { waitUntil: 'networkidle0' });
  await page.type('input[name="username"]', 'mohamed');
  await page.type('input[name="password"]', 'ledger1234');
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('button[type="submit"]')]);
  await page.goto('http://127.0.0.1:3999/entries/34/invoice', { waitUntil: 'networkidle0' });
  await new Promise(r => setTimeout(r, 900));
  const dbg = await page.evaluate(() => {
    const sheet = document.querySelector('.sheet');
    const wm = sheet && sheet.querySelector('.wm');
    const img = wm && wm.querySelector('.wm-logo');
    const main = sheet && sheet.querySelector('main');
    const footer = sheet && sheet.querySelector('footer');
    return {
      hasSheet: !!sheet, hasWm: !!wm, hasImg: !!img, hasMain: !!main, hasFooter: !!footer,
      imgNatural: img ? img.naturalWidth : null,
      wmTop: wm ? wm.style.top : null,
      inlineScript: !!document.querySelector('script'),
      scriptTail: (document.scripts[document.scripts.length-1].textContent || '').slice(-160)
    };
  });
  console.log(JSON.stringify(dbg, null, 1));
  await browser.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
