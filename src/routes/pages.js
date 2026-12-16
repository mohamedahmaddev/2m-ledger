'use strict';
const express = require('express');
const db = require('../db');
const ledger = require('../ledger');
const { hash, check, requireLogin, findUser } = require('../auth');
const fmt = require('../format');
const base = require('../base');

const router = express.Router();

function currentUser(req) {
  return (req.session && req.session.user) || null;
}

// ---------- auth ----------
router.get('/login', (req, res) => {
  if (currentUser(req)) return res.redirect(base + '/');
  res.render('login', { title: 'دخول', error: null, username: '' });
});

router.post('/login', async (req, res) => {
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');
  const user = await findUser(username);
  if (!user || !check(password, user.password_hash)) {
    return res.status(401).render('login', { title: 'دخول', error: 'الاسم أو كلمة السر مش صح', username });
  }
  req.session.userId = user.id;
  req.session.user = { id: user.id, name: user.name, username: user.username, role: user.role };
  res.redirect(base + '/');
});

router.post('/logout', (req, res) => {
  req.session = null;
  res.redirect(base + '/login');
});

// ---------- dashboard ----------
router.get('/', requireLogin, async (req, res) => {
  const [summary, month, partners, recent, customers] = await Promise.all([
    ledger.summary(), ledger.monthSummary(fmt.thisMonth()), ledger.partners(), ledger.recentEntries(8), ledger.customers(),
  ]);
  const debtors = customers.filter((c) => c.balance > 0).slice(0, 5);
  const loansTotal = partners.reduce((a, p) => a + Math.max(0, p.loans_owed), 0);
  res.render('dashboard', { title: 'الرئيسية', summary, month, partners, recent, debtors, loansTotal, saved: req.query.saved === '1' });
});

// ---------- entries ----------
router.get('/entries', requireLogin, async (req, res) => {
  const month = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : '';
  const kind = req.query.kind && fmt.KINDS[req.query.kind] ? req.query.kind : '';
  const [entries, monthsRes] = await Promise.all([
    ledger.listEntries({ month, kind, limit: 200 }),
    db.query(`select distinct to_char(entry_date,'YYYY-MM') as m from live_entries order by m desc limit 24`),
  ]);
  const totals = entries.reduce((acc, e) => {
    if (e.tone === 'in') acc.in += e.amount; else acc.out += e.amount;
    return acc;
  }, { in: 0, out: 0 });
  const months = monthsRes.rows.map((r) => r.m);
  if (month && !months.includes(month)) months.unshift(month);
  res.render('entries', { title: 'الحركات', entries, month, kind, totals, months, deleted: req.query.deleted === '1' });
});

router.get('/entries/new', requireLogin, async (req, res) => {
  const partners = await ledger.partners();
  const customers = await ledger.customers();
  const products = await ledger.products();
  res.render('entry_form', {
    title: 'حركة جديدة',
    partners,
    customers,
    products,
    error: null,
    values: { entry_date: fmt.today(), kind: req.query.kind || 'sale', method: 'cash', paid: true },
  });
});

router.post('/entries', requireLogin, async (req, res) => {
  const b = req.body || {};
  const amount = fmt.parseAmount(b.amount);
  const values = {
    entry_date: b.entry_date || fmt.today(),
    kind: b.kind || 'sale',
    method: b.method || 'cash',
    customer_name: b.customer_name || '',
    partner_id: b.partner_id || '',
    category: b.category || '',
    note: b.note || '',
    paid: b.paid === 'on' || b.paid === 'true',
  };
  try {
    await ledger.addEntry({
      entry_date: values.entry_date,
      kind: values.kind,
      amount,
      method: values.method,
      customer_name: values.customer_name,
      partner_id: values.partner_id ? Number(values.partner_id) : null,
      paid: values.paid,
      note: values.note,
      category: values.category,
      product_id: b.product_id ? Number(b.product_id) : null,
      qty: Number(fmt.parseAmount(b.qty)) || 0,
      source: 'app',
    }, currentUser(req));
    res.redirect(base + '/?saved=1');
  } catch (e) {
    const [partners, customers, products] = await Promise.all([ledger.partners(), ledger.customers(), ledger.products()]);
    res.status(400).render('entry_form', { title: 'حركة جديدة', partners, customers, products, error: String(e.message || e), values });
  }
});

