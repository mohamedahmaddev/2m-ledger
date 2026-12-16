'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const out = '/downloads/2m-yousef';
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
  for (const [id, no] of [[45, '2M-2026-0045'], [47, '2M-2026-0047']]) {
    await page.goto(`${BASE}/entries/${id}/invoice`, { waitUntil: 'networkidle0' });
    if ((await page.title()).includes('دخول')) { console.log('NOT SIGNED IN'); break; }
    await new Promise(r => setTimeout(r, 700));
    const txt = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 260));
    console.log(no, '→', txt.slice(0, 200));
    await page.emulateMediaType('print');
    await new Promise(r => setTimeout(r, 300));
    await page.pdf({ path: `${out}/${no}.pdf`, printBackground: true, preferCSSPageSize: true });
    await page.emulateMediaType('screen');
  }
  await browser.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
