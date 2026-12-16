'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const out = '/downloads/2m-dab-qonbula';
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
  await page.setViewport({ width: 390, height: 1200, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto(BASE + '/stock', { waitUntil: 'networkidle0' });
  if ((await page.title()).includes('دخول')) { console.log('NOT SIGNED IN'); await browser.close(); process.exit(1); }
  const info = await page.evaluate(() => {
    const txt = document.body.innerText;
    const rows = [...document.querySelectorAll('tr')].filter((r) => /فواحة دب|فواحة قنبلة/.test(r.innerText)).map((r) => r.innerText.replace(/\s+/g, ' ').trim());
    const m = txt.match(/قيمة المخزن[^\n]*/);
    return { rows, stock: m ? m[0] : null };
  });
  console.log(JSON.stringify(info, null, 1));
  // scroll to the فواحة دب row and shoot it in context
  await page.evaluate(() => {
    const r = [...document.querySelectorAll('tr')].find((x) => x.innerText.includes('فواحة دب'));
    if (r) r.scrollIntoView({ block: 'center' });
  });
  await new Promise((r) => setTimeout(r, 400));
  await page.screenshot({ path: out + '/stock-dab.png' });
  await page.evaluate(() => window.scrollTo(0, 0));
  await new Promise((r) => setTimeout(r, 300));
  await page.screenshot({ path: out + '/stock-top.png' });
  await browser.close();
  console.log('saved');
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