router.get('/entries/:id', requireLogin, async (req, res) => {
  const id = Number(req.params.id);
  const r = await db.query(`
    select e.*, c.name as customer_name, u.name as partner_name, cu.name as created_by_name
    from live_entries e
    left join customers c on c.id = e.customer_id
    left join users u on u.id = e.partner_id
    left join users cu on cu.id = e.created_by
    where e.id = $1`, [id]);
  const row = r.rows[0];
  if (!row) return res.status(404).render('error', { title: 'مش موجودة', message: 'الحركة دي مش موجودة.' });
  const lots = row.kind === 'sale' ? await ledger.entryLots(id) : [];
  const meta = fmt.KINDS[row.kind] || { label: row.kind, tone: 'in' };
  const entry = {
    ...row,
    amount: Number(row.amount),
    entry_date: fmt.isoDate(row.entry_date),
    kindLabel: meta.label,
    tone: meta.tone,
    created_at_label: row.created_at ? new Date(row.created_at).toISOString().slice(0, 10) : '',
  };
  res.render('entry', { lots, title: entry.kindLabel, entry, saved: req.query.saved === '1' });
});

router.post('/entries/:id/edit', requireLogin, async (req, res) => {
  const id = Number(req.params.id);
  try {
    await ledger.updateEntry(id, {
      entry_date: req.body.entry_date || null,
      amount: fmt.parseAmount(req.body.amount),
      method: req.body.method || null,
      note: req.body.note || null,
      category: req.body.category || null,
      paid: req.body.paid === 'on' ? true : (req.body.paid === 'off' ? false : undefined),
    });
    res.redirect(base + '/entries/' + id + '?saved=1');
  } catch (e) {
    res.status(400).render('error', { title: 'مشكلة', message: String(e.message || e) });
  }
});

router.post('/entries/:id/delete', requireLogin, async (req, res) => {
  await ledger.deleteEntry(Number(req.params.id), currentUser(req));
  res.redirect(base + '/entries?deleted=1');
});

router.get('/trash', requireLogin, async (req, res) => {
  const items = await ledger.trash();
  res.render('trash', { title: 'سلة المهملات', items, saved: req.query.saved === '1' });
});

router.post('/trash/:id/restore', requireLogin, async (req, res) => {
  await ledger.restoreEntry(Number(req.params.id));
  res.redirect(base + '/trash?saved=1');
});

// ---------- customers ----------
router.get('/customers', requireLogin, async (req, res) => {
  const customers = await ledger.customers();
  const owed = customers.reduce((a, c) => a + Math.max(0, c.balance), 0);
  res.render('customers', { title: 'حسابات', customers, owed });
});

router.get('/customers/:id', requireLogin, async (req, res) => {
  const id = Number(req.params.id);
  const r = await db.query('select * from customers where id = $1', [id]);
  const customer = r.rows[0];
  if (!customer) return res.status(404).render('error', { title: 'مش موجود', message: 'العميل ده مش موجود.' });
  const entries = await ledger.listEntries({ customerId: id, limit: 100 });
  const delta = (e) => (e.kind === 'sale' && !e.paid ? e.amount : e.kind === 'collection' ? -e.amount : 0);
  const balance = entries.reduce((a, e) => a + delta(e), 0);
  // oldest first so each row can carry the balance after it, then show newest first
  const chrono = entries.slice().reverse();
  let run = 0;
  const withRun = chrono.map((e) => { run += delta(e); return { ...e, after: run }; }).reverse();
  const took = entries.filter((e) => e.kind === 'sale' && !e.paid).reduce((a, e) => a + e.amount, 0);
  const paid = entries.filter((e) => e.kind === 'collection').reduce((a, e) => a + e.amount, 0);
  const customerOrders = await ledger.orders(id);
  const pendingCount = customerOrders.filter((o) => o.status === 'pending').length;
  const flash = req.query.order === '1' ? 'اتضاف الطلب ✓' : req.query.delivered === '1' ? 'اتعلّم إنه اتسلّم ✓' : null;
  res.render('customer', { title: customer.name, customer, entries: withRun, balance, took, paid, orders: customerOrders, pendingCount, flash });
});


