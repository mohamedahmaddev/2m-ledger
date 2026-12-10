'use strict';
const db = require('./db');
const { KINDS, isoDate } = require('./format');

const CASH_EXPR = `case
    when kind = 'opening' then amount
    when kind in ('deposit','contribution','loan') then amount
    when kind = 'collection' then amount
    when kind = 'sale' and paid then amount
    when kind in ('withdrawal','loan_repay') then -amount
    when kind in ('purchase','expense') and partner_id is null then -amount
    else 0 end`;

async function summary() {
  const r = await db.query(`
    select
      coalesce(sum(${CASH_EXPR}), 0) as cash,
      coalesce(sum(case when kind = 'sale' then amount else 0 end), 0) as sales_total,
      coalesce(sum(case when kind = 'sale' then 1 else 0 end), 0) as sales_count,
      coalesce(sum(case when kind = 'sale' and not paid then amount else 0 end), 0)
        - coalesce(sum(case when kind = 'collection' then amount else 0 end), 0) as receivables,
      coalesce(sum(case when kind in ('purchase','expense') then amount else 0 end), 0) as spend_total,
      coalesce(sum(case when kind = 'sale' then coalesce(qty, 0) * coalesce(unit_cost, 0) else 0 end), 0) as cogs,
      coalesce(sum(case when kind = 'collection' then amount else 0 end), 0) as collections_total,
      coalesce(sum(case when kind = 'sale' then amount else 0 end), 0)
        - coalesce(sum(case when kind in ('purchase','expense') then amount else 0 end), 0) as gross_profit
    from live_entries`);
  const s = r.rows[0] || {};
  for (const k of Object.keys(s)) s[k] = Number(s[k] || 0);
  s.profit = s.sales_total - s.cogs;
  return s;
}

async function monthSummary(month) {
  const r = await db.query(`
    select
      coalesce(sum(case when kind = 'sale' then amount else 0 end), 0) as sales_total,
      coalesce(sum(case when kind = 'collection' then amount else 0 end), 0) as collections_total,
      coalesce(sum(case when kind in ('purchase','expense') then amount else 0 end), 0) as spend_total,
      coalesce(sum(case when kind = 'sale' then amount else 0 end), 0)
        - coalesce(sum(case when kind in ('purchase','expense') then amount else 0 end), 0) as net,
      count(*) as entries_count
    from live_entries
    where to_char(entry_date, 'YYYY-MM') = $1`, [month]);
  const s = r.rows[0] || {};
  for (const k of Object.keys(s)) s[k] = Number(s[k] || 0);
  return s;
}

async function partners() {
  const r = await db.query(`
    select u.id, u.name, u.role, u.username, u.active, u.pocket_is_loan,
      coalesce(sum(case when e.kind in ('deposit','contribution') then e.amount else 0 end), 0) as deposited,
      coalesce(sum(case when e.kind in ('purchase','expense') and e.partner_id = u.id then e.amount else 0 end), 0) as paid_out_of_pocket,
      coalesce(sum(case when e.kind = 'withdrawal' then e.amount else 0 end), 0) as withdrawn,
      coalesce(sum(case when e.kind = 'loan' then e.amount when e.kind = 'loan_repay' then -e.amount else 0 end), 0) as loans_cash
    from users u
    left join live_entries e on e.partner_id = u.id
    where u.role in ('owner','partner')
    group by u.id, u.name, u.role, u.username, u.active, u.pocket_is_loan
    order by u.role, u.id`);
  return r.rows.map((p) => {
    const deposited = Number(p.deposited), oop = Number(p.paid_out_of_pocket), withdrawn = Number(p.withdrawn);
    const loansCash = Number(p.loans_cash);
    const pocketLoan = p.pocket_is_loan ? oop : 0;
    return {
      ...p,
      deposited, paid_out_of_pocket: oop, withdrawn,
      contributed: deposited + (p.pocket_is_loan ? 0 : oop) - withdrawn,
      loans_owed: pocketLoan + loansCash,
    };
  });
}

async function funding() {
  const [needsR, people] = await Promise.all([
    db.query('select * from funding_needs order by need_date desc, id desc limit 50'),
    partners(),
  ]);
  const needs = needsR.rows.map((n) => ({ ...n, amount: Number(n.amount), entry_date: isoDate(n.need_date) }));
  const totalNeed = needs.reduce((a, n) => a + n.amount, 0);
  const count = people.length || 1;
  const share = totalNeed / count;
  const paidTotal = people.reduce((a, p) => a + p.contributed, 0);
  const rows = people.map((p) => ({ ...p, share, diff: p.contributed - share }));
  let settle = null;
  if (people.length === 2) {
    const [a, b] = rows;
    const d = a.contributed - b.contributed;
    if (Math.abs(d) > 0.004) {
      const more = d > 0 ? a : b;
      const less = d > 0 ? b : a;
      settle = { from: less.name, to: more.name, amount: Math.abs(d) / 2 };
    }
  }
  const loansTotal = people.reduce((a, p) => a + Math.max(0, p.loans_owed), 0);
  return { needs, totalNeed, share, paidTotal, remaining: totalNeed - paidTotal, rows, settle, loansTotal, count };
}

