'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const out = '/downloads/2m-om-mohamed';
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
  await page.setViewport({ width: 390, height: 1000, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto(BASE + '/entries/50', { waitUntil: 'networkidle0' });
  await page.screenshot({ path: out + '/entry-50.png' });
  await page.goto(BASE + '/customers/10', { waitUntil: 'networkidle0' });
  await page.screenshot({ path: out + '/customer-10.png' });
  const t = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 400));
  console.log(t);
  await browser.close();
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
