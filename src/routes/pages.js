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
  const netTotal = Math.round(partners.reduce((a, p) => a + p.net, 0) * 100) / 100;
  const withdrawnTotal = Math.round(partners.reduce((a, p) => a + p.withdrawn, 0) * 100) / 100;
  const depositedTotal = Math.round(partners.reduce((a, p) => a + p.deposited, 0) * 100) / 100;
  res.render('dashboard', { title: 'الرئيسية', summary, month, partners, recent, debtors, loansTotal, netTotal, withdrawnTotal, depositedTotal, saved: req.query.saved === '1' });
});

// ---------- entries ----------
router.get('/entries', requireLogin, async (req, res) => {
  const month = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : '';
  const kind = req.query.kind && fmt.KINDS[req.query.kind] ? req.query.kind : '';
  const state = ['paid', 'credit', 'partial'].includes(req.query.state) ? req.query.state : '';
  const customerId = Number(req.query.customer) || null;
  const [allEntries, monthsRes, customers] = await Promise.all([
    ledger.listEntries({ month, kind, customerId, limit: 200 }),
    db.query(`select distinct to_char(entry_date,'YYYY-MM') as m from live_entries order by m desc limit 24`),
    ledger.customers(),
  ]);
  let entries = allEntries;
  if (state) entries = await filterByState(allEntries, state);
  const totals = entries.reduce((acc, e) => {
    if (e.tone === 'in') acc.in += e.amount; else acc.out += e.amount;
    return acc;
  }, { in: 0, out: 0 });
  const months = monthsRes.rows.map((r) => r.m);
  if (month && !months.includes(month)) months.unshift(month);
  res.render('entries', { title: 'الحركات', entries, month, kind, state, customerId, customers, totals, months, deleted: req.query.deleted === '1' });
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

// أصناف الحركة بتيجي من الفورم كحقول متكررة: item_name / item_qty / item_price
function parseItems(b) {
  const arr = (v) => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]);
  const names = arr(b.item_name);
  const qtys = arr(b.item_qty);
  const prices = arr(b.item_price);
  const prods = arr(b.item_product_id);
  const news = arr(b.item_new_stock);
  const n = Math.max(names.length, qtys.length, prices.length);
  const out = [];
  for (let i = 0; i < n; i++) {
    const q = fmt.parseAmount(qtys[i]);
    const pid = Number(fmt.parseAmount(prods[i]));
    out.push({
      name: String(names[i] || '').trim(),
      qty: Number.isFinite(q) && q > 0 ? q : 1,
      unit_price: Math.max(0, fmt.parseAmount(prices[i]) || 0),
      product_id: Number.isFinite(pid) && pid > 0 ? pid : null,
      add_to_stock: String(news[i] || '') === '1',
    });
  }
  return out;
}

router.post('/entries', requireLogin, async (req, res) => {
  const b = req.body || {};
  const items = parseItems(b);
  const amount = fmt.parseAmount(b.amount);
  const values = {
    entry_date: b.entry_date || fmt.today(),
    kind: b.kind || 'sale',
    method: b.method || 'cash',
    customer_name: b.customer_name || '',
    partner_id: b.partner_id || '',
    category: b.category || '',
    note: b.note || '',
    // الشيك بوكس القديم بقى خانة «المدفوع»: لو الخانة مش موجودة خالص (API أو عميل قديم)
    // بنسيب القرار لـ addEntry، ولو الخانة فاضية معناها مدفوع بالكامل (الافتراضي في الفورم)
    paid: b.paid === undefined ? undefined : (b.paid === 'on' || b.paid === 'true'),
    paid_amount: b.paid_amount === undefined || b.paid_amount === '' ? undefined : fmt.parseAmount(b.paid_amount),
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
      paid_amount: values.paid_amount,
      note: values.note,
      category: values.category,
      product_id: b.product_id ? Number(b.product_id) : null,
      qty: Number(fmt.parseAmount(b.qty)) || 0,
      items,
      source: 'app',
    }, currentUser(req));
    res.redirect(base + '/?saved=1');
  } catch (e) {
    const [partners, customers, products] = await Promise.all([ledger.partners(), ledger.customers(), ledger.products()]);
    res.status(400).render('entry_form', { title: 'حركة جديدة', partners, customers, products, error: String(e.message || e), values: { ...values, amount: Number.isFinite(amount) ? amount : '', items: items.filter((it) => it.name || it.unit_price > 0) } });
  }
});

