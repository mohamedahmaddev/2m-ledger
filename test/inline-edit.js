'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const out = '/downloads/2m-inline-edit';
fs.mkdirSync(out, { recursive: true });
const BASE = 'http://localhost:3999';
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto(BASE + '/login', { waitUntil: 'networkidle0' });
  await page.type('input[name="username"]', 'mohamed');
  await page.type('input[name="password"]', 'ledger1234');
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('button[type="submit"]')]);
  await page.goto(BASE + '/stock', { waitUntil: 'networkidle0' });
  // اعمل صنف تجربة الأول
  await page.evaluate(async () => {
    const body = new URLSearchParams({ name: 'صنف تجربة تعديل', category: 'خامات وزيوت', qty: '2', unit_cost: '5', price: '10' });
    await fetch('/stock', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: body.toString(), credentials: 'same-origin' });
  });
  await page.goto(BASE + '/stock', { waitUntil: 'networkidle0' });
  const opened = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('section.card')];
    const card = cards.find((c) => c.innerText.includes('صنف تجربة تعديل'));
    if (!card) return 'no card';
    card.scrollIntoView({ block: 'center' });
    const d = card.querySelector('details');
    d.open = true;
    d.dataset.testid = 'open';
    return card.querySelector('h2').innerText;
  });
  console.log('card:', opened);
  await new Promise((r) => setTimeout(r, 200));
  const before = await page.evaluate(() => ({ y: window.scrollY, url: location.href, h2: document.querySelector('details[data-testid="open"]').closest('section.card').querySelector('h2').innerText }));
  await page.evaluate(() => {
    const card = document.querySelector('details[data-testid="open"]').closest('section.card');
    const f = card.querySelector('form[action$="/edit"]');
    f.querySelector('input[name="name"]').value = 'صنف تجربة بعد التعديل';
    f.querySelector('input[name="unit_cost"]').value = '6';
    f.querySelector('input[name="price"]').value = '12';
    f.querySelector('button[type="submit"]').click();
  });
  await new Promise((r) => setTimeout(r, 900));
  const after = await page.evaluate(() => {
    const card = document.querySelector('details[data-testid="open"]').closest('section.card');
    return { y: window.scrollY, url: location.href, h2: card.querySelector('h2').innerText, kv: card.querySelector('.kv').innerText.replace(/\n/g, ' | '), saved: (card.querySelector('.inline-saved') || {}).textContent, open: card.querySelector('details').open };
  });
  console.log('before:', JSON.stringify(before));
  console.log('after :', JSON.stringify(after));
  await page.screenshot({ path: out + '/inline-edit.png' });
  await browser.close();
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
