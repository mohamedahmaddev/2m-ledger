'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const path = require('path');
const out = '/downloads/2m-stocklink2';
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
  await page.goto(BASE + '/entries/new', { waitUntil: 'networkidle0' });
  if ((await page.title()).includes('دخول')) { console.log('NOT SIGNED IN'); await browser.close(); process.exit(1); }
  await page.evaluate(() => {
    const r = document.querySelector('input[name="kind"][value="purchase"]');
    if (r) { r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); }
  });
  await new Promise((r) => setTimeout(r, 200));
  await page.type('.item-row .i-name', 'خامات وزيوت', { delay: 15 });
  await page.type('.item-row .i-qty', '2', { delay: 15 });
  await page.type('.item-row .i-price', '6.5', { delay: 15 });
  await new Promise((r) => setTimeout(r, 300));
  await page.screenshot({ path: path.join(out, 'form-matched-390.png') });
  console.log('shot form-matched-390');
  await page.evaluate(() => { const n = document.querySelector('.item-row .i-name'); n.value = ''; n.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.type('.item-row .i-name', 'سرنجة 10 مل', { delay: 15 });
  await new Promise((r) => setTimeout(r, 300));
  await page.screenshot({ path: path.join(out, 'form-missing-390.png') });
  console.log('shot form-missing-390');
  await page.goto(BASE + '/customers/18', { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 350));
  await page.screenshot({ path: path.join(out, 'customer18-390.png') });
  console.log('shot customer18-390');
  await page.setViewport({ width: 900, height: 1200, deviceScaleFactor: 1 });
  await page.goto(BASE + '/entries/49/invoice', { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 400));
  await page.screenshot({ path: path.join(out, 'invoice49-900.png'), fullPage: true });
  console.log('shot invoice49-900');
  await browser.close();
  console.log('done');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
