'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const out = '/downloads/2m-abdo-final';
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
  await page.goto(BASE + '/', { waitUntil: 'networkidle0' });
  console.log('DASH:', (await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '))).slice(0, 260));
  await page.screenshot({ path: out + '/dash-26.png', fullPage: true });
  await page.goto(BASE + '/stats', { waitUntil: 'networkidle0' });
  console.log('STATS:', (await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '))).slice(0, 300));
  await page.goto(BASE + '/entries/61', { waitUntil: 'networkidle0' });
  console.log('ENTRY61:', (await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '))).slice(0, 300));
  await browser.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
