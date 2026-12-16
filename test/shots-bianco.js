'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const path = require('path');
const out = '/downloads/2m-bianco';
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
  const cookies = readCookies('/tmp/cj2.txt');
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  await page.setCookie(...cookies);
  await page.setViewport({ width: 390, height: 1000, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  for (const [u, name] of [['/customers/10', 'customer-order-390'], ['/entries/33', 'purchase33-390'], ['/', 'home-390'], ['/partners', 'partners-390']]) {
    await page.goto(BASE + u, { waitUntil: 'networkidle0' });
    if ((await page.title()).includes('دخول')) { console.log('NOT SIGNED IN'); await browser.close(); process.exit(1); }
    await new Promise((r) => setTimeout(r, 350));
    await page.screenshot({ path: path.join(out, name + '.png'), fullPage: true });
    console.log('shot', name);
  }
  await page.setViewport({ width: 1100, height: 1400, deviceScaleFactor: 1 });
  for (const [u, name] of [['/customers/10', 'customer-order-1100'], ['/entries/33', 'purchase33-1100']]) {
    await page.goto(BASE + u, { waitUntil: 'networkidle0' });
    await new Promise((r) => setTimeout(r, 350));
    await page.screenshot({ path: path.join(out, name + '.png'), fullPage: true });
    console.log('shot', name);
  }
  await browser.close();
  console.log('done');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
