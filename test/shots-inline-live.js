'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const out = '/downloads/2m-inline-edit';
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
  await page.goto(BASE + '/stock', { waitUntil: 'networkidle0' });
  if ((await page.title()).includes('دخول')) { console.log('NOT SIGNED IN'); await browser.close(); process.exit(1); }
  const res = await page.evaluate(async () => {
    const cards = [...document.querySelectorAll('section.card')];
    const card = cards.find((c) => c.innerText.includes('فواحة دب'));
    if (!card) return { err: 'no card', titles: cards.map((c) => (c.querySelector('h2') || {}).innerText || '').slice(0, 12), count: cards.length };
    card.scrollIntoView({ block: 'center' });
    const d = card.querySelector('details');
    d.open = true;
    d.dataset.testid = 'open';
    await new Promise((r) => setTimeout(r, 150));
    const y0 = window.scrollY;
    const url0 = location.href;
    const f = card.querySelector('form[action$="/edit"]');
    // حفظ بنفس القيم: بيختبر الحفظ في المكان من غير ما نغيّر بياناته
    f.querySelector('button[type="submit"]').click();
    await new Promise((r) => setTimeout(r, 1200));
    return {
      y0, y1: window.scrollY, sameUrl: url0 === location.href,
      h2: card.querySelector('h2').innerText,
      saved: (card.querySelector('.inline-saved') || {}).textContent,
      open: card.querySelector('details').open,
      kv: card.querySelector('.kv').innerText.replace(/\n/g, ' | '),
    };
  });
  console.log(JSON.stringify(res));
  await new Promise((r) => setTimeout(r, 200));
  await page.screenshot({ path: out + '/inline-live.png' });
  await browser.close();
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
