'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const base = 'https://tarkeeba.alwaysdata.net';
const out = '/downloads/2m-invoice-colour';
fs.mkdirSync(out, { recursive: true });
const cookies = fs.readFileSync('/tmp/cj2.txt', 'utf8').split('\n')
  .filter((l) => l && !l.startsWith('# ') && l.includes('\t'))
  .map((l) => l.replace(/^#HttpOnly_/, '').split('\t'))
  .filter((p) => p.length >= 7)
  .map((p) => ({ name: p[5], value: p[6], domain: p[0], path: p[2], secure: true, httpOnly: true }));
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  await page.setCookie(...cookies);
  await page.setViewport({ width: 1100, height: 900, deviceScaleFactor: 2 });
  await page.goto(base + '/ledger/entries/23/invoice', { waitUntil: 'networkidle0' });
  await page.screenshot({ path: `${out}/toolbar-1100.png`, clip: { x: 0, y: 0, width: 1100, height: 90 } });
  await page.emulateMediaType('print');
  // A: زي ما المستخدم بيطبع بالظبط (خلفيات المتصفح مقفولة افتراضياً)
  await page.pdf({ path: `${out}/invoice-colour.pdf`, format: 'A4', printBackground: false, preferCSSPageSize: true });
  // B: نفس الصفحة من غير print-color-adjust عشان نشوف الفرق
  await page.addStyleTag({ content: 'html,body,.sheet,.sheet *{-webkit-print-color-adjust:economy!important;color-adjust:economy!important;print-color-adjust:economy!important;}' });
  await page.pdf({ path: `${out}/invoice-no-color-adjust.pdf`, format: 'A4', printBackground: false, preferCSSPageSize: true });
  console.log('pdfs written');
  await browser.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
