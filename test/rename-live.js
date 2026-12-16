'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const out = '/downloads/2m-rename';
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
  page.on('pageerror', e => console.log('PAGEERROR', String(e).slice(0, 200)));
  await page.setCookie(...readCookies('/tmp/cj2.txt'));
  await page.setViewport({ width: 390, height: 900, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto(BASE + '/stock', { waitUntil: 'networkidle0' });
  if ((await page.title()).includes('دخول')) { console.log('NOT SIGNED IN'); await browser.close(); process.exit(1); }

  await page.setRequestInterception(true);
  page.on('request', req => {
    if (req.method() === 'POST' && /\/stock\/\d+\/edit$/.test(req.url())) setTimeout(() => req.continue(), 1200);
    else req.continue();
  });

  const idx = await page.evaluate(() => {
    const cards = [].slice.call(document.querySelectorAll('section.card'));
    return cards.findIndex(c => c.querySelector('h2') && c.querySelector('h2').textContent.trim() === 'استرونج مى');
  });
  console.log('card idx', idx);
  if (idx < 0) { await browser.close(); return; }
  await page.evaluate((i) => {
    const c = [].slice.call(document.querySelectorAll('section.card'))[i];
    c.querySelector('details').open = true; c.scrollIntoView({ block: 'center' });
  }, idx);
  await new Promise(r => setTimeout(r, 300));
  const cardEl = (await page.$$('section.card'))[idx];
  await cardEl.screenshot({ path: out + '/live-before.png' });

  await page.evaluate((i) => {
    const c = [].slice.call(document.querySelectorAll('section.card'))[i];
    const f = c.querySelector('form[action$="/edit"]');
    f.querySelector('input[name="name"]').value = 'استرونج مى (تجربة)';
    f.querySelector('button[type="submit"]').click();
  }, idx);
  await new Promise(r => setTimeout(r, 400));
  console.log('LOADING:', JSON.stringify(await page.evaluate((i) => {
    const c = [].slice.call(document.querySelectorAll('section.card'))[i];
    const b = c.querySelector('form[action$="/edit"] button[type="submit"]');
    return { text: b.textContent, disabled: b.disabled };
  }, idx)));
  await page.screenshot({ path: out + '/live-loading.png' });
  await new Promise(r => setTimeout(r, 1800));
  const after = await page.evaluate((i) => {
    const c = [].slice.call(document.querySelectorAll('section.card'))[i];
    const t = document.getElementById('saveToast');
    return { h2: c.querySelector('h2').textContent.trim(), toast: t && t.textContent, visible: t && t.classList.contains('show'), btn: c.querySelector('form[action$="/edit"] button[type="submit"]').textContent };
  }, idx);
  console.log('AFTER:', JSON.stringify(after));
  await page.screenshot({ path: out + '/live-after.png' });
  const cardEl2 = (await page.$$('section.card'))[idx];
  await cardEl2.screenshot({ path: out + '/live-after-card.png' });

  // رجّع الاسم الأصلي
  await page.evaluate((i) => {
    const c = [].slice.call(document.querySelectorAll('section.card'))[i];
    const f = c.querySelector('form[action$="/edit"]');
    f.querySelector('input[name="name"]').value = 'استرونج مى';
    f.querySelector('button[type="submit"]').click();
  }, idx);
  await new Promise(r => setTimeout(r, 2200));
  console.log('REVERTED:', await page.evaluate((i) => {
    const c = [].slice.call(document.querySelectorAll('section.card'))[i];
    return c.querySelector('h2').textContent.trim() + ' | toast: ' + (document.getElementById('saveToast') || {}).textContent;
  }, idx));
  await browser.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
