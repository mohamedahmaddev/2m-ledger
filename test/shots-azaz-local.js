'use strict';
const { spawn, spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const puppeteer = require('puppeteer-core');

const PORT = 3211;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'azaz-'));
const env = { ...process.env, PORT: String(PORT), PGLITE_DIR: dir, SESSION_SECRET: 't', SEED_OWNER_PASSWORD: 'test1234', SEED_OWNER_USERNAME: 'mohamed' };
const out = process.env.OUT || '/downloads/2m-azaz-local';
fs.mkdirSync(out, { recursive: true });

(async () => {
  const seeded = spawnSync(process.execPath, [path.join(__dirname, '..', 'seed.js')], { env, encoding: 'utf8' });
  if (seeded.status !== 0) { console.error('seed failed', seeded.stderr); process.exit(1); }

  // a product with a photo, to check the المخزن card
  const { PGlite } = require('@electric-sql/pglite');
  const pg = new PGlite(dir);
  await pg.exec("alter table products add column if not exists image text");
  await pg.query("insert into products (name, category, qty, unit, unit_cost, image) values ('فواحة قطة','فواحات',0,'قطعة',0,'diffuser-cat.jpg'), ('فواحة برج زجاج','فواحات',0,'قطعة',0,'diffuser-tower.jpg')");
  await pg.close();

  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  const base = `http://127.0.0.1:${PORT}`;
  let up = false;
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(base + '/healthz'); if (r.ok) { up = true; break; } } catch (e) {}
    await new Promise((r) => setTimeout(r, 250));
  }
  if (!up) { srv.kill(); console.error('server did not start'); process.exit(1); }

  const res = await fetch(base + '/login', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: base }, body: new URLSearchParams({ username: 'mohamed', password: 'test1234' }).toString(), redirect: 'manual' });
  const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  const cookies = raw.map((c) => { const [kv] = c.split(';'); const i = kv.indexOf('='); return { name: kv.slice(0, i), value: kv.slice(i + 1), domain: '127.0.0.1', path: '/' }; });
  console.log('login', res.status, cookies.map((c) => c.name).join(','));

  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 900, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.setCookie(...cookies);
  for (const [name, p] of [['azaz', '/azaz'], ['stock', '/stock']]) {
    await page.goto(base + p, { waitUntil: 'networkidle0' });
    await new Promise((r) => setTimeout(r, 600));
    await page.screenshot({ path: `${out}/${name}.png`, fullPage: name === 'azaz' ? false : true });
    console.log(name, await page.evaluate(() => ({ w: document.documentElement.scrollWidth, imgs: document.images.length, broken: Array.from(document.images).filter((i) => !i.complete || i.naturalWidth === 0).length })));
  }
  await page.goto(base + '/azaz#car-0', { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 500));
  await page.screenshot({ path: `${out}/lightbox.png` });
  console.log('lightbox', await page.evaluate(() => { const el = document.querySelector('.lb:target'); const r = el && el.getBoundingClientRect(); return { open: !!el, h: r && Math.round(r.height) }; }));
  await browser.close();
  srv.kill();
})().catch((e) => { console.error(e); process.exit(1); });
