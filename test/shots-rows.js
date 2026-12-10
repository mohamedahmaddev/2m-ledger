'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const out = process.env.OUT || '/downloads/2m-stock-renames';
fs.mkdirSync(out, { recursive: true });
const targets = (process.env.TARGETS || '').split(',').filter(Boolean);
const cookies = fs.readFileSync('/tmp/cj2.txt', 'utf8').split('\n')
  .filter((l) => l && !l.startsWith('# ') && l.includes('\t'))
  .map((l) => l.replace(/^#HttpOnly_/, '').split('\t'))
  .filter((p) => p.length >= 7)
  .map((p) => ({ name: p[5], value: p[6], domain: p[0], path: p[2], secure: true, httpOnly: true }));
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 900, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.setCookie(...cookies);
  await page.goto('https://tarkeeba.alwaysdata.net/ledger/stock', { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 700));
  const info = await page.evaluate(() => ({
    hero: document.querySelector('.hero') && document.querySelector('.hero').innerText.replace(/\n/g, ' | '),
    all: Array.from(document.querySelectorAll('section.card h2')).map((h) => h.textContent.trim()),
  }));
  console.log('HERO', info.hero);
  console.log('COUNT', info.all.length);
  for (const t of targets) {
    const el = await page.evaluateHandle((name) => {
      const hs = Array.from(document.querySelectorAll('section.card'));
      return hs.find((s) => s.querySelector('h2') && s.querySelector('h2').textContent.trim() === name) || null;
    }, t);
    const handle = el.asElement();
    if (!handle) { console.log('MISSING', t); continue; }
    await handle.screenshot({ path: `${out}/row-${t.replace(/[^\w\u0600-\u06FF-]/g, '_')}.png` });
    console.log('SHOT', t);
  }
  const hero = await page.$('.hero');
  if (hero) await hero.screenshot({ path: `${out}/hero.png` });
  await browser.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
