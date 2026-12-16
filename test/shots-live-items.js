'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const base = 'https://tarkeeba.alwaysdata.net';
const out = '/downloads/2m-items-live';
fs.mkdirSync(out, { recursive: true });
const cookies = fs.readFileSync('/tmp/cj2.txt', 'utf8').split('\n')
  .filter((l) => l && !l.startsWith('# ') && l.includes('\t'))
  .map((l) => l.replace(/^#HttpOnly_/, '').split('\t'))
  .filter((p) => p.length >= 7)
  .map((p) => ({ name: p[5], value: p[6], domain: p[0], path: p[2], secure: true, httpOnly: true }));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'] });
  // الفورم على الموبايل: صنفين مكتوبين من غير ما يتحفظ أي حاجة
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.setCookie(...cookies);
  await page.goto(base + '/ledger/entries/new', { waitUntil: 'networkidle0' });
  await page.type('.item-row:nth-child(1) .i-name', 'بلو دى شانل 10 مل');
  await page.type('.item-row:nth-child(1) .i-price', '80');
  await page.evaluate(() => document.getElementById('addItem').click());
  await page.type('.item-row:nth-child(2) .i-name', 'يارا كاندي 20 مل');
  await page.type('.item-row:nth-child(2) .i-qty', '2');
  await page.type('.item-row:nth-child(2) .i-price', '120');
  await sleep(300);
  const total = await page.$eval('input[name="amount"]', (el) => el.value);
  console.log('live form total:', total, '| rows:', await page.$$eval('.item-row', (r) => r.length));
  await page.screenshot({ path: `${out}/form-live-390.png`, fullPage: true });
  await page.close();
  // الفاتورة الحقيقية على الموبايل
  const inv = await browser.newPage();
  await inv.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await inv.setCookie(...cookies);
  await inv.goto(base + '/ledger/entries/23/invoice', { waitUntil: 'networkidle0' });
  await sleep(500);
  await inv.screenshot({ path: `${out}/invoice23-live-390.png`, fullPage: true });
  await inv.close();
  // نفس الفاتورة للطباعة A4 بالألوان
  const pr = await browser.newPage();
  await pr.setViewport({ width: 1100, height: 900, deviceScaleFactor: 2 });
  await pr.setCookie(...cookies);
  await pr.goto(base + '/ledger/entries/23/invoice', { waitUntil: 'networkidle0' });
  await pr.emulateMediaType('print');
  await pr.pdf({ path: `${out}/invoice23-live-print.pdf`, format: 'A4', printBackground: false, preferCSSPageSize: true });
  console.log('print pdf written');
  await pr.close();
  await browser.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
