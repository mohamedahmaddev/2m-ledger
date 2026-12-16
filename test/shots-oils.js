'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const path = require('path');
const out = '/downloads/2m-oils';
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
  for (const [w, name, mobile] of [[390, 'stock-390', true], [1100, 'stock-1100', false]]) {
    await page.setViewport({ width: w, height: mobile ? 1000 : 1200, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile });
    await page.goto(BASE + '/stock', { waitUntil: 'networkidle0' });
    if ((await page.title()).includes('دخول')) { console.log('NOT SIGNED IN'); await browser.close(); process.exit(1); }
    await page.evaluate(() => {
      const els = Array.from(document.querySelectorAll('*'));
      const hit = els.find((e) => e.children.length === 0 && (e.textContent || '').trim() === 'سيلفر ماونتن');
      if (hit) hit.scrollIntoView({ block: 'center' });
    });
    await new Promise((r) => setTimeout(r, 400));
    await page.screenshot({ path: path.join(out, name + '.png') });
    console.log('shot', name);
  }
  await browser.close();
  console.log('done');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
