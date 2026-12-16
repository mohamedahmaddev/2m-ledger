'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const out = '/downloads/2m-rename';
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
  page.on('console', m => console.log('CONSOLE', m.type(), m.text().slice(0, 160)));
  page.on('pageerror', e => console.log('PAGEERROR', String(e).slice(0, 200)));
  page.on('request', r => { if (r.method() === 'POST') console.log('POST', r.url(), JSON.stringify(r.headers().accept || '')); });
  page.on('response', r => { if (r.request().method() === 'POST') console.log('POST resp', r.status(), r.url()); });
  page.on('framenavigated', f => { if (f === page.mainFrame()) console.log('NAVIGATED', f.url()); });
  await page.setCookie(...readCookies('/tmp/cj2.txt'));
  await page.setViewport({ width: 390, height: 900, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto(BASE + '/stock', { waitUntil: 'networkidle0' });
  if ((await page.title()).includes('دخول')) { console.log('NOT SIGNED IN'); await browser.close(); process.exit(1); }

  const cardIdx = await page.evaluate(() => {
    const cards = [].slice.call(document.querySelectorAll('section.card'));
    return cards.findIndex(c => c.querySelector('h2') && c.querySelector('h2').textContent.trim() === 'استرونج مى');
  });
  console.log('card index for استرونج مى:', cardIdx);
  if (cardIdx < 0) { await browser.close(); return; }
  const cardSel = `section.card:nth-of-type(${cardIdx + 1})`;
  // open details + screenshot before
  await page.evaluate((i) => {
    const cards = [].slice.call(document.querySelectorAll('section.card'));
    const c = cards[i]; c.querySelector('details').open = true; c.scrollIntoView();
  }, cardIdx);
  await new Promise(r => setTimeout(r, 300));
  const cardHandle = (await page.$$('section.card'))[cardIdx];
  await cardHandle.screenshot({ path: out + '/before.png' });

  // do the rename
  await page.evaluate((i) => {
    const cards = [].slice.call(document.querySelectorAll('section.card'));
    const c = cards[i];
    const form = c.querySelector('form[action$="/edit"]');
    const input = form.querySelector('input[name="name"]');
    input.value = 'استرونج مى (تجربة)';
    form.querySelector('button[type="submit"]').click();
  }, cardIdx);
  await new Promise(r => setTimeout(r, 1500));
  const afterState = await page.evaluate((i) => {
    const cards = [].slice.call(document.querySelectorAll('section.card'));
    const c = cards[i];
    const note = c.querySelector('.inline-saved');
    return { url: location.pathname, h2: c.querySelector('h2') ? c.querySelector('h2').textContent.trim() : null, note: note ? note.textContent.trim() : null, btn: c.querySelector('form[action$="/edit"] button[type="submit"]').outerHTML };
  }, cardIdx);
  console.log('AFTER 1.5s:', JSON.stringify(afterState));
  const cardHandle2 = (await page.$$('section.card'))[cardIdx];
  await cardHandle2.screenshot({ path: out + '/after.png' });

  // revert
  await page.evaluate((i) => {
    const cards = [].slice.call(document.querySelectorAll('section.card'));
    const c = cards[i];
    const form = c.querySelector('form[action$="/edit"]');
    form.querySelector('input[name="name"]').value = 'استرونج مى';
    form.querySelector('button[type="submit"]').click();
  }, cardIdx);
  await new Promise(r => setTimeout(r, 1500));
  const reverted = await page.evaluate((i) => {
    const cards = [].slice.call(document.querySelectorAll('section.card'));
    return cards[i].querySelector('h2').textContent.trim();
  }, cardIdx);
  console.log('REVERTED TO:', reverted);
  await browser.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
