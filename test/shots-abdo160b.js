'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const out = '/downloads/2m-abdo-160';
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
  await page.goto(BASE + '/entries/57', { waitUntil: 'networkidle0' });
  const h = await page.evaluateHandle(() => [...document.querySelectorAll('section.card')].find((c) => c.querySelector('h2') && c.querySelector('h2').innerText.includes('الخلطة')));
  const el = h.asElement();
  await el.scrollIntoView(); await new Promise(r=>setTimeout(r,200));
  await el.screenshot({ path: out + '/mix.png' });
  console.log('MIX CARD TEXT:', await el.evaluate((n)=>n.innerText.replace(/\s+/g,' ').slice(0,260)));
  await page.goto(BASE + '/entries/57/invoice', { waitUntil: 'networkidle0' });
  console.log('INVOICE:', await page.evaluate(()=>document.body.innerText.replace(/\s+/g,' ').slice(0,600)));
  await page.screenshot({ path: out + '/invoice.png', fullPage: true });
  await page.goto(BASE + '/stock', { waitUntil: 'networkidle0' });
  const st = await page.evaluate(() => [...document.querySelectorAll('section.card')].map(c=>c.innerText.replace(/\s+/g,' ')).filter(t=>/كاريزما|^2M|BMW/.test(t)).slice(0,4));
  console.log('STOCK:', JSON.stringify(st).slice(0,500));
  await browser.close();
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