async function addFundingNeed({ need_date, amount, note }, user) {
  const a = Number(amount);
  if (!(a > 0)) throw new Error('المبلغ لازم يكون أكبر من صفر');
  const r = await db.query(
    'insert into funding_needs (need_date, amount, note, created_by) values ($1,$2,$3,$4) returning id',
    [need_date || null, a, note || null, user ? user.id : null]);
  return r.rows[0].id;
}

async function customers() {
  const r = await db.query(`
    select c.id, c.name, c.phone, c.note,
      coalesce(sum(case when e.kind = 'sale' and not e.paid then e.amount
                        when e.kind = 'collection' then -e.amount else 0 end), 0) as balance,
      coalesce(sum(case when e.kind = 'sale' then e.amount else 0 end), 0) as total_sales,
      count(case when e.kind = 'sale' then 1 end) as sales_count,
      (select count(*) from orders o where o.customer_id = c.id and o.status = 'pending') as pending_orders
    from customers c
    left join live_entries e on e.customer_id = c.id
    group by c.id, c.name, c.phone, c.note
    order by balance desc, c.name`);
  return r.rows.map((c) => ({ ...c, balance: Number(c.balance), total_sales: Number(c.total_sales), sales_count: Number(c.sales_count), pending_orders: Number(c.pending_orders || 0) }));
}


// ---------- orders (طلبات) ----------
async function orders(customerId) {
  const r = await db.query(`
    select o.*, u.name as created_by_name
    from orders o left join users u on u.id = o.created_by
    where o.customer_id = $1
    order by (o.status = 'delivered'), o.order_date desc, o.id desc`, [customerId]);
  return r.rows.map((o) => ({
    ...o,
    price: o.price === null ? null : Number(o.price),
    order_date: isoDate(o.order_date),
  }));
}

async function addOrder({ customer_id, item, variant, price, order_date, note }, user) {
  const name = String(item || '').trim();
  if (!name) throw new Error('اكتب اسم الطلب');
  const r = await db.query(
    `insert into orders (customer_id, item, variant, price, order_date, note, created_by)
     values ($1,$2,$3,$4,$5,$6,$7) returning id`,
    [customer_id, name, (variant || '').trim() || null, price === null || price === '' || price === undefined ? null : price, order_date || isoDate(new Date()), (note || '').trim() || null, (user && user.id) || null]);
  return r.rows[0].id;
}

async function deliverOrder(id, user) {
  const r = await db.query(
    `update orders set status = 'delivered', delivered_at = now() where id = $1 and status = 'pending' returning customer_id`,
    [id]);
  return r.rows[0] || null;
}

async function deleteOrder(id) {
  const r = await db.query('delete from orders where id = $1 returning customer_id', [id]);
  return r.rows[0] || null;
}

async function pendingOrders() {
  const r = await db.query(`
    select o.id, o.item, o.variant, o.price, o.order_date, c.name as customer_name, c.id as customer_id
    from orders o join customers c on c.id = o.customer_id
    where o.status = 'pending'
    order by o.order_date desc, o.id desc limit 50`);
  return r.rows.map((o) => ({ ...o, price: o.price === null ? null : Number(o.price), order_date: isoDate(o.order_date) }));
}

async function recentEntries(limit) {
  const r = await db.query(`
    select e.*, c.name as customer_name, u.name as partner_name
    from live_entries e
    left join customers c on c.id = e.customer_id
    left join users u on u.id = e.partner_id
    order by e.entry_date desc, e.id desc
    limit $1`, [limit || 10]);
  return r.rows.map(decorate);
}

function decorate(e) {
  const kind = KINDS[e.kind] || { label: e.kind, tone: 'in' };
  return { ...e, kindLabel: kind.label, tone: kind.tone, amount: Number(e.amount), entry_date: isoDate(e.entry_date) };
}

async function listEntries({ month, kind, customerId, limit }) {
  const where = [];
  const params = [];
  if (month) { params.push(month); where.push(`to_char(e.entry_date, 'YYYY-MM') = $${params.length}`); }
  if (kind && KINDS[kind]) { params.push(kind); where.push(`e.kind = $${params.length}`); }
  if (customerId) { params.push(customerId); where.push(`e.customer_id = $${params.length}`); }
  params.push(limit || 200);
  const r = await db.query(`
    select e.*, c.name as customer_name, u.name as partner_name
    from live_entries e
    left join customers c on c.id = e.customer_id
    left join users u on u.id = e.partner_id
    ${where.length ? 'where ' + where.join(' and ') : ''}
    order by e.entry_date desc, e.id desc
    limit $${params.length}`, params);
  return r.rows.map(decorate);
}