router.post('/customers/:id/orders', requireLogin, async (req, res) => {
  const id = Number(req.params.id);
  const priceRaw = String(req.body.price || '').trim();
  try {
    await ledger.addOrder({
      customer_id: id,
      item: req.body.item,
      variant: req.body.variant,
      price: priceRaw ? fmt.parseAmount(priceRaw) : null,
      order_date: req.body.order_date || fmt.today(),
      note: req.body.note,
    }, currentUser(req));
    res.redirect(base + `/customers/${id}?order=1`);
  } catch (e) {
    res.status(400).render('error', { title: 'مشكلة', message: String(e.message || e) });
  }
});

router.post('/orders/:id/deliver', requireLogin, async (req, res) => {
  const id = Number(req.params.id);
  const row = await ledger.deliverOrder(id, currentUser(req));
  if (!row) return res.status(404).render('error', { title: 'مش موجود', message: 'الطلب ده مش موجود أو اتسلّم قبل كده.' });
  res.redirect(base + `/customers/${row.customer_id}?delivered=1`);
});

router.post('/orders/:id/delete', requireLogin, async (req, res) => {
  const id = Number(req.params.id);
  const row = await ledger.deleteOrder(id);
  res.redirect(base + (row ? `/customers/${row.customer_id}` : '/customers'));
});

router.post('/customers/:id/sale', requireLogin, async (req, res) => {
  const id = Number(req.params.id);
  const amount = fmt.parseAmount(req.body.amount);
  try {
    await ledger.addEntry({
      entry_date: req.body.entry_date || fmt.today(),
      kind: 'sale',
      amount,
      method: req.body.method || 'cash',
      customer_id: id,
      paid: false,
      note: req.body.note || 'بيع آجل',
      source: 'app',
    }, currentUser(req));
    res.redirect(base + `/customers/${id}`);
  } catch (e) {
    res.status(400).render('error', { title: 'مشكلة', message: String(e.message || e) });
  }
});

router.post('/customers/:id/collect', requireLogin, async (req, res) => {
  const id = Number(req.params.id);
  const amount = fmt.parseAmount(req.body.amount);
  try {
    await ledger.addEntry({
      entry_date: req.body.entry_date || fmt.today(),
      kind: 'collection',
      amount,
      method: req.body.method || 'cash',
      customer_id: id,
      note: req.body.note || 'تحصيل من العميل',
      source: 'app',
    }, currentUser(req));
    res.redirect(base + `/customers/${id}`);
  } catch (e) {
    res.status(400).render('error', { title: 'مشكلة', message: String(e.message || e) });
  }
});

// ---------- partners ----------
router.get('/partners', requireLogin, async (req, res) => {
  const partners = await ledger.partners();
  const fund = await ledger.funding();
  const r = await db.query(`
    select e.*, u.name as partner_name, c.name as customer_name
    from live_entries e left join users u on u.id = e.partner_id left join customers c on c.id = e.customer_id
    where e.partner_id is not null or e.kind in ('opening','deposit','withdrawal')
    order by e.entry_date desc, e.id desc limit 60`);
  res.render('partners', { title: 'التمويل والشركاء', saved: req.query.saved === '1', partners, fund, entries: r.rows.map((e) => ({ ...e, amount: Number(e.amount), entry_date: fmt.isoDate(e.entry_date), kindLabel: (fmt.KINDS[e.kind] || {}).label || e.kind, tone: (fmt.KINDS[e.kind] || {}).tone || 'in' })) });
});

// ---------- reports ----------
router.post('/partners/need', requireLogin, async (req, res) => {
  try {
    await ledger.addFundingNeed({
      need_date: req.body.need_date || fmt.today(),
      amount: fmt.parseAmount(req.body.amount),
      note: req.body.note || null,
    }, currentUser(req));
    res.redirect(base + '/partners?saved=1');
  } catch (e) {
    res.status(400).render('error', { title: 'مشكلة', message: String(e.message || e) });
  }
});

