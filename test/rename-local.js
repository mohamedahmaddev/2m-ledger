'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const out = '/downloads/2m-rename';
fs.mkdirSync(out, { recursive: true });
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  page.on('pageerror', e => console.log('PAGEERROR', String(e).slice(0, 200)));
  await page.setViewport({ width: 390, height: 900, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto('http://127.0.0.1:3999/login', { waitUntil: 'networkidle0' });
  await page.type('input[name="username"]', 'mohamed');
  await page.type('input[name="password"]', 'ledger1234');
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('button[type="submit"]')]);
  await page.goto('http://127.0.0.1:3999/stock', { waitUntil: 'networkidle0' });

  // slow the edit POST down so the loading state is visible
  await page.setRequestInterception(true);
  page.on('request', req => {
    if (req.method() === 'POST' && /\/stock\/\d+\/edit$/.test(req.url())) setTimeout(() => req.continue(), 1200);
    else req.continue();
  });

  // مفيش أصناف في الداتابيز التجريبية — بنضيف واحد للاختبار
  await page.evaluate(async () => {
    const body = new URLSearchParams({ name: 'صنف تجربة', category: 'أخرى', unit: 'قطعة', qty: '10', unit_cost: '6', price: '' });
    await fetch('/stock', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: body.toString(), credentials: 'same-origin' });
  });
  await page.goto('http://127.0.0.1:3999/stock', { waitUntil: 'networkidle0' });

  const idx = await page.evaluate(() => {
    const cards = [].slice.call(document.querySelectorAll('section.card'));
    return cards.findIndex(c => c.querySelector('form[action$="/edit"]'));
  });
  console.log('first editable card index', idx, await page.evaluate(() => {
    const c = [].slice.call(document.querySelectorAll('section.card')).find(x => x.querySelector('form[action$="/edit"]'));
    return c ? c.querySelector('h2').textContent.trim() : null;
  }));
  await page.evaluate((i) => {
    const c = [].slice.call(document.querySelectorAll('section.card'))[i];
    c.querySelector('details').open = true; c.scrollIntoView({ block: 'center' });
  }, idx);
  await new Promise(r => setTimeout(r, 250));
  const cardEl = (await page.$$('section.card'))[idx];
  await cardEl.screenshot({ path: out + '/local-before.png' });

  await page.evaluate((i) => {
    const c = [].slice.call(document.querySelectorAll('section.card'))[i];
    const f = c.querySelector('form[action$="/edit"]');
    f.querySelector('input[name="name"]').value = f.querySelector('input[name="name"]').defaultValue + ' (تجربة)';
    f.querySelector('button[type="submit"]').click();
  }, idx);
  await new Promise(r => setTimeout(r, 350));
  const loading = await page.evaluate((i) => {
    const c = [].slice.call(document.querySelectorAll('section.card'))[i];
    const b = c.querySelector('form[action$="/edit"] button[type="submit"]');
    return { text: b.textContent, disabled: b.disabled };
  }, idx);
  console.log('LOADING STATE:', JSON.stringify(loading));
  await page.screenshot({ path: out + '/local-loading.png' });
  await new Promise(r => setTimeout(r, 1600));
  const after = await page.evaluate((i) => {
    const c = [].slice.call(document.querySelectorAll('section.card'))[i];
    const t = document.getElementById('saveToast');
    return {
      h2: c.querySelector('h2').textContent.trim(),
      toast: t ? t.textContent : null,
      toastVisible: t ? t.classList.contains('show') : null,
      inline: (c.querySelector('form[action$="/edit"] .inline-saved') || {}).textContent,
      btn: c.querySelector('form[action$="/edit"] button[type="submit"]').textContent,
    };
  }, idx);
  console.log('AFTER:', JSON.stringify(after));
  await page.screenshot({ path: out + '/local-after.png' });

  // cost change
  await page.evaluate((i) => {
    const c = [].slice.call(document.querySelectorAll('section.card'))[i];
    const f = c.querySelector('form[action$="/edit"]');
    f.querySelector('input[name="unit_cost"]').value = '7.25';
    f.querySelector('button[type="submit"]').click();
  }, idx);
  await new Promise(r => setTimeout(r, 2000));
  const costState = await page.evaluate((i) => {
    const c = [].slice.call(document.querySelectorAll('section.card'))[i];
    const t = document.getElementById('saveToast');
    return { toast: t ? t.textContent : null, kv: c.querySelector('.kv').innerText.replace(/\s+/g, ' ').slice(0, 120) };
  }, idx);
  console.log('COST AFTER:', JSON.stringify(costState));
  await page.screenshot({ path: out + '/local-cost.png' });
  await browser.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
