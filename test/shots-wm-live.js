'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const outInv = '/downloads/2m-watermark';
const outCard = '/downloads/2m-partner-card';
for (const d of [outInv, outCard]) fs.mkdirSync(d, { recursive: true });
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

  // 1) الفاتورة الحقيقية: شاشة الموبايل + معاينة الطباعة
  await page.setViewport({ width: 390, height: 1000, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto(BASE + '/entries/57/invoice', { waitUntil: 'networkidle0' });
  if ((await page.title()).includes('دخول')) { console.log('NOT SIGNED IN'); await browser.close(); process.exit(1); }
  await new Promise(r => setTimeout(r, 800));
  await page.screenshot({ path: outInv + '/live-phone.png', fullPage: true });
  await page.setViewport({ width: 900, height: 1200, deviceScaleFactor: 2 });
  await page.goto(BASE + '/entries/57/invoice', { waitUntil: 'networkidle0' });
  await new Promise(r => setTimeout(r, 800));
  await page.emulateMediaType('print');
  await new Promise(r => setTimeout(r, 400));
  await page.pdf({ path: outInv + '/live-print.pdf', printBackground: true, preferCSSPageSize: true });
  console.log('sheets on live invoice:', await page.$$eval('.sheet', els => els.length));

  // 2) كارت «حساب الشركاء» في التقارير + كارت الشركاء في الإحصائيات
  await page.emulateMediaType('screen');
  await page.goto(BASE + '/reports', { waitUntil: 'networkidle0' });
  const rep = await page.evaluateHandle(() => [...document.querySelectorAll('section.card')].find(c => c.querySelector('h2') && c.querySelector('h2').innerText.includes('حساب الشركاء')));
  if (rep.asElement()) {
    console.log('REPORTS CARD:', await rep.asElement().evaluate(n => n.innerText.replace(/\s+/g, ' ')));
    await rep.asElement().scrollIntoView(); await new Promise(r => setTimeout(r, 200));
    await rep.asElement().screenshot({ path: outCard + '/reports-partners.png' });
  } else console.log('reports card not found');
  await page.goto(BASE + '/stats', { waitUntil: 'networkidle0' });
  const st = await page.evaluate(() => [...document.querySelectorAll('section.card')].map(c => c.innerText.replace(/\s+/g, ' ')).filter(t => t.includes('محمد حجاج') && t.includes('محمد أحمد')));
  console.log('STATS CARD:', JSON.stringify(st).slice(0, 400));
  const statCard = await page.evaluateHandle(() => [...document.querySelectorAll('section.card')].find(c => c.innerText.includes('محمد حجاج') && c.innerText.includes('محمد أحمد')));
  if (statCard.asElement()) {
    await statCard.asElement().scrollIntoView(); await new Promise(r => setTimeout(r, 200));
    await statCard.asElement().screenshot({ path: outCard + '/stats-partners.png' });
  }
  await browser.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