const PARTNER_KINDS = { contribution: 'تمويل من شريك', loan: 'سلفة من شريك', loan_repay: 'رد سلفة لشريك', withdrawal: 'فلوس خدها شريك' };

router.post('/partners/entry', requireLogin, async (req, res) => {
  const kind = PARTNER_KINDS[req.body.kind] ? req.body.kind : null;
  if (!kind) return res.status(400).render('error', { title: 'مشكلة', message: 'نوع الحركة مش معروف.' });
  try {
    await ledger.addEntry({
      entry_date: req.body.entry_date || fmt.today(),
      kind,
      amount: fmt.parseAmount(req.body.amount),
      method: req.body.method || 'cash',
      partner_id: Number(req.body.partner_id),
      note: req.body.note || PARTNER_KINDS[kind],
      source: 'app',
    }, currentUser(req));
    res.redirect(base + '/partners?saved=1');
  } catch (e) {
    res.status(400).render('error', { title: 'مشكلة', message: String(e.message || e) });
  }
});

router.get('/stats', requireLogin, async (req, res) => {
  const s = await ledger.stats();
  const loansTotal = s.partners.reduce((a, p) => a + Math.max(0, p.loans_owed), 0);
  res.render('stats', {
    title: 'الإحصائيات',
    loansTotal,
    totals: s.totals,
    partners: s.partners,
    topItems: s.topItems,
    stock: s.stock,
    stockItems: s.products,
    daily: s.daily,
    monthly: s.monthly.map((m) => ({ ...m, label: fmt.arMonth(m.month) })),
  });
});

router.get('/reports', requireLogin, async (req, res) => {
  const month = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : fmt.thisMonth();
  const [summary, partners, categories, methods] = await Promise.all([
    ledger.monthSummary(month), ledger.partners(), ledger.byCategory(month), ledger.byMethod(month),
  ]);
  const months = await db.query(`select distinct to_char(entry_date,'YYYY-MM') as m from live_entries order by m desc limit 24`);
  res.render('reports', { title: 'التقارير', month, summary, partners, categories, methods, months: months.rows.map((x) => x.m) });
});

