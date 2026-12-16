'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const out = '/downloads/2m-margin-rule';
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
  await page.setViewport({ width: 390, height: 1000, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto(BASE + '/entries/55', { waitUntil: 'networkidle0' });
  if ((await page.title()).includes('دخول')) { console.log('NOT SIGNED IN'); await browser.close(); process.exit(1); }
  const card = await page.evaluateHandle(() => [...document.querySelectorAll('section.card')].find((c) => c.innerText.includes('التكلفة والهامش')));
  await card.asElement().scrollIntoView();
  await new Promise((r) => setTimeout(r, 200));
  await card.asElement().screenshot({ path: out + '/incomplete-cost.png' });
  console.log('55:', await page.evaluate(() => [...document.querySelectorAll('section.card')].find((c) => c.innerText.includes('التكلفة والهامش')).innerText.replace(/\s+/g, ' ')));
  // فاتورة مكتملة التكلفة: بروحين 48
  await page.goto(BASE + '/entries/48', { waitUntil: 'networkidle0' });
  console.log('48:', await page.evaluate(() => { const c = [...document.querySelectorAll('section.card')].find((x) => x.innerText.includes('التكلفة والهامش')); return c ? c.innerText.replace(/\s+/g, ' ') : 'no card'; }));
  const card2 = await page.evaluateHandle(() => [...document.querySelectorAll('section.card')].find((c) => c.innerText.includes('التكلفة والهامش')));
  if (card2.asElement()) {
    await card2.asElement().scrollIntoView();
    await new Promise((r) => setTimeout(r, 200));
    await card2.asElement().screenshot({ path: out + '/complete-cost.png' });
  }
  await browser.close();
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
