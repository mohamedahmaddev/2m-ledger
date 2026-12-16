'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const path = require('path');
const out = '/downloads/2m-haggag-settled';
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
  await page.goto(BASE + '/entries/43', { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 350));
  await page.screenshot({ path: path.join(out, 'repay310-390.png') });
  console.log('shot repay310-390');
  await page.goto(BASE + '/', { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 350));
  await page.screenshot({ path: path.join(out, 'home-390.png') });
  console.log('shot home-390');
  await page.setViewport({ width: 1100, height: 1200, deviceScaleFactor: 1 });
  await page.goto(BASE + '/partners', { waitUntil: 'networkidle0' });
  await page.evaluate(() => {
    const els = Array.from(document.querySelectorAll('*'));
    const hit = els.find((e) => e.children.length === 0 && (e.textContent || '').trim() === 'محمد حجاج');
    if (hit) hit.scrollIntoView({ block: 'start' });
  });
  await new Promise((r) => setTimeout(r, 400));
  await page.screenshot({ path: path.join(out, 'partners-haggag-1100.png') });
  console.log('shot partners-haggag-1100');
  await browser.close();
  console.log('done');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