async function byCategory(month) {
  const r = await db.query(`
    select coalesce(nullif(trim(category), ''), 'غير محدد') as category,
           sum(amount) as total, count(*) as n
    from live_entries
    where kind in ('purchase','expense') and to_char(entry_date, 'YYYY-MM') = $1
    group by 1 order by total desc`, [month]);
  return r.rows.map((x) => ({ ...x, total: Number(x.total), n: Number(x.n) }));
}

async function byMethod(month) {
  const r = await db.query(`
    select method, sum(${CASH_EXPR}) as net
    from live_entries
    where to_char(entry_date, 'YYYY-MM') = $1
    group by method order by net desc`, [month]);
  return r.rows.map((x) => ({ ...x, net: Number(x.net) }));
}

async function findOrCreateCustomer(name, phone) {
  const clean = String(name || '').trim();
  if (!clean) return null;
  const found = await db.query('select id from customers where lower(name) = lower($1) limit 1', [clean]);
  if (found.rows[0]) return found.rows[0].id;
  const ins = await db.query('insert into customers (name, phone) values ($1, $2) returning id', [clean, phone || null]);
  return ins.rows[0].id;
}

async function addEntry(input, user) {
  const { entry_date, kind, amount, method, customer_name, customer_id, partner_id, paid, note, category, source, product_id, qty } = input;
  const amt = Number(amount);
  if (!KINDS[kind]) throw new Error('نوع الحركة مش معروف');
  if (!(amt > 0)) throw new Error('المبلغ لازم يكون أكبر من صفر');
  const date = /^\d{4}-\d{2}-\d{2}$/.test(entry_date || '') ? entry_date : new Date().toISOString().slice(0, 10);

  let cid = customer_id || null;
  if (!cid && customer_name && (kind === 'sale' || kind === 'collection')) {
    cid = await findOrCreateCustomer(customer_name);
  }
  const paidFlag = kind === 'sale' ? !(paid === false || paid === 'false' || paid === '0' || paid === 0) : true;

  const pid = product_id ? Number(product_id) : null;
  const q = Number(qty) || 0;

  const r = await db.query(`
    insert into entries (entry_date, kind, amount, method, customer_id, partner_id, paid, note, category, source, created_by, product_id, qty, unit_cost)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,
      case when $2 = 'sale' and $12::int is not null then (select unit_cost from products where id = $12::int) else null end)
    returning id`,
    [date, kind, amt, method || 'cash', cid, partner_id || null, paidFlag, note || null, category || null, source || 'app', user ? user.id : null, pid, q > 0 ? q : null]);

  if (pid && q > 0) {
    if (kind === 'sale') {
      await db.query('update products set qty = greatest(0, qty - $2) where id = $1', [pid, q]);
    } else if (kind === 'purchase') {
      await db.query('update products set qty = qty + $2, unit_cost = case when $2 > 0 then round($3::numeric / $2, 2) else unit_cost end where id = $1', [pid, q, amt]);
    }
  }
  return r.rows[0].id;
}

async function deleteEntry(id, user) {
  await db.query('update entries set deleted_at = now(), deleted_by = $2 where id = $1 and deleted_at is null',
    [id, user ? user.id : null]);
}


async function products() {
  const r = await db.query(`select id, name, category, qty, unit, unit_cost, image from products where active order by category nulls last, name`);
  return r.rows.map((p) => ({
    ...p,
    qty: Number(p.qty),
    unit_cost: Number(p.unit_cost),
    value: Number(p.qty) * Number(p.unit_cost),
  }));
}

async function stockSummary() {
  const r = await db.query(`
    select coalesce(sum(qty * unit_cost), 0) as value,
           coalesce(sum(qty), 0) as qty,
           count(*)::int as n
    from products where active`);
  const row = r.rows[0] || {};
  return { value: Number(row.value || 0), qty: Number(row.qty || 0), n: Number(row.n || 0) };
}

async function addProduct(input) {
  const name = String(input.name || '').trim();
  if (!name) throw new Error('اسم الصنف مطلوب');
  const qty = Number(input.qty) || 0;
  const unitCost = Number(input.unit_cost) || 0;
  const r = await db.query(
    `insert into products (name, category, qty, unit, unit_cost) values ($1,$2,$3,$4,$5) returning id`,
    [name, input.category || null, qty, input.unit || 'قطعة', unitCost]);
  return r.rows[0].id;
}

