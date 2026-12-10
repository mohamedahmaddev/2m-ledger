'use strict';
const db = require('./db');
const { KINDS, isoDate } = require('./format');

const CASH_EXPR = `case
    when kind = 'opening' then amount
    when kind = 'deposit' then amount
    when kind = 'collection' then amount
    when kind = 'sale' and paid then amount
    when kind = 'withdrawal' then -amount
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
      coalesce(sum(case when kind = 'collection' then amount else 0 end), 0) as collections_total,
      coalesce(sum(case when kind = 'sale' then amount else 0 end), 0)
        - coalesce(sum(case when kind in ('purchase','expense') then amount else 0 end), 0) as gross_profit
    from entries`);
  const s = r.rows[0] || {};
  for (const k of Object.keys(s)) s[k] = Number(s[k] || 0);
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
    from entries
    where to_char(entry_date, 'YYYY-MM') = $1`, [month]);
  const s = r.rows[0] || {};
  for (const k of Object.keys(s)) s[k] = Number(s[k] || 0);
  return s;
}

async function partners() {
  const r = await db.query(`
    select u.id, u.name, u.role, u.username, u.active,
      coalesce(sum(case
        when e.kind = 'deposit' then e.amount
        when e.kind = 'withdrawal' then -e.amount
        when e.kind in ('purchase','expense') and e.partner_id = u.id then e.amount
        else 0 end), 0) as balance,
      coalesce(sum(case when e.kind = 'deposit' then e.amount else 0 end), 0) as deposited,
      coalesce(sum(case when e.kind in ('purchase','expense') and e.partner_id = u.id then e.amount else 0 end), 0) as paid_out_of_pocket,
      coalesce(sum(case when e.kind = 'withdrawal' then e.amount else 0 end), 0) as withdrawn
    from users u
    left join entries e on e.partner_id = u.id
    where u.role in ('owner','partner')
    group by u.id, u.name, u.role, u.username, u.active
    order by u.role, u.id`);
  return r.rows.map((p) => ({ ...p, balance: Number(p.balance), deposited: Number(p.deposited), paid_out_of_pocket: Number(p.paid_out_of_pocket), withdrawn: Number(p.withdrawn) }));
}

async function customers() {
  const r = await db.query(`
    select c.id, c.name, c.phone, c.note,
      coalesce(sum(case when e.kind = 'sale' and not e.paid then e.amount
                        when e.kind = 'collection' then -e.amount else 0 end), 0) as balance,
      coalesce(sum(case when e.kind = 'sale' then e.amount else 0 end), 0) as total_sales,
      count(case when e.kind = 'sale' then 1 end) as sales_count
    from customers c
    left join entries e on e.customer_id = c.id
    group by c.id, c.name, c.phone, c.note
    order by balance desc, c.name`);
  return r.rows.map((c) => ({ ...c, balance: Number(c.balance), total_sales: Number(c.total_sales), sales_count: Number(c.sales_count) }));
}

async function recentEntries(limit) {
  const r = await db.query(`
    select e.*, c.name as customer_name, u.name as partner_name
    from entries e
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
    from entries e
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
    from entries
    where kind in ('purchase','expense') and to_char(entry_date, 'YYYY-MM') = $1
    group by 1 order by total desc`, [month]);
  return r.rows.map((x) => ({ ...x, total: Number(x.total), n: Number(x.n) }));
}

async function byMethod(month) {
  const r = await db.query(`
    select method, sum(${CASH_EXPR}) as net
    from entries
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
  const { entry_date, kind, amount, method, customer_name, customer_id, partner_id, paid, note, category, source } = input;
  const amt = Number(amount);
  if (!KINDS[kind]) throw new Error('نوع الحركة مش معروف');
  if (!(amt > 0)) throw new Error('المبلغ لازم يكون أكبر من صفر');
  const date = /^\d{4}-\d{2}-\d{2}$/.test(entry_date || '') ? entry_date : new Date().toISOString().slice(0, 10);

  let cid = customer_id || null;
  if (!cid && customer_name && (kind === 'sale' || kind === 'collection')) {
    cid = await findOrCreateCustomer(customer_name);
  }
  const paidFlag = kind === 'sale' ? !(paid === false || paid === 'false' || paid === '0' || paid === 0) : true;

  const r = await db.query(`
    insert into entries (entry_date, kind, amount, method, customer_id, partner_id, paid, note, category, source, created_by)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`,
    [date, kind, amt, method || 'cash', cid, partner_id || null, paidFlag, note || null, category || null, source || 'app', user ? user.id : null]);
  return r.rows[0].id;
}

async function deleteEntry(id) {
  await db.query('delete from entries where id = $1', [id]);
}

module.exports = { summary, monthSummary, partners, customers, recentEntries, listEntries, byCategory, byMethod, addEntry, deleteEntry, findOrCreateCustomer, CASH_EXPR };
