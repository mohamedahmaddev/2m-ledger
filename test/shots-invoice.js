'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const base = 'https://tarkeeba.alwaysdata.net';
const out = '/downloads/2m-invoice-live';
fs.mkdirSync(out, { recursive: true });
const cookies = fs.readFileSync('/tmp/cj2.txt', 'utf8').split('\n')
  .filter((l) => l && !l.startsWith('# ') && l.includes('\t'))
  .map((l) => l.replace(/^#HttpOnly_/, '').split('\t'))
  .filter((p) => p.length >= 7)
  .map((p) => ({ name: p[5], value: p[6], domain: p[0], path: p[2], secure: true, httpOnly: true }));
const shots = [
  ['entries-390', '/ledger/entries', 390, true],
  ['entries-1100', '/ledger/entries', 1100, false],
  ['entry-390', '/ledger/entries/23', 390, true],
  ['customer-390', '/ledger/customers/6', 390, true],
  ['invoice-390', '/ledger/entries/23/invoice', 390, true],
  ['invoice-1100', '/ledger/entries/23/invoice', 1100, false],
];
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'] });
  for (const [name, p, w, mobile] of shots) {
    const page = await browser.newPage();
    await page.setViewport({ width: w, height: 900, deviceScaleFactor: 2, isMobile: mobile, hasTouch: mobile });
    await page.setCookie(...cookies);
    await page.goto(base + p, { waitUntil: 'networkidle0' });
    await new Promise((r) => setTimeout(r, 600));
    await page.screenshot({ path: `${out}/${name}.png`, fullPage: name.indexOf('invoice') !== 0 });
    const info = await page.evaluate(() => ({
      url: location.pathname,
      invBtns: document.querySelectorAll('.inv-btn').length,
      docW: document.documentElement.scrollWidth,
      vw: innerWidth,
      title: document.title,
    }));
    console.log(name, JSON.stringify(info));
    await page.close();
  }
  // طباعة فعلية: نفس اللي بيحصل لما يدوس Ctrl+P
  const page = await browser.newPage();
  await page.setCookie(...cookies);
  await page.goto(base + '/ledger/entries/23/invoice', { waitUntil: 'networkidle0' });
  await page.emulateMediaType('print');
  await page.pdf({ path: `${out}/invoice-print.pdf`, format: 'A4', printBackground: true, preferCSSPageSize: true });
  const box = await page.evaluate(() => {
    const s = document.querySelector('.sheet').getBoundingClientRect();
    const tb = getComputedStyle(document.querySelector('.toolbar')).display;
    return { sheetW: Math.round(s.width), sheetH: Math.round(s.height), toolbar: tb };
  });
  console.log('print', JSON.stringify(box));
  await page.close();
  // الحركة المحذوفة لازم ترفض
  const gone = await browser.newPage();
  await gone.setCookie(...cookies);
  const r = await gone.goto(base + '/ledger/entries/22/invoice', { waitUntil: 'domcontentloaded' });
  console.log('deleted entry invoice status', r.status());
  await gone.close();
  await browser.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
