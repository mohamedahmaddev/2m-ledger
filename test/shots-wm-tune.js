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
  for (const op of ['0.10', '0.14', '0.18']) {
    await page.goto('http://127.0.0.1:3999/entries/34/invoice', { waitUntil: 'networkidle0' });
    await new Promise(r => setTimeout(r, 500));
    await page.addStyleTag({ content: `.wm { opacity: ${op} !important; }` });
    await page.emulateMediaType('print');
    await new Promise(r => setTimeout(r, 400));
    await page.pdf({ path: `${out}/tune-${op}.pdf`, printBackground: true, preferCSSPageSize: true });
    console.log('pdf for opacity', op, 'sheets', await page.$$eval('.sheet', e => e.length));
    await page.emulateMediaType('screen');
  }
  await browser.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
