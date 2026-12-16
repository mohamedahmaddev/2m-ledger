'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const out = '/downloads/2m-picker-local';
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
  console.log('after login:', page.url());

  await page.goto(BASE + '/entries/new', { waitUntil: 'networkidle0' });
  const custBtn = await page.evaluateHandle(() => {
    const f = document.querySelector('input[name="customer_name"]');
    return f ? f.parentNode.querySelector('.sel-btn') : null;
  });
  await custBtn.asElement().click();
  await new Promise((r) => setTimeout(r, 350));
  await page.screenshot({ path: out + '/1-customer-open.png' });
  await page.type('.picker-input', 'محم', { delay: 40 });
  await new Promise((r) => setTimeout(r, 250));
  await page.screenshot({ path: out + '/2-customer-typed.png' });
  const rows = await page.evaluate(() => [...document.querySelectorAll('.picker-row')].map((r) => r.innerText.trim()));
  console.log('customer rows for محم:', JSON.stringify(rows));
  await page.evaluate(() => document.querySelector('.picker-row').click());
  await new Promise((r) => setTimeout(r, 250));
  const custVal = await page.evaluate(() => document.querySelector('input[name="customer_name"]').value);
  console.log('customer picked:', custVal);
  await page.screenshot({ path: out + '/3-customer-picked.png' });

  await page.goto(BASE + '/entries', { waitUntil: 'networkidle0' });
  const filtBtn = await page.evaluateHandle(() => {
    const s = document.querySelector('select[name="customer"]');
    return s ? s.parentNode.querySelector('.sel-btn') : null;
  });
  await filtBtn.asElement().click();
  await new Promise((r) => setTimeout(r, 300));
  await page.screenshot({ path: out + '/4-filter-open.png' });
  console.log('filter rows:', await page.evaluate(() => document.querySelectorAll('.picker-row').length));
  await page.keyboard.press('Escape');

  await page.goto(BASE + '/stock', { waitUntil: 'networkidle0' });
  const catBtn = await page.evaluateHandle(() => {
    const s = document.querySelector('select[name="category"]');
    return s ? s.parentNode.querySelector('.sel-btn') : null;
  });
  await catBtn.asElement().click();
  await new Promise((r) => setTimeout(r, 300));
  await page.screenshot({ path: out + '/5-stock-category.png' });
  console.log('categories:', await page.evaluate(() => [...document.querySelectorAll('.picker-row')].map((r) => r.innerText.trim())));

  await page.goto(BASE + '/entries/new', { waitUntil: 'networkidle0' });
  await page.evaluate(() => {
    const r = document.querySelector('input[name="kind"][value="purchase"]');
    if (r) { r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); }
  });
  await new Promise((r) => setTimeout(r, 250));
  console.log('partner selects:', await page.evaluate(() => [...document.querySelectorAll('select[name="partner_id"]')].map((s) => ({ disabled: s.disabled, btn: s.parentNode.querySelector('.sel-btn') ? s.parentNode.querySelector('.sel-btn').disabled : 'none' }))));
  await page.screenshot({ path: out + '/6-partner-field.png' });
  await browser.close();
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