router.post('/entries/:id/mix', requireLogin, async (req, res) => {
  const id = Number(req.params.id);
  const arr = (v) => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]);
  const prods = arr(req.body.mix_product_id);
  const grams = arr(req.body.mix_grams);
  const parts = prods.map((p, i) => ({ product_id: Number(p), grams: Number(fmt.parseAmount(grams[i])) || 0 }));
  try {
    await ledger.addMix(id, parts);
    res.redirect(base + `/entries/${id}?mix=1`);
  } catch (e) {
    res.status(400).render('error', { title: 'مشكلة', message: String(e.message || e) });
  }
});

router.post('/entries/:id/mix/:mixId/delete', requireLogin, async (req, res) => {
  const id = Number(req.params.id);
  await ledger.deleteMix(req.params.mixId);
  res.redirect(base + `/entries/${id}?mix=1`);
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
  const items = await ledger.entryItems(id);
  const mixes = await ledger.mixesFor(id);
  const meta = fmt.KINDS[row.kind] || { label: row.kind, tone: 'in' };
  const total = Number(row.amount) || 0;
  let paidAmount = null;
  let due = 0;
  let payments = [];
  if (row.kind === 'sale') {
    const fig = await invoiceFigures(row);
    paidAmount = fig.paidAmount;
    due = fig.due;
    payments = fig.payments;
  }
  const entry = {
    ...row,
    amount: total,
    paidAmount,
    due,
    entry_date: fmt.isoDate(row.entry_date),
    kindLabel: meta.label,
    tone: meta.tone,
    created_at_label: row.created_at ? new Date(row.created_at).toISOString().slice(0, 10) : '',
  };
  const mixCost = Math.round(mixes.reduce((a, m) => a + m.cost, 0) * 100) / 100;
  const lots = row.kind === 'sale' ? await ledger.entryLots(id) : [];
  const lotsQty = lots.reduce((a, l) => a + l.qty, 0);
  const lotsAvg = lotsQty > 0 ? Math.round((lots.reduce((a, l) => a + l.qty * l.unit_cost, 0) / lotsQty) * 100) / 100 : null;
  const itemsEditable = row.kind === 'sale' || row.kind === 'purchase' || row.kind === 'goods_taken';
  const products = itemsEditable ? await ledger.products() : [];
  res.render('entry', { title: entry.kindLabel, entry, items, lots, lotsAvg, payments, mixes, mixCost, products, itemsEditable, saved: req.query.saved === '1', mixSaved: req.query.mix === '1', itemsSaved: req.query.items === '1', itemsError: req.query.itemserr ? String(req.query.itemserr) : null });
});

