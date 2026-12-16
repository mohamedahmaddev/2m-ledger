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
  for (const id of [48, 47, 44]) {
    const page = await browser.newPage();
    await page.setJavaScriptEnabled(false);
    await page.setCookie(...readCookies('/tmp/cj2.txt'));
    await page.setViewport({ width: 900, height: 1200, deviceScaleFactor: 1 });
    await page.goto(BASE + '/entries/' + id + '/invoice', { waitUntil: 'networkidle0' });
    const info = await page.evaluate(() => {
      const A4 = 297 * 96 / 25.4;
      const sheet = document.querySelector('.sheet');
      const tbody = sheet.querySelector('tbody');
      const rows = [].slice.call(tbody.children);
      const table = sheet.querySelector('table');
      const prevMin = sheet.style.minHeight, prevH = sheet.style.height;
      sheet.style.minHeight = '0'; sheet.style.height = 'auto';
      rows.forEach(r => r.style.display = 'none');
      const overhead = sheet.scrollHeight;
      rows.forEach(r => r.style.display = '');
      const rowH = rows[0].offsetHeight || 1;
      const fullH = sheet.scrollHeight;
      const zoom = getComputedStyle(sheet).zoom;
      sheet.style.minHeight = prevMin; sheet.style.height = prevH;
      const avail = A4 - overhead - 6;
      return { A4: Math.round(A4), rows: rows.length, rowH, overhead, fullH, zoom,
        avail: Math.round(avail), fits: rows.length*rowH <= avail,
        scale: +(avail/(rows.length*rowH)).toFixed(3),
        blocks: ['.totals','.paid','.pays','.inv-note','.signs'].map(s => s + ':' + (sheet.querySelector(s) ? Math.round(sheet.querySelector(s).offsetHeight) : '-')).join(' '),
        hdr: Math.round(sheet.querySelector('header').offsetHeight),
        main: Math.round(sheet.querySelector('main').offsetHeight),
        foot: sheet.querySelector('footer') ? Math.round(sheet.querySelector('footer').offsetHeight) : 0,
      };
    });
    console.log(id, JSON.stringify(info));
    await page.close();
  }
  await browser.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
