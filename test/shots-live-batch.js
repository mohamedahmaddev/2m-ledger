'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const { execSync } = require('child_process');
const out = '/downloads/2m-batch';
fs.mkdirSync(out, { recursive: true });
const BASE = 'https://tarkeeba.alwaysdata.net/ledger';
function readCookies(file) {
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  const cookies = [];
  for (const line of lines) {
    if (!line) continue;
    const isHttpOnly = line.startsWith('#HttpOnly_');
    if (line.startsWith('#') && !isHttpOnly) continue;
    const parts = (isHttpOnly ? line.slice('#HttpOnly_'.length) : line).split('\t');
    if (parts.length < 7) continue;
    const [domain, , cpath, secure, expires, name, value] = parts;
    cookies.push({ domain, path: cpath, secure: secure === 'TRUE', httpOnly: true, expires: Number(expires) || -1, name, value });
  }
  return cookies;
}
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  await page.setCookie(...readCookies('/tmp/cj2.txt'));
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });

  // ١) فورم حركة جديدة: بحث العميل
  await page.goto(BASE + '/entries/new', { waitUntil: 'networkidle0' });
  if ((await page.title()).includes('دخول')) { console.log('NOT SIGNED IN'); await browser.close(); process.exit(1); }
  await page.evaluate(() => { const f = document.querySelector('input[name="customer_name"]'); f.parentNode.querySelector('.sel-btn').click(); });
  await new Promise((r) => setTimeout(r, 400));
  await page.type('.picker-input', 'محم', { delay: 40 });
  await new Promise((r) => setTimeout(r, 300));
  await page.screenshot({ path: out + '/picker-customer.png' });
  console.log('customer rows:', await page.evaluate(() => [...document.querySelectorAll('.picker-row')].map((r) => r.innerText.trim()).slice(0, 6)));
  await page.keyboard.press('Escape');

  // ٢) فلتر الحركات
  await page.goto(BASE + '/entries', { waitUntil: 'networkidle0' });
  await page.evaluate(() => { const s = document.querySelector('select[name="customer"]'); s.parentNode.querySelector('.sel-btn').click(); });
  await new Promise((r) => setTimeout(r, 400));
  await page.screenshot({ path: out + '/picker-filter.png' });
  console.log('filter rows:', await page.evaluate(() => document.querySelectorAll('.picker-row').length));
  await page.keyboard.press('Escape');

  // ٣) المخزن: التصنيف
  await page.goto(BASE + '/stock', { waitUntil: 'networkidle0' });
  await page.evaluate(() => { const s = document.querySelector('select[name="category"]'); s.parentNode.querySelector('.sel-btn').click(); });
  await new Promise((r) => setTimeout(r, 400));
  await page.screenshot({ path: out + '/picker-category.png' });
  await page.keyboard.press('Escape');

  // ٤) فاتورة على الموبايل: صفحة واحدة بدون سكرول
  await page.goto(BASE + '/entries/34/invoice', { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 600));
  const info = await page.evaluate(() => {
    const sheets = document.querySelectorAll('.sheet');
    const b = sheets[0].getBoundingClientRect();
    return { sheets: sheets.length, bottom: Math.round(b.bottom), vh: window.innerHeight, scrollH: document.body.scrollHeight };
  });
  console.log('invoice mobile:', JSON.stringify(info));
  await page.screenshot({ path: out + '/invoice-1page-mobile.png' });

  // ٥) نفس الفاتورة PDF للتأكد إنها صفحة واحدة
  await page.setViewport({ width: 1200, height: 900 });
  await page.goto(BASE + '/entries/34/invoice', { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 400));
  const pdf = out + '/live-invoice-34.pdf';
  await page.pdf({ path: pdf, format: 'A4', printBackground: true, margin: { top: 0, right: 0, bottom: 0, left: 0 } });
  console.log('pdf:', execSync(`pdfinfo "${pdf}" | grep Pages`).toString().trim());
  await browser.close();
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