// ---------- فاتورة الحركة ----------
// الدفعات (تحصيل) مش مربوطة بفاتورة معيّنة، فبنوزّعها على المبيعات الآجلة
// بالأقدم أولاً (FIFO) عشان الفاتورة تعرف اتدفع منها قد إيه وليه باقي.
function allocateCollections(rows) {
  const remaining = new Map();       // فاتورة -> الباقي عليها (بعد المدفوع وقت البيع وبعد التحصيلات)
  const fromCollections = new Map();  // فاتورة -> اللي اتدفع عليها من تحصيلات
  const history = new Map();          // فاتورة -> [{ id, entry_date, method, amount, note }]
  const order = [];
  const record = (saleId, coll, amt) => {
    if (!(amt > 0)) return;
    const list = history.get(saleId) || [];
    list.push({
      id: coll.id,
      entry_date: coll.entry_date,
      method: coll.method,
      amount: Math.round(amt * 100) / 100,
      note: coll.note || '',
    });
    history.set(saleId, list);
  };
  for (const r of rows) {
    const amt = Number(r.amount) || 0;
    if (r.kind === 'sale') {
      const upFront = Number(r.paid_amount != null ? r.paid_amount : (r.paid ? amt : 0)) || 0;
      order.push(r.id);
      remaining.set(r.id, Math.max(0, Math.round((amt - upFront) * 100) / 100));
    } else if (r.kind === 'collection') {
      let pool = amt;
      const target = r.settles_entry_id && remaining.has(r.settles_entry_id) ? r.settles_entry_id : null;
      if (target) {
        const take = Math.min(pool, remaining.get(target));
        remaining.set(target, remaining.get(target) - take);
        fromCollections.set(target, (fromCollections.get(target) || 0) + take);
        record(target, r, take);
        pool -= take;
      }
      for (const id of order) {
        if (pool <= 0) break;
        const left = remaining.get(id);
        if (left <= 0) continue;
        const take = Math.min(pool, left);
        remaining.set(id, left - take);
        fromCollections.set(id, (fromCollections.get(id) || 0) + take);
        record(id, r, take);
        pool -= take;
      }
    }
  }
  return { remaining, fromCollections, history };
}

// المبالغ اللي بتتحسب عليها الفاتورة: المدفوع وقت البيع + التحصيلات اللي اتحطت عليها
async function invoiceFigures(entryRow) {
  const total = Number(entryRow.amount) || 0;
  const upFront = Math.min(total, Number(entryRow.paid_amount != null ? entryRow.paid_amount : (entryRow.paid ? total : 0)) || 0);
  let paidAmount = upFront;
  let due = Math.max(0, Math.round((total - upFront) * 100) / 100);
  let customerBalance = 0;
  let payments = [];
  if (entryRow.customer_id) {
    const all = (await db.query(`
      select id, kind, amount, paid, paid_amount, settles_entry_id, entry_date, method, note from live_entries
      where customer_id = $1 and kind in ('sale','collection')
      order by entry_date, id`, [entryRow.customer_id])).rows;
    const alloc = allocateCollections(all);
    payments = (alloc.history.get(entryRow.id) || []).slice().sort((a, b) => String(b.entry_date).localeCompare(String(a.entry_date)) || b.id - a.id);
    paidAmount = Math.min(total, Math.round((upFront + (alloc.fromCollections.get(entryRow.id) || 0)) * 100) / 100);
    due = Math.round((alloc.remaining.get(entryRow.id) || 0) * 100) / 100;
    customerBalance = Math.round([...alloc.remaining.values()].reduce((a, b) => a + b, 0) * 100) / 100;
  }
  return { total, upFront, paidAmount, due, customerBalance, payments };
}

router.get('/entries/:id/invoice', requireLogin, async (req, res) => {
  const id = Number(req.params.id);
  const r = await db.query(`
    select e.*, c.name as customer_name, c.phone as customer_phone, u.name as partner_name
    from live_entries e
    left join customers c on c.id = e.customer_id
    left join users u on u.id = e.partner_id
    where e.id = $1`, [id]);
  const row = r.rows[0];
  if (!row) {
    return res.status(404).render('error', {
      title: 'مفيش فاتورة',
      message: 'الحركة دي مش موجودة أو اتحذفت، والفاتورة مبتطلعش إلا لحركة موجودة في الدفتر.',
    });
  }
  if (row.kind !== 'sale') {
    return res.status(400).render('error', {
      title: 'مفيش فاتورة',
      message: 'الفواتير بتطلع لحركات البيع بس.',
    });
  }

  const total = Number(row.amount) || 0;
  let items = await ledger.entryItems(id);
  if (!items.length) {
    // شبكة أمان: أي حركة من غير أصناف تطلع بسطر واحد من وصفها ومبلغها
    const q = Number(row.qty) > 0 ? Number(row.qty) : 1;
    items = [{ name: String(row.note || row.category || 'صنف').trim(), qty: q, unit_price: Math.round((total / q) * 100) / 100, amount: total }];
  }
  const pieces = Math.round(items.reduce((a, it) => a + it.qty, 0) * 1000) / 1000;
  const fig = await invoiceFigures(row);
  const paidAmount = fig.paidAmount;
  const due = fig.due;
  const customerBalance = fig.customerBalance;
  const isoEntryDate = fmt.isoDate(row.entry_date);
  const inv = {
    no: fmt.invoiceNo({ id: row.id, entry_date: isoEntryDate }),
    pieces,
    items: items.length,
    total,
    paidAmount: Math.round(paidAmount * 100) / 100,
    due,
    state: due > 0 ? (paidAmount > 0 ? 'partial' : 'credit') : 'paid',
    methodLabel: fmt.METHODS[row.method] || row.method || '',
    customerBalance,
  };

  const payError = req.query.err === 'amount' ? 'اكتب مبلغ الدفعة الأول.'
    : req.query.err === 'over' ? 'المبلغ أكبر من المتبقي على الفاتورة.'
    : req.query.err === 'sale' ? 'الدفعة بتتسجل على فواتير البيع بس.'
    : '';
  res.render('invoice', {
    title: 'فاتورة ' + inv.no,
    entry: { ...row, amount: total, entry_date: isoEntryDate },
    items,
    inv,
    payments: fig.payments,
    payError,
    paySaved: req.query.saved === '1',
    payLeft: due,
    customer: row.customer_name || 'عميل نقدي',
    customerPhone: row.customer_phone || '',
  });
});

