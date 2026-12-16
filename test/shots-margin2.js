'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const out = '/downloads/2m-margin-fix';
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
  await page.setViewport({ width: 390, height: 900, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  for (const [id, name] of [[54, 'purchase-54'], [48, 'sale-48']]) {
    await page.goto(`${BASE}/entries/${id}`, { waitUntil: 'networkidle0' });
    if ((await page.title()).includes('دخول')) { console.log('NOT SIGNED IN'); await browser.close(); process.exit(1); }
    const t = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
    console.log(name, '| margin words:', /الهامش/.test(t) ? 'HAS margin' : 'no margin', '| cost words:', /تكلفة السطر/.test(t) ? 'has cost' : 'no cost');
    await page.screenshot({ path: `${out}/${name}.png` });
  }
  await page.goto(BASE + '/stock', { waitUntil: 'networkidle0' });
  const cards = await page.$$('section.card');
  for (const card of cards) {
    const t = await page.evaluate((el) => el.innerText.replace(/\s+/g, ' '), card);
    if (t.startsWith('زارا جولد')) {
      await card.scrollIntoView();
      await new Promise((r) => setTimeout(r, 120));
      await card.screenshot({ path: out + '/oil-zara.png' });
      console.log('ZARA', t.slice(0, 120));
    }
  }
  await browser.close();
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
