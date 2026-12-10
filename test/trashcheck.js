'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const base = 'https://tarkeeba.alwaysdata.net';
const out = '/downloads/2m-trash';
fs.mkdirSync(out, { recursive: true });
const cookies = fs.readFileSync('/tmp/cj.txt', 'utf8').split('\n')
  .filter((l) => l && (!l.startsWith('#') || l.startsWith('#HttpOnly_')))
  .map((l) => l.split('\t')).filter((p) => p.length >= 7)
  .map((p) => ({ name: p[5], value: p[6], url: base, httpOnly: true, secure: true }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'] });
  const page = await browser.newPage();
  page.on('dialog', async (d) => { await d.accept(); });
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.setCookie(...cookies);
  const shot = async (path, name) => {
    await page.goto(base + '/ledger' + path, { waitUntil: 'networkidle0' });
    await page.evaluate(() => window.scrollTo(0, 0));
    await wait(700);
    await page.screenshot({ path: `${out}/${name}.png` });
    console.log('shot', name);
  };
  const cash = async () => { await page.goto(base + '/ledger/', { waitUntil: 'networkidle0' }); return page.$eval('.hero-num', (e) => e.textContent.trim()); };
  const spend = async () => page.evaluate(() => { const m = document.body.innerText.match(/مشتريات ومصاريف\s*([\d,\.]+)/); return m ? m[1] : '?'; });

  await shot('/entries', 'entries');
  console.log('cash before', await cash(), 'spend', await spend());

  await page.goto(base + '/ledger/entries', { waitUntil: 'networkidle0' });
  const target = await page.evaluate(() => {
    const links = [...document.querySelectorAll('a.row-link')];
    const l = links.find((a) => a.innerText.includes('كاش المشروع') && a.innerText.includes('780'));
    return l ? l.getAttribute('href') : null;
  });
  console.log('target entry link', target);
  await page.goto(base + target, { waitUntil: 'networkidle0' });
  await wait(500);
  await page.screenshot({ path: `${out}/entry.png` });
  console.log('shot entry detail');

  await Promise.all([
    page.waitForNavigation({ waitUntil: 'networkidle0' }).catch(() => {}),
    page.evaluate(() => {
      const forms = [...document.querySelectorAll('form')];
      const f = forms.find((x) => (x.getAttribute('action') || '').includes('/delete'));
      f.querySelector('button').click();
    }),
  ]);
  await wait(800);
  console.log('after delete url', page.url());
  await page.screenshot({ path: `${out}/entries-after-delete.png` });
  console.log('cash after delete', await cash(), 'spend', await spend());
  await page.screenshot({ path: `${out}/dashboard-after-delete.png` });

  await shot('/trash', 'trash');
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'networkidle0' }).catch(() => {}),
    page.evaluate(() => { const f = document.querySelector('form[action*="/trash/"]'); if (f) f.querySelector('button').click(); }),
  ]);
  await wait(600);
  console.log('cash after restore', await cash(), 'spend', await spend());
  await page.screenshot({ path: `${out}/dashboard-restored.png` });
  await shot('/trash', 'trash-after-restore');
  await browser.close();
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
