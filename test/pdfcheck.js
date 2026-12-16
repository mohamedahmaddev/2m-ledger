'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const { execSync } = require('child_process');
const BASE = 'http://localhost:3999';
const out = '/downloads/2m-invoice-onepage';
fs.mkdirSync(out, { recursive: true });

(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1200, height: 900 });
  await page.goto(BASE + '/login', { waitUntil: 'networkidle0' });
  await page.type('input[name="username"]', 'mohamed');
  await page.type('input[name="password"]', 'ledger1234');
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('button[type="submit"]')]);

  const newestId = async () => {
    await page.goto(BASE + '/entries', { waitUntil: 'networkidle0' });
    const ids = await page.evaluate(() => [...document.querySelectorAll('a[href*="/entries/"]')]
      .map((a) => (a.getAttribute('href') || '').match(/\/entries\/(\d+)(\/invoice)?$/))
      .filter(Boolean).map((m) => Number(m[1])));
    return Math.max.apply(null, ids);
  };

  for (const n of [3, 8, 15, 22, 30, 45, 70]) {
    const params = new URLSearchParams();
    params.append('kind', 'sale');
    params.append('entry_date', '2026-12-13');
    params.append('customer_name', 'عميل تجربة');
    params.append('method', 'cash');
    params.append('paid', 'on');
    for (let i = 1; i <= n; i += 1) {
      params.append('item_name', `فواحة موديل رقم ${i} عطر شرقي`);
      params.append('item_qty', '1');
      params.append('item_price', String(100 + i * 10));
    }
    await page.goto(BASE + '/entries/new', { waitUntil: 'networkidle0' });
    await page.evaluate((body) => {
      const f = document.createElement('form');
      f.method = 'POST'; f.action = '/entries';
      new URLSearchParams(body).forEach((v, k) => { const i = document.createElement('input'); i.type = 'hidden'; i.name = k; i.value = v; f.appendChild(i); });
      document.body.appendChild(f); f.submit();
    }, params.toString());
    await page.waitForNavigation({ waitUntil: 'networkidle0' }).catch(() => {});
    const id = await newestId();
    await page.goto(`${BASE}/entries/${id}/invoice`, { waitUntil: 'networkidle0' });
    const dens = await page.evaluate(() => document.querySelector('.sheet').getAttribute('data-d'));
    const pdf = `${out}/invoice-${n}.pdf`;
    await page.pdf({ path: pdf, format: 'A4', printBackground: true, margin: { top: 0, right: 0, bottom: 0, left: 0 } });
    const info = execSync(`pdfinfo "${pdf}" | grep Pages`).toString().trim();
    console.log(`lines=${n} id=${id} density=${dens} ${info}`);
  }
  await browser.close();
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
