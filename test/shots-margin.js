'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const out = '/downloads/2m-margin';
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
  await page.setViewport({ width: 390, height: 1400, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto(BASE + '/stock', { waitUntil: 'networkidle0' });
  if ((await page.title()).includes('دخول')) { console.log('NOT SIGNED IN'); await browser.close(); process.exit(1); }
  // قص الكروت بتاعة الفواحات اللي ليها تكلفة
  const cards = await page.$$('section.card');
  let n = 0;
  for (const card of cards) {
    const txt = await page.evaluate((el) => el.innerText.replace(/\s+/g, ' '), card);
    if (/فواحة (بركان|بروحين|قلة خشبي فاتح|خشبي دائري|قنبلة|دب)/.test(txt) && txt.includes('تكلفة الوحدة')) {
      await card.scrollIntoView();
      await new Promise((r) => setTimeout(r, 150));
      n += 1;
      await card.screenshot({ path: `${out}/stock-${n}.png` });
      console.log('CARD', n, txt.slice(0, 160));
    }
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await new Promise((r) => setTimeout(r, 200));
  await page.screenshot({ path: out + '/stock-top.png' });
  // صفحة فاتورة فيها هامش
  await page.goto(BASE + '/entries/48', { waitUntil: 'networkidle0' });
  await page.screenshot({ path: out + '/sale-48.png' });
  await page.goto(BASE + '/entries/28', { waitUntil: 'networkidle0' });
  await page.screenshot({ path: out + '/sale-28.png' });
  const info = await page.evaluate(() => document.body.innerText.match(/الهامش على الفاتورة[\s\S]{0,200}/)?.[0] || 'none');
  console.log('SALE28', info.replace(/\n/g, ' | '));
  await browser.close();
  console.log('saved', n);
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