// تسجيل دفعة على فاتورة معيّنة من صفحة الفاتورة نفسها
router.post('/entries/:id/pay', requireLogin, async (req, res) => {
  const id = Number(req.params.id);
  const r = await db.query(`select * from live_entries where id = $1`, [id]);
  const row = r.rows[0];
  if (!row) return res.redirect(base + '/entries?deleted=1');
  if (row.kind !== 'sale') return res.redirect(base + '/entries/' + id + '/invoice?err=sale');

  const fig = await invoiceFigures(row);
  const amount = Math.round(fmt.parseAmount(req.body.amount) * 100) / 100;
  if (!(amount > 0)) return res.redirect(base + '/entries/' + id + '/invoice?err=amount');
  // مفيش دفع زيادة عن المتبقي
  if (amount > fig.due + 0.005) return res.redirect(base + '/entries/' + id + '/invoice?err=over');

  try {
    await ledger.addEntry({
      entry_date: req.body.entry_date || fmt.today(),
      kind: 'collection',
      amount,
      method: req.body.method || 'cash',
      customer_id: row.customer_id || null,
      settles_entry_id: id,
      note: req.body.note || ('دفعة على فاتورة ' + fmt.invoiceNo({ id: row.id, entry_date: fmt.isoDate(row.entry_date) })),
      source: 'app',
    }, currentUser(req));
  } catch (e) {
    return res.redirect(base + '/entries/' + id + '/invoice?err=amount');
  }
  res.redirect(base + '/entries/' + id + '/invoice?saved=1');
});

