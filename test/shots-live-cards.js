'use strict';
// صورة حقيقية من الموقع الحقيقي: بنستخدم كوكي الجلسة اللي معانا (مش بنطبعه)
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const path = require('path');
const out = '/downloads/2m-live-cards';
fs.mkdirSync(out, { recursive: true });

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
    cookies.push({
      domain, path: cpath, secure: secure === 'TRUE', httpOnly: true,
      expires: Number(expires) || -1, name, value,
    });
  }
  return cookies;
}

(async () => {
  const cookies = readCookies('/tmp/cj2.txt');
  console.log('cookies loaded:', cookies.length);
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  await page.setCookie(...cookies);
  await page.setViewport({ width: 390, height: 1000, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto('https://tarkeeba.alwaysdata.net/ledger/', { waitUntil: 'networkidle0' });
  const title = await page.title();
  console.log('title:', title);
  if (title.includes('دخول')) { console.log('NOT SIGNED IN'); await browser.close(); process.exit(1); }
  await new Promise((r) => setTimeout(r, 400));
  await page.screenshot({ path: path.join(out, 'live-home-390.png'), fullPage: true });
  console.log('shot live-home-390');
  await page.setViewport({ width: 1100, height: 1400, deviceScaleFactor: 1 });
  await page.goto('https://tarkeeba.alwaysdata.net/ledger/', { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 400));
  await page.screenshot({ path: path.join(out, 'live-home-1100.png'), fullPage: true });
  console.log('shot live-home-1100');
  await page.goto('https://tarkeeba.alwaysdata.net/ledger/partners', { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 400));
  await page.screenshot({ path: path.join(out, 'live-partners-1100.png'), fullPage: true });
  console.log('shot live-partners-1100');
  await page.setViewport({ width: 390, height: 1000, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto('https://tarkeeba.alwaysdata.net/ledger/partners', { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 400));
  await page.screenshot({ path: path.join(out, 'live-partners-390.png'), fullPage: true });
  console.log('shot live-partners-390');
  await browser.close();
  console.log('done');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
