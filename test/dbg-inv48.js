'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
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
  await page.setViewport({ width: 900, height: 1200, deviceScaleFactor: 1 });
  await page.goto(BASE + '/entries/48/invoice', { waitUntil: 'networkidle0' });
  await new Promise(r => setTimeout(r, 900));
  const info = await page.evaluate(() => {
    const A4 = 297 * 96 / 25.4;
    const sheets = [...document.querySelectorAll('.sheet')];
    const s = sheets[0];
    return {
      A4: Math.round(A4),
      sheets: sheets.length,
      firstSheetH: Math.round(s.getBoundingClientRect().height),
      zoom: getComputedStyle(s).zoom,
      tbodies: s.querySelectorAll('tbody').length,
      firstTbodyRows: s.querySelector('tbody') ? s.querySelector('tbody').children.length : 0,
      pays: !!s.querySelector('.pays'),
      pageText: sheets.map(x => x.innerText.replace(/\s+/g,' ').slice(0, 60)),
    };
  });
  console.log(JSON.stringify(info, null, 1));
  await browser.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
