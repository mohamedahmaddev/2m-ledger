'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const path = require('path');
const out = '/downloads/2m-stocklink';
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
  // اختار نوع الشراء
  await page.evaluate(() => {
    const r = document.querySelector('input[name="kind"][value="purchase"]');
    if (r) { r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); }
  });
  await new Promise((r) => setTimeout(r, 200));
  // اسم موجود في المخزن
  await page.type('.item-row .i-name', 'خامات وزيوت', { delay: 20 });
  await page.type('.item-row .i-qty', '2', { delay: 20 });
  await page.type('.item-row .i-price', '6.5', { delay: 20 });
  await new Promise((r) => setTimeout(r, 300));
  await page.screenshot({ path: path.join(out, 'form-matched-390.png') });
  console.log('shot form-matched-390');
  // اسم مش موجود
  await page.evaluate(() => { const n = document.querySelector('.item-row .i-name'); n.value = ''; n.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.type('.item-row .i-name', 'سرنجة 10 مل', { delay: 20 });
  await new Promise((r) => setTimeout(r, 300));
  await page.screenshot({ path: path.join(out, 'form-missing-390.png') });
  console.log('shot form-missing-390');
  await page.goto(BASE + '/stock', { waitUntil: 'networkidle0' });
  await page.evaluate(() => {
    const els = Array.from(document.querySelectorAll('h2'));
    const hit = els.find((e) => (e.textContent || '').trim() === 'سرنجات قياس');
    if (hit) hit.scrollIntoView({ block: 'center' });
  });
  await new Promise((r) => setTimeout(r, 300));
  await page.screenshot({ path: path.join(out, 'stock-390.png') });
  console.log('shot stock-390');
  await browser.close();
  console.log('done');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
