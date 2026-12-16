'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const out = '/downloads/2m-abdo-final';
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
  await page.setViewport({ width: 900, height: 1200, deviceScaleFactor: 2 });
  await page.goto(BASE + '/entries/57/invoice', { waitUntil: 'networkidle0' });
  if ((await page.title()).includes('دخول')) { console.log('NOT SIGNED IN'); await browser.close(); process.exit(1); }
  await new Promise(r => setTimeout(r, 700));
  console.log('INVOICE TEXT:', await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 700)));
  await page.emulateMediaType('print');
  await new Promise(r => setTimeout(r, 300));
  await page.pdf({ path: out + '/invoice.pdf', printBackground: true, preferCSSPageSize: true });
  await page.emulateMediaType('screen');
  await page.setViewport({ width: 390, height: 1000, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto(BASE + '/entries/57', { waitUntil: 'networkidle0' });
  await new Promise(r => setTimeout(r, 500));
  console.log('ENTRY TEXT:', await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 900)));
  for (const [needle, file] of [['الأصناف', 'items.png'], ['التكلفة والهامش', 'cost.png'], ['الخلطة', 'mix.png']]) {
    const h = await page.evaluateHandle((n) => [...document.querySelectorAll('section.card')].find(c => c.querySelector('h2') && c.querySelector('h2').innerText.includes(n)), needle);
    const el = h.asElement();
    if (!el) { console.log('missing', needle); continue; }
    await el.scrollIntoView(); await new Promise(r => setTimeout(r, 150));
    await el.screenshot({ path: `${out}/${file}` });
  }
  await page.goto(BASE + '/partners', { waitUntil: 'networkidle0' });
  const cards = await page.evaluate(() => [...document.querySelectorAll('section.card')].map(c => c.innerText.replace(/\s+/g, ' ')).filter(t => t.includes('حجاج') || t.includes('محمد أحمد')).slice(0, 3));
  console.log('PARTNERS PAGE:', JSON.stringify(cards).slice(0, 600));
  await page.screenshot({ path: out + '/partners.png', fullPage: true });
  await browser.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
