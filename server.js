'use strict';
const BASE = require('./src/base');
const path = require('path');
const express = require('express');
const cookieSession = require('cookie-session');
const db = require('./src/db');
const { sameOrigin } = require('./src/auth');
const fmt = require('./src/format');
const pages = require('./src/routes/pages');
const api = require('./src/routes/api');
const renderer = require('./src/render');

const app = express();
app.set('trust proxy', 1);
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
// Views are compiled into src/views.generated.js at build time so the app runs
// from a single bundle (Netlify function) without reading files at runtime.
app.engine('ejs', (filePath, options, cb) => {
  try {
    cb(null, renderer.render(path.basename(filePath), options));
  } catch (e) { cb(e); }
});

// When views are compiled into the bundle there is no views directory on disk,
// so resolve templates from the map instead of the filesystem.
if (renderer.hasCompiled) {
  const View = require('express/lib/view');
  class CompiledView extends View {
    lookup(name) { this.name = name; this.path = name; return name; }
    render(options, cb) {
      try { cb(null, renderer.render(this.name, options)); } catch (e) { cb(e); }
    }
  }
  app.set('view', CompiledView);
}
app.use(express.urlencoded({ extended: true, limit: '200kb' }));
app.use(express.json({ limit: '200kb' }));
app.use(BASE || '/', express.static(path.join(__dirname, 'public'), {
  maxAge: 0,
  setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache'),
}));
app.use(cookieSession({
  name: 'ledger',
  keys: [process.env.SESSION_SECRET || 'dev-only-secret-change-me'],
  maxAge: 60 * 24 * 60 * 60 * 1000,
  httpOnly: true,
  sameSite: 'lax',
  secure: process.env.COOKIE_SECURE === 'on',
}));

// صفحات الدفتر بتتحسب من الداتابيز كل مرة، فممنوع المتصفح يعرض نسخة قديمة
app.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, must-revalidate');
  next();
});

app.use((req, res, next) => {
  res.locals.user = (req.session && req.session.user) || null;
  res.locals.egp = fmt.egp;
  res.locals.money = fmt.money;
  res.locals.arDate = fmt.arDate;
  res.locals.arMonth = fmt.arMonth;
  res.locals.KINDS = fmt.KINDS;
  res.locals.invoiceNo = fmt.invoiceNo;
  res.locals.METHODS = fmt.METHODS;
  res.locals.isPocketPaid = fmt.isPocketPaid;
  res.locals.payerLabel = fmt.payerLabel;
  res.locals.today = fmt.today();
  res.locals.thisMonth = fmt.thisMonth();
  res.locals.base = BASE;
  // strip the mount prefix so views can compare against app paths like '/azaz'
  res.locals.path = BASE && req.path.indexOf(BASE) === 0 ? (req.path.slice(BASE.length) || '/') : req.path;
  next();
});

app.get(BASE + '/healthz', async (req, res) => {
  try { await db.query('select 1'); res.json({ ok: true, driver: db.driver }); }
  catch (e) { res.status(500).json({ ok: false, error: String(e.message || e) }); }
});

app.use(BASE + '/api', api);
app.use(BASE || '/', sameOrigin, pages);

app.use((req, res) => res.status(404).render('error', { title: 'مش موجود', message: 'الصفحة دي مش موجودة.' }));

const port = process.env.PORT || 3000;
// alwaysdata (and most Node hosts) need the server on IPv6; plain local runs stay on IPv4.
const host = process.env.LISTEN_HOST || (process.env.PORT ? '::' : '0.0.0.0');

// One shared init so the serverless handler and a normal process both wait for the schema.
const ready = db.init().catch((e) => { console.error('db init failed', e.message); throw e; });

async function start() {
  await ready;
  app.listen(port, host, () => console.log(`2M ledger on ${host}:${port} (${db.driver})`));
}

if (require.main === module) {
  start().catch((e) => { console.error('failed to start', e); process.exit(1); });
}

module.exports = { app, start, ready };