router.get('/reports.csv', requireLogin, async (req, res) => {
  const month = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : fmt.thisMonth();
  const rows = await ledger.listEntries({ month, limit: 5000 });
  const header = ['التاريخ', 'النوع', 'المبلغ', 'الطريقة', 'العميل', 'الشريك', 'مدفوع', 'التصنيف', 'ملاحظات'];
  const lines = [header.join(',')];
  for (const e of rows) {
    const cells = [fmt.isoDate(e.entry_date), e.kindLabel, e.amount, fmt.METHODS[e.method] || e.method, e.customer_name || '', e.partner_name || '', e.paid ? 'نعم' : 'لا', e.category || '', (e.note || '').replace(/[\r\n]+/g, ' ')];
    lines.push(cells.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','));
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="2m-ledger-${month}.csv"`);
  res.send('\uFEFF' + lines.join('\n'));
});

// ---------- settings ----------
router.get('/stock', requireLogin, async (req, res) => {
  const [products, stock, lots] = await Promise.all([ledger.products(), ledger.stockSummary(), ledger.allLots()]);
  products.forEach((p) => { p.lots = lots.filter((l) => l.product_id === p.id); });
  res.render('stock', { title: 'المخزن', products, stock, message: req.query.saved ? 'saved' : null, error: null });
});

router.post('/stock', requireLogin, async (req, res) => {
  const b = req.body || {};
  try {
    await ledger.addProduct({
      name: b.name,
      category: b.category,
      qty: Number(fmt.parseAmount(b.qty)) || 0,
      unit: b.unit || 'قطعة',
      unit_cost: Number(fmt.parseAmount(b.unit_cost)) || 0,
    });
    res.redirect(base + '/stock?saved=1');
  } catch (e) {
    const [products, stock] = await Promise.all([ledger.products(), ledger.stockSummary()]);
    res.status(400).render('stock', { title: 'المخزن', products, stock, message: null, error: String(e.message || e) });
  }
});

router.post('/stock/:id/move', requireLogin, async (req, res) => {
  const b = req.body || {};
  const n = Math.abs(Number(fmt.parseAmount(b.qty)) || 0);
  const signed = b.dir === 'out' ? -n : n;
  await ledger.adjustProduct(req.params.id, signed, {});
  res.redirect(base + '/stock?saved=1');
});

router.post('/stock/:id/edit', requireLogin, async (req, res) => {
  const b = req.body || {};
  await ledger.adjustProduct(req.params.id, 0, {
    name: b.name,
    unit_cost: b.unit_cost === '' ? undefined : Number(fmt.parseAmount(b.unit_cost)) || 0,
  });
  res.redirect(base + '/stock?saved=1');
});

// ---------- الأزاز: كتالوج صور (مش مخزن) ----------
router.get('/azaz', requireLogin, async (req, res) => {
  res.render('azaz', { title: 'الأزاز', groups: require('../gallery') });
});

router.get('/settings', requireLogin, async (req, res) => {
  const users = await db.query('select id, username, name, role, active from users order by id');
  res.render('settings', { title: 'الإعدادات', users: users.rows, message: req.query.ok || null, apiOn: Boolean(process.env.API_TOKEN) });
});

router.post('/settings/password', requireLogin, async (req, res) => {
  const u = currentUser(req);
  const row = await db.query('select * from users where id = $1', [u.id]);
  const me = row.rows[0];
  if (!me || !check(String(req.body.current || ''), me.password_hash)) {
    return res.status(400).render('error', { title: 'مشكلة', message: 'كلمة السر الحالية مش صح.' });
  }
  const next = String(req.body.next || '');
  if (next.length < 6) return res.status(400).render('error', { title: 'مشكلة', message: 'كلمة السر الجديدة قصيرة، خليها 6 حروف على الأقل.' });
  await db.query('update users set password_hash = $1 where id = $2', [hash(next), me.id]);
  res.redirect(base + '/settings?ok=password');
});

router.post('/settings/users', requireLogin, async (req, res) => {
  const me = currentUser(req);
  if (me.role !== 'owner') return res.status(403).render('error', { title: 'مش مسموح', message: 'إضافة المستخدمين لصاحب الحساب بس.' });
  const name = String(req.body.name || '').trim();
  const username = String(req.body.username || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  if (!name || !username || password.length < 6) {
    return res.status(400).render('error', { title: 'مشكلة', message: 'اكتب الاسم واسم الدخول وكلمة سر 6 حروف على الأقل.' });
  }
  try {
    await db.query('insert into users (username, name, role, password_hash, active) values ($1,$2,$3,$4,true)',
      [username, name, req.body.role === 'owner' ? 'owner' : 'partner', hash(password)]);
  } catch (e) {
    return res.status(400).render('error', { title: 'مشكلة', message: 'اسم الدخول ده مستخدم قبل كده.' });
  }
  res.redirect(base + '/settings?ok=user');
});

router.post('/settings/users/:id/password', requireLogin, async (req, res) => {
  const me = currentUser(req);
  if (me.role !== 'owner') return res.status(403).render('error', { title: 'مش مسموح', message: 'تغيير كلمة سر حد تاني لصاحب الحساب بس.' });
  const next = String(req.body.password || '');
  if (next.length < 6) return res.status(400).render('error', { title: 'مشكلة', message: 'كلمة السر قصيرة.' });
  await db.query('update users set password_hash = $1, active = true where id = $2', [hash(next), Number(req.params.id)]);
  res.redirect(base + '/settings?ok=user');
});

router.post('/settings/users/:id/rename', requireLogin, async (req, res) => {
  const me = currentUser(req);
  if (me.role !== 'owner') return res.status(403).render('error', { title: 'مش مسموح', message: 'لصاحب الحساب بس.' });
  const name = String(req.body.name || '').trim();
  if (name) await db.query('update users set name = $1 where id = $2', [name, Number(req.params.id)]);
  res.redirect(base + '/settings?ok=user');
});

module.exports = router;