router.post('/entries/:id/items', requireLogin, async (req, res) => {
  const id = Number(req.params.id);
  const b = req.body || {};
  const arr = (v) => (Array.isArray(v) ? v : (v === undefined || v === null ? [] : [v]));
  const names = arr(b.item_name);
  const qtys = arr(b.item_qty);
  const prices = arr(b.item_price);
  const prods = arr(b.item_product_id);
  const links = arr(b.item_link);
  const news = arr(b.item_new_stock);
  const items = names.map((n, i) => {
    const linked = String(links[i] || '') === '1';
    return {
      name: n,
      qty: Number(fmt.parseAmount(qtys[i])) || 0,
      unit_price: Number(fmt.parseAmount(prices[i])) || 0,
      product_id: linked && prods[i] ? Number(prods[i]) : null,
      add_to_stock: linked && String(news[i] || '') === '1',
    };
  });
  try {
    await ledger.replaceItems(id, items, { paidTotal: b.paid_total });
    res.redirect(base + '/entries/' + id + '?items=1');
  } catch (e) {
    res.redirect(base + '/entries/' + id + '?itemserr=' + encodeURIComponent(String(e.message || e)));
  }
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
      paid_amount: req.body.paid_amount === undefined || req.body.paid_amount === '' ? undefined : fmt.parseAmount(req.body.paid_amount),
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
  const delta = (e) => (e.kind === 'sale' ? e.amount - (e.paidAmount || 0) : e.kind === 'opening_debt' ? e.amount : e.kind === 'collection' ? -e.amount : 0);
  const balance = entries.reduce((a, e) => a + delta(e), 0);
  // oldest first so each row can carry the balance after it, then show newest first
  const chrono = entries.slice().reverse();
  let run = 0;
  const withRun = chrono.map((e) => { run += delta(e); return { ...e, after: run }; }).reverse();
  const took = entries.filter((e) => e.kind === 'sale').reduce((a, e) => a + e.amount, 0);
  const paid = entries.filter((e) => e.kind === 'sale').reduce((a, e) => a + (e.paidAmount || 0), 0)
    + entries.filter((e) => e.kind === 'collection').reduce((a, e) => a + e.amount, 0);
  // الدين القديم بيتعرض لوحده عشان الحساب يفضل مفهوم: اللي خده بضاعة + الدين القديم = اللي دفعه
  const oldDebt = entries.filter((e) => e.kind === 'opening_debt').reduce((a, e) => a + e.amount, 0);
  const alloc = allocateCollections(entries.slice().reverse().map((e) => ({ ...e, amount: Number(e.amount) })));
  const openInvoices = entries
    .filter((e) => e.kind === 'sale' && (alloc.remaining.get(e.id) || 0) > 0)
    .map((e) => ({ id: e.id, label: fmt.invoiceNo(e) + ' · فاضل ' + fmt.egp(alloc.remaining.get(e.id)) }));
  const state = ['paid', 'credit', 'partial'].includes(req.query.state) ? req.query.state : '';
  const customerOrders = await ledger.orders(id);
  const pendingCount = customerOrders.filter((o) => o.status === 'pending').length;
  const flash = req.query.order === '1' ? 'اتضاف الطلب ✓' : req.query.delivered === '1' ? 'اتعلّم إنه اتسلّم ✓'
    : req.query.renamed === '1' ? 'الاسم اتعدّل ✓'
    : req.query.debt === '1' ? 'الدين القديم اتسجل ✓' : null;
  const nameError = req.query.err === 'name' ? 'الاسم لازم يكون من حرفين لـ60 حرف.'
    : req.query.err === 'dup' ? 'فيه عميل تاني بالاسم ده.' : null;
  const shown = state
    ? withRun.filter((e) => {
      if (e.kind !== 'sale') return false;
      const left = Math.round((alloc.remaining.get(e.id) || 0) * 100) / 100;
      const got = Math.round((Number(e.amount) - left) * 100) / 100;
      if (state === 'paid') return left <= 0.005;
      if (state === 'credit') return got <= 0.005;
      return got > 0.005 && left > 0.005;
    })
    : withRun;
  res.render('customer', { title: customer.name, customer, entries: shown, state, entryCount: shown.length, balance, took, paid, oldDebt, openInvoices, orders: customerOrders, pendingCount, flash, nameError });
});


// حالة سداد كل فاتورة: مدفوعة / آجلة / جزئية — بعد المدفوع وقت البيع وبعد التحصيلات
async function filterByState(entries, state) {
  const round2 = (n) => Math.round(n * 100) / 100;
  const ids = [...new Set(entries.filter((e) => e.kind === 'sale' && e.customer_id).map((e) => e.customer_id))];
  const remaining = new Map();
  if (ids.length) {
    const rows = (await db.query(`
      select id, kind, amount, paid, paid_amount, settles_entry_id, customer_id
      from live_entries
      where customer_id = any($1::int[]) and kind in ('sale','collection')
      order by entry_date, id`, [ids])).rows;
    const byCustomer = new Map();
    for (const r of rows) {
      const list = byCustomer.get(r.customer_id) || [];
      list.push({ ...r, amount: Number(r.amount) });
      byCustomer.set(r.customer_id, list);
    }
    for (const list of byCustomer.values()) {
      const alloc = allocateCollections(list);
      for (const [id, left] of alloc.remaining) remaining.set(id, left);
    }
  }
  return entries.filter((e) => {
    if (e.kind !== 'sale') return false;
    const left = remaining.has(e.id) ? remaining.get(e.id) : Math.max(0, round2(Number(e.amount) - (e.paidAmount || 0)));
    const paid = round2(Number(e.amount) - left);
    if (state === 'paid') return left <= 0.005;
    if (state === 'credit') return paid <= 0.005;
    return paid > 0.005 && left > 0.005;
  });
}

