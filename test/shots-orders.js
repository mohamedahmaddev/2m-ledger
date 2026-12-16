'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const out = '/downloads/2m-orders';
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
  await page.setViewport({ width: 390, height: 1100, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto(BASE + '/customers/9', { waitUntil: 'networkidle0' });
  if ((await page.title()).includes('دخول')) { console.log('NOT SIGNED IN'); await browser.close(); process.exit(1); }
  const info = await page.evaluate(() => {
    const t = document.body.innerText.replace(/\s+/g, ' ');
    const i = t.indexOf('طلبات');
    return { head: t.slice(0, 140), orders: t.slice(i, i + 420) };
  });
  console.log(JSON.stringify(info, null, 1));
  await page.evaluate(() => { const els = [...document.querySelectorAll('h2')]; const o = els.find((e) => e.innerText.trim() === 'طلبات'); if (o) o.scrollIntoView({ block: 'start' }); });
  await new Promise((r) => setTimeout(r, 250));
  await page.screenshot({ path: out + '/abdulrahman-orders.png' });
  await browser.close();
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