async function adjustProduct(id, delta, fields) {
  const d = Number(delta) || 0;
  const sets = ['qty = greatest(0, qty + $2)'];
  const params = [Number(id), d];
  if (fields && fields.name) { params.push(String(fields.name).trim()); sets.push(`name = $${params.length}`); }
  if (fields && fields.unit_cost !== undefined && fields.unit_cost !== '') { params.push(Number(fields.unit_cost) || 0); sets.push(`unit_cost = $${params.length}`); }
  await db.query(`update products set ${sets.join(', ')} where id = $1`, params);
}

async function topItems(limit) {
  const r = await db.query(`
    select coalesce(nullif(trim(note), ''), 'بيع بدون اسم') as item,
           sum(amount) as total, count(*) as n
    from live_entries where kind = 'sale'
    group by 1 order by total desc limit $1`, [limit || 6]);
  const rows = r.rows.map((x) => ({ item: x.item, total: Number(x.total), n: Number(x.n) }));
  const max = Math.max(1, ...rows.map((x) => x.total));
  return rows.map((x) => ({ ...x, pct: Math.round((x.total / max) * 100) }));
}

async function dailySeries(days) {
  const n = days || 14;
  const r = await db.query(`
    select to_char(d.day, 'YYYY-MM-DD') as day,
      coalesce(sum(case when e.kind = 'sale' then e.amount else 0 end), 0) as sales,
      coalesce(sum(case when e.kind in ('purchase','expense') then e.amount else 0 end), 0) as spend
    from generate_series(current_date - ($1::int - 1) * interval '1 day', current_date, interval '1 day') as d(day)
    left join live_entries e on e.entry_date = d.day::date
    group by d.day order by d.day`, [n]);
  const rows = r.rows.map((x) => ({ day: x.day, sales: Number(x.sales), spend: Number(x.spend) }));
  const max = Math.max(1, ...rows.map((x) => x.sales));
  return rows.map((x) => ({ ...x, pct: Math.round((x.sales / max) * 100), label: String(Number(x.day.slice(8, 10))) }));
}

async function monthlySeries(months) {
  const n = months || 6;
  const r = await db.query(`
    select to_char(entry_date, 'YYYY-MM') as month,
      coalesce(sum(case when kind = 'sale' then amount else 0 end), 0) as sales,
      coalesce(sum(case when kind in ('purchase','expense') then amount else 0 end), 0) as spend
    from live_entries
    where entry_date >= date_trunc('month', current_date) - ($1::int - 1) * interval '1 month'
    group by 1 order by 1`, [n]);
  return r.rows.map((x) => {
    const sales = Number(x.sales), spend = Number(x.spend);
    return { month: x.month, sales, spend, profit: sales - spend };
  });
}

async function stats() {
  const [totals, people, items, daily, monthly, stock, items_left] = await Promise.all([
    summary(), partners(), topItems(6), dailySeries(14), monthlySeries(6), stockSummary(), products(),
  ]);
  return { totals, partners: people, topItems: items, daily, monthly, stock, products: items_left };
}

async function updateEntry(id, input) {
  const { entry_date, amount, method, note, category, paid } = input;
  const a = Number(amount);
  if (!(a >= 0)) throw new Error('المبلغ مش صح');
  const r = await db.query(
    `update entries set entry_date = coalesce($2, entry_date), amount = $3, method = coalesce($4, method),
       note = $5, category = $6, paid = coalesce($7, paid) where id = $1 returning id`,
    [id, entry_date || null, a, method || null, note || null, category || null, typeof paid === 'boolean' ? paid : null]);
  if (!r.rows.length) throw new Error('الحركة دي مش موجودة');
  return r.rows[0].id;
}

async function restoreEntry(id) {
  await db.query('update entries set deleted_at = null, deleted_by = null where id = $1', [id]);
}

async function trash(limit = 100) {
  const r = await db.query(`
    select e.*, u.name as deleted_by_name, c.name as customer_name, pu.name as partner_name
    from entries e
    left join users u on u.id = e.deleted_by
    left join customers c on c.id = e.customer_id
    left join users pu on pu.id = e.partner_id
    where e.deleted_at is not null
    order by e.deleted_at desc, e.id desc limit $1`, [limit]);
  return r.rows.map((e) => ({
    ...e,
    amount: Number(e.amount),
    entry_date: isoDate(e.entry_date),
    deleted_at_label: e.deleted_at ? new Date(e.deleted_at).toISOString().slice(0, 16).replace('T', ' ') : '',
    kindLabel: (KINDS[e.kind] || {}).label || e.kind,
    tone: (KINDS[e.kind] || {}).tone || 'in',
  }));
}

module.exports = { orders, addOrder, deliverOrder, deleteOrder, pendingOrders, updateEntry, restoreEntry, trash, products, stockSummary, addProduct, adjustProduct, summary, monthSummary, partners, funding, addFundingNeed, customers, recentEntries, listEntries, byCategory, byMethod, addEntry, deleteEntry, findOrCreateCustomer, CASH_EXPR, topItems, dailySeries, monthlySeries, stats };