// ---------- كشف حساب العميل (كل حركاته في ورقة A4) ----------
router.get('/customers/:id/statement', requireLogin, async (req, res) => {
  const id = Number(req.params.id);
  const r = await db.query('select * from customers where id = $1', [id]);
  const customer = r.rows[0];
  if (!customer) return res.status(404).render('error', { title: 'مش موجود', message: 'العميل ده مش موجود.' });

  const entries = await ledger.listEntries({ customerId: id, limit: 500 });
  const chrono = entries.slice().reverse(); // الأقدم الأول عشان الرصيد يمشي بالترتيب
  const round2 = (n) => Math.round(n * 100) / 100;
  let bal = 0;
  const lines = [];
  for (const e of chrono) {
    let debit = 0;
    let credit = 0;
    let label = '';
    if (e.kind === 'sale') {
      debit = Number(e.amount) || 0;
      credit = Number(e.paidAmount) || 0;
      label = 'فاتورة ' + fmt.invoiceNo(e) + (e.note ? ' · ' + e.note : '');
    } else if (e.kind === 'collection') {
      credit = Number(e.amount) || 0;
      label = 'دفعة' + (e.note ? ' · ' + e.note : '');
    } else {
      continue;
    }
    bal = round2(bal + debit - credit);
    lines.push({ id: e.id, date: e.entry_date, label, debit, credit, balance: bal, kind: e.kind });
  }
  const totals = {
    debit: round2(lines.reduce((a, l) => a + l.debit, 0)),
    credit: round2(lines.reduce((a, l) => a + l.credit, 0)),
    balance: bal,
    count: lines.length,
  };

  // وضع تاني: اللي عليه بس — الفواتير اللي لسه عليها باقي بعد المدفوع وقت البيع وبعد التحصيلات
  const mode = req.query.due === '1' ? 'due' : 'full';
  let open = [];
  if (mode === 'due') {
    const alloc = allocateCollections(entries.slice().reverse().map((e) => ({ ...e, amount: Number(e.amount) })));
    open = entries
      .filter((e) => e.kind === 'sale')
      .map((e) => {
        const total = Number(e.amount) || 0;
        const left = round2(alloc.remaining.get(e.id) || 0);
        return { id: e.id, date: e.entry_date, no: fmt.invoiceNo(e), total, paid: round2(total - left), due: left, note: e.note || '' };
      })
      .filter((x) => x.due > 0)
      .sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.id - b.id);
  }
  const dueTotal = round2(open.reduce((a, x) => a + x.due, 0));

  res.render('customer_statement', {
    title: (mode === 'due' ? 'اللي عليه ' : 'كشف حساب ') + customer.name,
    customer,
    mode,
    lines,
    totals,
    open,
    dueTotal,
    from: lines.length ? lines[0].date : '',
    to: lines.length ? lines[lines.length - 1].date : '',
    printedOn: fmt.today(),
  });
});

