'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const out = '/downloads/2m-abdo-160';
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
const grab = async (page, needle) => page.evaluateHandle((n) => [...document.querySelectorAll('section.card')].find((c) => c.innerText.includes(n)), needle);
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  await page.setCookie(...readCookies('/tmp/cj2.txt'));
  await page.setViewport({ width: 390, height: 1000, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto(BASE + '/entries/57', { waitUntil: 'networkidle0' });
  if ((await page.title()).includes('دخول')) { console.log('NOT SIGNED IN'); await browser.close(); process.exit(1); }
  const text = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
  console.log('ENTRY PAGE:', text.slice(0, 900));
  for (const [needle, file] of [['الأصناف', 'items.png'], ['التكلفة والهامش', 'cost.png'], ['الخلطة (زيوت الزجاجة)', 'mix.png']]) {
    const h = await grab(page, needle);
    const el = h.asElement();
    if (!el) { console.log('missing card', needle); continue; }
    await el.scrollIntoView();
    await new Promise((r) => setTimeout(r, 200));
    await el.screenshot({ path: `${out}/${file}` });
  }
  await page.goto(BASE + '/', { waitUntil: 'networkidle0' });
  const dash = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
  console.log('DASH:', dash.slice(0, 700));
  await page.screenshot({ path: out + '/dash.png', fullPage: true });
  await page.goto(BASE + '/customers/9', { waitUntil: 'networkidle0' });
  const cust = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
  console.log('CUST9:', cust.slice(0, 900));
  await page.screenshot({ path: out + '/customer.png', fullPage: true });
  await browser.close();
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
