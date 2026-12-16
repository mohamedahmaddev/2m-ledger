'use strict';
// صور حقيقية من الموقع: زرار كشف الحساب + الكشف نفسه + الطباعة (PDF ثم صورة)
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const path = require('path');
const out = '/downloads/2m-statement';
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
    cookies.push({ domain, path: cpath, secure: secure === 'TRUE', httpOnly: true, expires: Number(expires) || -1, name, value });
  }
  return cookies;
}

(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  await page.setCookie(...readCookies('/tmp/cj2.txt'));

  await page.setViewport({ width: 390, height: 1000, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto('https://tarkeeba.alwaysdata.net/ledger/customers/5', { waitUntil: 'networkidle0' });
  console.log('customer page title:', await page.title());
  await new Promise((r) => setTimeout(r, 400));
  await page.screenshot({ path: path.join(out, 'customer-with-button-390.png'), fullPage: true });
  console.log('shot customer-with-button-390');

  await page.setViewport({ width: 1100, height: 1400, deviceScaleFactor: 1 });
  await page.goto('https://tarkeeba.alwaysdata.net/ledger/customers/5/statement', { waitUntil: 'networkidle0' });
  console.log('statement title:', await page.title());
  await new Promise((r) => setTimeout(r, 400));
  await page.screenshot({ path: path.join(out, 'statement-screen-1100.png'), fullPage: true });
  console.log('shot statement-screen-1100');

  await page.pdf({ path: path.join(out, 'statement-print.pdf'), printBackground: true, format: 'A4', margin: { top: 0, right: 0, bottom: 0, left: 0 } });
  console.log('pdf statement-print.pdf');

  await page.setViewport({ width: 390, height: 1000, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto('https://tarkeeba.alwaysdata.net/ledger/customers/5/statement', { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 400));
  await page.screenshot({ path: path.join(out, 'statement-screen-390.png'), fullPage: true });
  console.log('shot statement-screen-390');

  // وضع «اللي عليه بس»
  await page.setViewport({ width: 1100, height: 1400, deviceScaleFactor: 1 });
  await page.goto('https://tarkeeba.alwaysdata.net/ledger/customers/5/statement?due=1', { waitUntil: 'networkidle0' });
  console.log('due title:', await page.title());
  await new Promise((r) => setTimeout(r, 400));
  await page.screenshot({ path: path.join(out, 'due-screen-1100.png'), fullPage: true });
  console.log('shot due-screen-1100');
  await page.pdf({ path: path.join(out, 'due-print.pdf'), printBackground: true, format: 'A4', margin: { top: 0, right: 0, bottom: 0, left: 0 } });
  console.log('pdf due-print.pdf');

  await browser.close();
  console.log('done');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