// تعديل اسم العميل: الاسم بس — نفس السجل، ونفس الحساب والطلبات والفواتير
router.post('/customers/:id/name', requireLogin, async (req, res) => {
  const id = Number(req.params.id);
  const back = base + '/customers/' + id;
  const name = String(req.body.name || '').replace(/\s+/g, ' ').trim();
  const row = await db.query('select id from customers where id = $1', [id]);
  if (!row.rows.length) return res.redirect(base + '/customers');
  if (name.length < 2 || name.length > 60) return res.redirect(back + '?err=name');
  const dup = await db.query('select id from customers where id <> $1 and lower(btrim(name)) = lower($2)', [id, name]);
  if (dup.rows.length) return res.redirect(back + '?err=dup');
  await db.query('update customers set name = $2 where id = $1', [id, name]);
  res.redirect(back + '?renamed=1');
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

// دين قديم على العميل: مش بيع ومش كاش — بيرفع اللي عليه بس، ويتحصّل بعد كده تحصيل عادي
router.post('/customers/:id/debt', requireLogin, async (req, res) => {
  const id = Number(req.params.id);
  const amount = fmt.parseAmount(req.body.amount);
  try {
    await ledger.addEntry({
      entry_date: req.body.entry_date || fmt.today(),
      kind: 'opening_debt',
      amount,
      method: req.body.method || 'cash',
      customer_id: id,
      note: req.body.note || 'دين قديم قبل ما نبدأ الدفتر',
      source: 'app',
    }, currentUser(req));
    res.redirect(base + `/customers/${id}?debt=1`);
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
      settles_entry_id: Number(req.body.settles_entry_id) || null,
      // الفلوس اللي استلمها شريك ولسه معاه: بتسدد على العميل بس مش بتدخل الصندوق
      held_outside: req.body.held_outside === 'on' || req.body.held_outside === 'true',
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
  const statements = await ledger.loanStatements();
  const loanOptions = [];
  for (const p of partners) {
    const st = statements[p.id];
    if (!st) continue;
    for (const l of st.loans) {
      if (l.remaining > 0) loanOptions.push({ id: l.id, partner_id: p.id, partner: p.name, date: l.date, remaining: l.remaining });
    }
  }
  res.render('partners', { title: 'التمويل والشركاء', saved: req.query.saved === '1', partners, fund, statements, loanOptions, entries: r.rows.map((e) => ({ ...e, amount: Number(e.amount), entry_date: fmt.isoDate(e.entry_date), kindLabel: (fmt.KINDS[e.kind] || {}).label || e.kind, tone: (fmt.KINDS[e.kind] || {}).tone || 'in' })) });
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

const PARTNER_KINDS = { contribution: 'تمويل من شريك', loan: 'سلفة من شريك', loan_repay: 'رد سلفة لشريك', withdrawal: 'فلوس خدها شريك', goods_taken: 'خد بضاعة على حسابه' };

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
      loan_target_id: Number(req.body.loan_target_id) || null,
      // رد السلفة ده اتدفع من فلوس كانت في إيد الشريك، فمش خارج من الصندوق
      from_partner_hand: req.body.from_partner_hand === 'on' || req.body.from_partner_hand === 'true',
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
      price: b.price === '' || b.price === undefined ? null : Number(fmt.parseAmount(b.price)) || 0,
      code: b.code,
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
  const wantsJson = (req.get('accept') || '').indexOf('application/json') >= 0 || req.get('x-requested-with') === 'fetch';
  try {
    await ledger.adjustProduct(req.params.id, 0, {
      name: b.name,
      unit_cost: b.unit_cost === '' ? undefined : Number(fmt.parseAmount(b.unit_cost)) || 0,
      price: b.price === '' ? undefined : Number(fmt.parseAmount(b.price)) || 0,
      code: b.code === undefined ? undefined : String(b.code || '').trim(),
    });
  } catch (e) {
    if (wantsJson) return res.status(400).json({ ok: false, error: String(e.message || e) });
    throw e;
  }
  if (wantsJson) {
    // التعديل من غير ما الصفحة تتعمل لها reload: بنرجّع القيم اللي اتحفظت
    const rows = await db.query('select id, name, qty, unit, unit_cost, price, code from products where id = $1', [Number(req.params.id)]);
    const row = rows.rows[0] || {};
    return res.json({
      ok: true,
      id: Number(row.id),
      name: row.name || '',
      qty: Number(row.qty || 0),
      unit: row.unit || 'قطعة',
      unit_cost: Number(row.unit_cost || 0),
      price: row.price === null || row.price === undefined ? null : Number(row.price),
    });
  }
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
