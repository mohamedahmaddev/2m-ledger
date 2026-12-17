'use strict';
const db = require('./db');
const { KINDS, isoDate } = require('./format');

// المدفوع فعلاً من الفاتورة: العمود الجديد، ولو مش متسجل بنرجع للقديم (اتدفع/آجل)
const PAID_EXPR = `coalesce(paid_amount, case when paid then amount else 0 end)`;

const CASH_EXPR = `case
    when kind = 'opening' then amount
    when kind in ('deposit','contribution','loan') then amount
    when kind = 'collection' and held_outside then 0
    when kind = 'collection' then amount
    when kind = 'sale' then ${PAID_EXPR}
    when kind = 'goods_taken' then 0
    when kind = 'loan_repay' and from_partner_hand then 0
    when kind in ('withdrawal','loan_repay') then -amount
    when kind in ('purchase','expense') and partner_id is null then -amount
    else 0 end`;

async function summary() {
  const r = await db.query(`
    select
      coalesce(sum(${CASH_EXPR}), 0) as cash,
      coalesce(sum(case when kind = 'sale' then amount else 0 end), 0) as sales_total,
      coalesce(sum(case when kind = 'sale' then 1 else 0 end), 0) as sales_count,
      coalesce(sum(case when kind = 'sale' then amount - ${PAID_EXPR} else 0 end), 0)
        + coalesce(sum(case when kind = 'opening_debt' then amount else 0 end), 0)
        - coalesce(sum(case when kind = 'collection' then amount else 0 end), 0) as receivables,
      coalesce(sum(case when kind in ('purchase','expense') then amount else 0 end), 0) as spend_total,
      coalesce(sum(case when kind = 'sale' then coalesce(qty, 0) * coalesce(unit_cost, 0) else 0 end), 0) as cogs,
      coalesce(sum(case when kind = 'collection' then amount else 0 end), 0) as collections_total,
      (select count(*) from live_entries e where e.kind = 'sale' and (
         (not exists (select 1 from entry_items i where i.entry_id = e.id) and coalesce(e.unit_cost, 0) = 0)
         or exists (select 1 from entry_items i left join products p on p.id = i.product_id
                    where i.entry_id = e.id and (p.id is null or p.cost_unverified or coalesce(p.unit_cost, 0) = 0))
      ))::int as sales_missing_cost,
      coalesce(sum(case when kind = 'sale' then amount else 0 end), 0)
        - coalesce(sum(case when kind in ('purchase','expense') then amount else 0 end), 0) as gross_profit
    from live_entries`);
  const s = r.rows[0] || {};
  for (const k of Object.keys(s)) s[k] = Number(s[k] || 0);
  s.profit = s.sales_total - s.cogs;
  // الفلوس اللي عند الناس = أرصدة العملاء الموجبة بس.
  // رصيد سالب معناه العميل دفع زيادة (دفعة مقدمة) ودي مش فلوس عند حد، دي التزام علينا.
  const bal = await db.query(`
    select coalesce(sum(greatest(b, 0)), 0) as due,
           coalesce(sum(greatest(-b, 0)), 0) as advances
    from (
      select coalesce(sum(case when e.kind = 'sale' then e.amount - coalesce(e.paid_amount, case when e.paid then e.amount else 0 end)
                               when e.kind = 'opening_debt' then e.amount
                               when e.kind = 'collection' then -e.amount else 0 end), 0) as b
      from customers c left join live_entries e on e.customer_id = c.id
      group by c.id
    ) t`);
  const b = bal.rows[0] || {};
  s.receivables = Number(b.due || 0);
  s.advances = Number(b.advances || 0);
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

// ---------- سلف الشركاء: كل سلفة لوحدها، وكل سداد لوحده ----------
// كل فلوس دخلت من جيب الشريك بتبقى سلفة (سلفة مسجلة، أو حاجة دفعها من جيبه)،
// وكل فلوس طلعتله بتبقى سداد (رد سلفة، أو خد فلوس من الصندوق).
// السداد بيتوزّع على الأقدم الأول ويكمّل في اللي بعده، ولو اتحددت له سلفة معيّنة يبدأ بيها.
async function loanStatements() {
  const round2 = (n) => Math.round(n * 100) / 100;
  const users = (await db.query(`
    select id, name, pocket_is_loan from users where role in ('owner','partner') order by role, id`)).rows;
  const rows = (await db.query(`
    select id, kind, amount, entry_date, note, category, partner_id, loan_target_id
    from live_entries
    where partner_id is not null
    order by entry_date, id`)).rows;

  const out = {};
  for (const u of users) {
    const loans = [];
    const repayments = [];
    const contributions = [];
    let owedToProject = 0;

    const label = (r) => String(r.note || r.category || (KINDS[r.kind] || {}).label || '').trim();
    const apply = (loan, amount, rec) => {
      const take = round2(Math.min(amount, loan.remaining));
      if (!(take > 0)) return 0;
      loan.repaid = round2(loan.repaid + take);
      loan.remaining = round2(loan.remaining - take);
      loan.repayments.push({ id: rec.id, date: rec.date, amount: take });
      rec.allocations.push({ loanId: loan.id, date: loan.date, amount: take });
      return take;
    };

    for (const r of rows) {
      if (Number(r.partner_id) !== Number(u.id)) continue;
      const amt = round2(Number(r.amount) || 0);
      if (!(amt > 0)) continue;
      const pocket = (r.kind === 'purchase' || r.kind === 'expense') && u.pocket_is_loan;
      if (r.kind === 'loan' || pocket) {
        loans.push({ id: r.id, date: r.entry_date, label: label(r) || 'سلفة', amount: amt, repaid: 0, remaining: amt, repayments: [] });
      } else if (r.kind === 'loan_repay' || r.kind === 'withdrawal' || r.kind === 'goods_taken') {
        const rec = { id: r.id, date: r.entry_date, label: label(r) || (KINDS[r.kind] || {}).label || 'سداد', amount: amt, allocations: [], unallocated: 0 };
        let pool = amt;
        const target = r.loan_target_id ? loans.find((l) => l.id === Number(r.loan_target_id) && l.remaining > 0) : null;
        if (target) pool = round2(pool - apply(target, pool, rec));
        for (const l of loans) {
          if (!(pool > 0)) break;
          if (!(l.remaining > 0)) continue;
          pool = round2(pool - apply(l, pool, rec));
        }
        if (pool > 0) { rec.unallocated = pool; owedToProject = round2(owedToProject + pool); }
        repayments.push(rec);
      } else if (r.kind === 'deposit' || r.kind === 'contribution') {
        // فلوس حطها الشريك: بتسدّ اللي عليه للمشروع الأول، والباقي مساهمة مش سلفة
        const used = round2(Math.min(amt, owedToProject));
        owedToProject = round2(owedToProject - used);
        contributions.push({ id: r.id, date: r.entry_date, label: label(r), amount: amt, settled: used });
      }
    }

    const loanTotal = round2(loans.reduce((a, l) => a + l.amount, 0));
    const repaidTotal = round2(loans.reduce((a, l) => a + l.repaid, 0));
    const remaining = round2(loans.reduce((a, l) => a + l.remaining, 0));
    out[u.id] = {
      partner: u.name,
      loans, repayments, contributions,
      loanTotal, repaidTotal, remaining, owedToProject,
      net: round2(remaining - owedToProject),
    };
  }
  return out;
}

async function partners() {
  const r = await db.query(`
    select u.id, u.name, u.role, u.username, u.active, u.pocket_is_loan,
      coalesce(sum(case when e.kind in ('deposit','contribution') then e.amount else 0 end), 0) as deposited,
      coalesce(sum(case when e.kind in ('purchase','expense') and e.partner_id = u.id then e.amount else 0 end), 0) as paid_out_of_pocket,
      coalesce(sum(case when e.kind = 'withdrawal' then e.amount else 0 end), 0) as withdrawn,
      coalesce(sum(case when e.kind = 'loan' then e.amount when e.kind in ('loan_repay','goods_taken') then -e.amount else 0 end), 0) as loans_cash
    from users u
    left join live_entries e on e.partner_id = u.id
    where u.role in ('owner','partner')
    group by u.id, u.name, u.role, u.username, u.active, u.pocket_is_loan
    order by u.role, u.id`);
  return r.rows.map((p) => {
    const deposited = Number(p.deposited), oop = Number(p.paid_out_of_pocket), withdrawn = Number(p.withdrawn);
    const loansCash = Number(p.loans_cash);
    const pocketLoan = p.pocket_is_loan ? oop : 0;
    const contributed = deposited + (p.pocket_is_loan ? 0 : oop) - withdrawn;
    const loansOwed = pocketLoan + loansCash;
    const round2 = (n) => Math.round(n * 100) / 100;
    return {
      ...p,
      deposited, paid_out_of_pocket: oop, withdrawn,
      contributed: round2(contributed),
      loans_owed: round2(loansOwed),
      // صافي الحساب: اللي المشروع مدين له بيه ناقص اللي خده من الصندوق
      net: round2(contributed + loansOwed),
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
      coalesce(sum(case when e.kind = 'sale' then e.amount - coalesce(e.paid_amount, case when e.paid then e.amount else 0 end)
                        when e.kind = 'opening_debt' then e.amount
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
  const amount = Number(e.amount);
  const paidAmount = e.kind === 'sale'
    ? Number(e.paid_amount != null ? e.paid_amount : (e.paid ? amount : 0))
    : null;
  return {
    ...e, kindLabel: kind.label, tone: kind.tone, amount, entry_date: isoDate(e.entry_date),
    paidAmount,
    due: e.kind === 'sale' ? Math.max(0, Math.round((amount - paidAmount) * 100) / 100) : 0,
  };
}

async function listEntries({ month, kind, customerId, state, limit }) {
  const where = [];
  const params = [];
  if (month) { params.push(month); where.push(`to_char(e.entry_date, 'YYYY-MM') = $${params.length}`); }
  if (kind && KINDS[kind]) { params.push(kind); where.push(`e.kind = $${params.length}`); }
  if (customerId) { params.push(customerId); where.push(`e.customer_id = $${params.length}`); }
  // حالة السداد بتتحسب بره (في الراوت) لأنها محتاجة توزيع التحصيلات على الفواتير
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

// أصناف الحركة: بننضّفها ونحسب إجمالي كل صنف، وإجمالي الحركة = مجموع الأصناف
function cleanItems(items, fallbackName) {
  const list = (Array.isArray(items) ? items : [])
    .map((it, i) => {
      const q = Number(it && it.qty) > 0 ? Number(it.qty) : 1;
      const price = Math.max(0, Math.round((Number(it && it.unit_price) || 0) * 100) / 100);
      return {
        position: i,
        name: String((it && it.name) || '').trim(),
        qty: Math.round(q * 1000) / 1000,
        unit_price: price,
        amount: Math.round(q * price * 100) / 100,
        product_id: it && it.product_id ? Number(it.product_id) : null,
        add_to_stock: Boolean(it && it.add_to_stock),
      };
    })
    .filter((it) => it.name || it.amount > 0);
  return list.map((it) => ({ ...it, name: it.name || fallbackName || 'صنف' }));
}

async function entryItems(entryId) {
  const r = await db.query(`select i.id, i.position, i.name, i.qty, i.unit_price, i.amount, i.product_id,
      p.name as product_name, p.unit_cost as product_cost, p.cost_unverified as product_cost_unverified
    from entry_items i left join products p on p.id = i.product_id
    where i.entry_id = $1 order by i.position, i.id`, [entryId]);
  return r.rows.map((x) => ({
    ...x,
    qty: Number(x.qty), unit_price: Number(x.unit_price), amount: Number(x.amount),
    product_id: x.product_id ? Number(x.product_id) : null,
    // تكلفة غير مؤكدة = مش معروفة: بتتحسب ناقصة عشان مفيش هامش يطلع منها
    product_cost: x.product_cost === null || x.product_cost === undefined || x.product_cost_unverified ? null : Number(x.product_cost),
  }));
}

async function itemsFor(entryIds) {
  const ids = (entryIds || []).map(Number).filter(Boolean);
  const map = new Map();
  if (!ids.length) return map;
  const r = await db.query(`select i.entry_id, i.id, i.position, i.name, i.qty, i.unit_price, i.amount, i.product_id,
      p.unit_cost as product_cost, p.cost_unverified as product_cost_unverified
    from entry_items i left join products p on p.id = i.product_id
    where i.entry_id = any($1::int[]) order by i.entry_id, i.position, i.id`, [ids]);
  for (const x of r.rows) {
    if (!map.has(x.entry_id)) map.set(x.entry_id, []);
    map.get(x.entry_id).push({ ...x, qty: Number(x.qty), unit_price: Number(x.unit_price), amount: Number(x.amount), product_cost: x.product_cost === null || x.product_cost === undefined || x.product_cost_unverified ? null : Number(x.product_cost) });
  }
  return map;
}

// يسحب من دفعات الشراء الأول فالأول ويرجع اللي اتسحب والمتبقي
async function allocateLots(productId, qty) {
  const r = await db.query(
    `select id, qty_left, unit_cost from purchase_lots
      where product_id = $1 and qty_left > 0
      order by received_at, id`, [productId]);
  let need = Number(qty);
  const picked = [];
  for (const lot of r.rows) {
    if (need <= 0) break;
    const take = Math.min(Number(lot.qty_left), need);
    if (take <= 0) continue;
    picked.push({ lot_id: lot.id, qty: Number(take.toFixed(3)), unit_cost: Number(lot.unit_cost) });
    need = Number((need - take).toFixed(3));
  }
  return { picked, remaining: Number(need.toFixed(3)) };
}

// بيسحب كمية صنف من دفعات الشراء ويسجل السحب على الحركة
async function takeFromLots(entryId, productId, qty) {
  const alloc = await allocateLots(productId, qty);
  const allocations = alloc.picked;
  if (alloc.remaining > 0) {
    const pr = await db.query('select unit_cost from products where id = $1', [productId]);
    allocations.push({ lot_id: null, qty: alloc.remaining, unit_cost: Number(((pr.rows[0] || {}).unit_cost) || 0) });
  }
  for (const a of allocations) {
    await db.query('insert into sale_lot_allocations (sale_entry_id, lot_id, qty, unit_cost) values ($1,$2,$3,$4)',
      [entryId, a.lot_id, a.qty, a.unit_cost]);
    if (a.lot_id) await db.query('update purchase_lots set qty_left = greatest(0, qty_left - $2) where id = $1', [a.lot_id, a.qty]);
  }
  return allocations;
}

// بيرجّع اللي الحركة سحبته من الدفعات (من غير ما يمسح السطور، عشان الرجوع من السلة يلاقيها)
async function releaseLots(entryId) {
  const allocs = await db.query('select lot_id, qty from sale_lot_allocations where sale_entry_id = $1 and released_at is null', [entryId]);
  for (const a of allocs.rows) {
    if (a.lot_id) await db.query('update purchase_lots set qty_left = qty_left + $2 where id = $1', [a.lot_id, a.qty]);
  }
  await db.query('update sale_lot_allocations set released_at = now() where sale_entry_id = $1 and released_at is null', [entryId]);
}

// عكس releaseLots: الحركة رجعت من السلة فبتاخد الدفعات تاني
async function reconsumeLots(entryId) {
  const allocs = await db.query('select lot_id, qty from sale_lot_allocations where sale_entry_id = $1 and released_at is not null', [entryId]);
  for (const a of allocs.rows) {
    if (a.lot_id) await db.query('update purchase_lots set qty_left = greatest(0, qty_left - $2) where id = $1', [a.lot_id, a.qty]);
  }
  await db.query('update sale_lot_allocations set released_at = null where sale_entry_id = $1 and released_at is not null', [entryId]);
}

// دفعة شراء لسطر
async function addPurchaseLot(entryId, productId, qty, amount, date) {
  const q = Number(qty) || 0;
  if (!productId || !(q > 0)) return;
  const unit = Number(amount) > 0 ? Math.round((Number(amount) / q) * 100) / 100 : 0;
  await db.query(`insert into purchase_lots (entry_id, product_id, qty_in, qty_left, unit_cost, received_at)
                  values ($1,$2,$3,$3,$4,$5)`, [entryId, productId, q, unit, date]);
}

// دفعات الحركة اللي لسه محدش سحب منها حاجة
async function removePurchaseLots(entryId) {
  await db.query('delete from purchase_lots where entry_id = $1 and qty_left = qty_in', [entryId]);
}

// الأسطر اللي بتتحرك في المخزن للحركة: السطر المفرد + أسطر الأصناف
async function stockLinesOf(entry) {
  const out = [];
  if (entry.product_id && Number(entry.qty) > 0) out.push({ product_id: Number(entry.product_id), qty: Number(entry.qty) });
  const items = (await db.query('select product_id, qty from entry_items where entry_id = $1', [entry.id])).rows;
  for (const it of items) if (it.product_id && Number(it.qty) > 0) out.push({ product_id: Number(it.product_id), qty: Number(it.qty) });
  return out;
}

async function addEntry(input, user) {
  const { entry_date, kind, amount, method, customer_name, customer_id, partner_id, paid, note, category, source, product_id, qty, settles_entry_id, loan_target_id, held_outside, from_partner_hand } = input;
  const items = cleanItems(input.items, String(note || '').trim() || String(category || '').trim());
  const itemsSum = Math.round(items.reduce((a, it) => a + it.amount, 0) * 100) / 100;
  const amt = items.length ? itemsSum : Number(amount);
  if (!KINDS[kind]) throw new Error('نوع الحركة مش معروف');
  if (!(amt > 0)) throw new Error('المبلغ لازم يكون أكبر من صفر');
  const date = /^\d{4}-\d{2}-\d{2}$/.test(entry_date || '') ? entry_date : new Date().toISOString().slice(0, 10);

  let cid = customer_id || null;
  if (!cid && customer_name && (kind === 'sale' || kind === 'collection')) {
    cid = await findOrCreateCustomer(customer_name);
  }
  // المدفوع وقت البيع: لو اتبعت رقم بنستخدمه، وإلا بنرجع للقديم (اتدفع/آجل)
  let paidAmount = null;
  if (kind === 'sale') {
    const rawPaid = input.paid_amount;
    const hasPaid = rawPaid !== undefined && rawPaid !== null && rawPaid !== '';
    const wanted = hasPaid
      ? Number(rawPaid)
      : (!(paid === false || paid === 'false' || paid === '0' || paid === 0) ? amt : 0);
    paidAmount = Math.min(amt, Math.max(0, Math.round((Number.isFinite(wanted) ? wanted : amt) * 100) / 100));
  }
  const paidFlag = kind === 'sale' ? paidAmount >= amt - 0.005 : true;

  const pid = product_id ? Number(product_id) : null;
  const q = Number(qty) || 0;

  // البيع بيتكلف من الدفعات اللي اتشرت فعلاً، والمتبقي اللي مالوش دفعة بيتكلف بمتوسط الصنف
  let saleCost = null;
  let allocations = [];
  if (pid && q > 0 && kind === 'sale') {
    const alloc = await allocateLots(pid, q);
    allocations = alloc.picked;
    if (alloc.remaining > 0) {
      const pr = await db.query('select unit_cost from products where id = $1', [pid]);
      const fallback = Number(((pr.rows[0] || {}).unit_cost) || 0);
      allocations.push({ lot_id: null, qty: alloc.remaining, unit_cost: fallback });
    }
    const total = allocations.reduce((sum, a) => sum + a.qty * a.unit_cost, 0);
    saleCost = Math.round((total / q) * 100) / 100;
  }


  const r = await db.query(`
    insert into entries (entry_date, kind, amount, method, customer_id, partner_id, paid, paid_amount, note, category, source, created_by, product_id, qty, unit_cost, settles_entry_id, loan_target_id, held_outside, from_partner_hand)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,
      case when $2 = 'sale' and $13::int is not null then coalesce($19::numeric, (select unit_cost from products where id = $13::int)) else null end,
      case when $2 = 'collection' then $15::int else null end,
      case when $2 in ('loan_repay','withdrawal') then $16::int else null end,
      $17::boolean,
      $18::boolean)
    returning id`,
    [date, kind, amt, method || 'cash', cid, partner_id || null, paidFlag, paidAmount, note || null, category || null, source || 'app', user ? user.id : null, pid, q > 0 ? q : null, settles_entry_id || null, loan_target_id || null, Boolean(held_outside), Boolean(from_partner_hand), saleCost]);

  const entryId = r.rows[0].id;
  for (const it of items) {
    await db.query('insert into entry_items (entry_id, position, name, qty, unit_price, amount, product_id) values ($1,$2,$3,$4,$5,$6,$7)',
      [entryId, it.position, it.name, it.qty, it.unit_price, it.amount, it.product_id || null]);
  }

  // ربط أصناف الحركة بالمخزن: الشراء بيزود الكمية (وبيحدّث التكلفة)، والبيع واللي بياخده
  // الشريك على حسابه بينقصوها
  if (kind === 'purchase' || kind === 'sale' || kind === 'goods_taken') {
    for (const it of items) {
      let linked = it.product_id || null;
      if (!linked && it.add_to_stock && it.name) {
        const made = await db.query(
          `insert into products (name, category, qty, unit, unit_cost) values ($1,$2,0,'قطعة',0) returning id`,
          [it.name, category || null]);
        linked = made.rows[0].id;
      }
      if (!linked) continue;
      await db.query('update entry_items set product_id = $2 where entry_id = $1 and position = $3',
        [entryId, Number(linked), it.position]);
      if (kind === 'purchase') {
        await db.query(
          `update products set qty = qty + $2,
             unit_cost = case when $2 > 0 then round($3::numeric / $2, 2) else unit_cost end
           where id = $1`, [linked, it.qty, it.amount]);
        await addPurchaseLot(entryId, linked, it.qty, it.amount, date);
      } else {
        await db.query('update products set qty = greatest(0, qty - $2) where id = $1', [linked, it.qty]);
        if (kind === 'sale' || kind === 'goods_taken') await takeFromLots(entryId, linked, it.qty);
      }
    }
  }

  if (pid && q > 0) {
    if (kind === 'sale') {
      for (const a of allocations) {
        await db.query('insert into sale_lot_allocations (sale_entry_id, lot_id, qty, unit_cost) values ($1,$2,$3,$4)',
          [entryId, a.lot_id, a.qty, a.unit_cost]);
        if (a.lot_id) {
          await db.query('update purchase_lots set qty_left = greatest(0, qty_left - $2) where id = $1', [a.lot_id, a.qty]);
        }
      }
      await db.query('update products set qty = greatest(0, qty - $2) where id = $1', [pid, q]);
    } else if (kind === 'purchase') {
      await db.query(`insert into purchase_lots (entry_id, product_id, qty_in, qty_left, unit_cost, received_at)
                      values ($1,$2,$3,$3,$4,$5)`,
        [entryId, pid, q, Math.round((amt / q) * 100) / 100, date]);
      await db.query('update products set qty = qty + $2, unit_cost = case when $2 > 0 then round($3::numeric / $2, 2) else unit_cost end where id = $1', [pid, q, amt]);
    }
  }
  return entryId;
}

// ---------- خلطة الزجاجة: جرامات من كل زيت، بتتخصم من المخزن وبتدخل في التكلفة ----------
async function addMix(entryId, parts) {
  const id = Number(entryId);
  const list = (Array.isArray(parts) ? parts : []).filter((p) => p && Number(p.product_id) && Number(p.grams) > 0);
  if (!list.length) throw new Error('محتاج صنف وكمية بالجرام');
  for (const p of list) {
    const row = await db.query('select id, unit_cost, qty from products where id = $1', [Number(p.product_id)]);
    const prod = row.rows[0];
    if (!prod) throw new Error('الصنف مش موجود');
    const grams = Math.round(Number(p.grams) * 1000) / 1000;
    const cost = Number(prod.unit_cost) || 0;
    await db.query('insert into entry_mixes (entry_id, product_id, grams, unit_cost) values ($1,$2,$3,$4)',
      [id, Number(p.product_id), grams, cost]);
    await db.query('update products set qty = greatest(0, qty - $2) where id = $1', [Number(p.product_id), grams]);
  }
  return id;
}

async function mixesFor(entryId) {
  const r = await db.query(`select m.id, m.product_id, m.grams, m.unit_cost, p.name, p.qty as left_qty, p.cost_unverified
    from entry_mixes m join products p on p.id = m.product_id
    where m.entry_id = $1 order by m.id`, [Number(entryId)]);
  return r.rows.map((x) => {
    const unverified = Boolean(x.cost_unverified);
    const unit = unverified ? 0 : Number(x.unit_cost);
    return {
      id: Number(x.id), product_id: Number(x.product_id), name: x.name,
      grams: Number(x.grams), unit_cost: unit, unverified,
      cost: Math.round(Number(x.grams) * unit * 100) / 100,
      left_qty: Number(x.left_qty),
    };
  });
}

async function deleteMix(id) {
  const r = await db.query('delete from entry_mixes where id = $1 returning entry_id, product_id, grams', [Number(id)]);
  const row = r.rows[0];
  if (!row) return null;
  await db.query('update products set qty = qty + $2 where id = $1', [Number(row.product_id), Number(row.grams)]);
  return Number(row.entry_id);
}

async function deleteEntry(id, user) {
  const r0 = await db.query('select id, kind, product_id, qty, stock_returned from entries where id = $1 and deleted_at is null', [id]);
  const e0 = r0.rows[0];
  if (e0) {
    if (e0.kind === 'sale' || e0.kind === 'goods_taken') {
      // الحركة الملغية بترجّع الكمية للمخزن وبترجّع اللي سحبته من الدفعات
      for (const l of await stockLinesOf(e0)) {
        await db.query('update products set qty = qty + $2 where id = $1', [l.product_id, l.qty]);
      }
      await releaseLots(id);
      await db.query('update entries set stock_returned = true where id = $1', [id]);
    } else if (e0.kind === 'purchase') {
      // دفعة الشراء تتشال بس لو مفيش بيع سحب منها
      await removePurchaseLots(id);
    }
  }
  await db.query('update entries set deleted_at = now(), deleted_by = $2 where id = $1 and deleted_at is null',
    [id, user ? user.id : null]);
}


// دفعات كل الأصناف مع بعض، للعرض في صفحة المخزن
async function allLots() {
  const r = await db.query(`select id, product_id, qty_in, qty_left, unit_cost,
      to_char(received_at, 'YYYY-MM-DD') as received_at_label
    from purchase_lots order by received_at, id`);
  return r.rows.map((l) => ({ ...l, qty_in: Number(l.qty_in), qty_left: Number(l.qty_left), unit_cost: Number(l.unit_cost) }));
}

// من أي شراء اتسحبت الحركة دي
async function entryLots(entryId) {
  const r = await db.query(`select a.qty, a.unit_cost,
      to_char(l.received_at, 'YYYY-MM-DD') as received_at_label
    from sale_lot_allocations a
    left join purchase_lots l on l.id = a.lot_id
    where a.sale_entry_id = $1 order by a.id`, [entryId]);
  return r.rows.map((a) => ({ ...a, qty: Number(a.qty), unit_cost: Number(a.unit_cost) }));
}

async function products() {
  const r = await db.query(`select id, name, category, qty, unit, unit_cost, price, image, code, cost_unverified from products where active order by category nulls last, name`);
  return r.rows.map((p) => ({
    ...p,
    qty: Number(p.qty),
    unit_cost: Number(p.unit_cost),
    price: p.price === null || p.price === undefined ? null : Number(p.price),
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
  const price = input.price === '' || input.price === undefined || input.price === null ? null : Number(input.price) || 0;
  const code = input.code === undefined || input.code === null || String(input.code).trim() === '' ? null : String(input.code).trim();
  const r = await db.query(
    `insert into products (name, category, qty, unit, unit_cost, price, code) values ($1,$2,$3,$4,$5,$6,$7) returning id`,
    [name, input.category || null, qty, input.unit || 'قطعة', unitCost, price, code]);
  return r.rows[0].id;
}

async function adjustProduct(id, delta, fields) {
  const d = Number(delta) || 0;
  const sets = ['qty = greatest(0, qty + $2)'];
  const params = [Number(id), d];
  if (fields && fields.name) { params.push(String(fields.name).trim()); sets.push(`name = $${params.length}`); }
  if (fields && fields.unit_cost !== undefined && fields.unit_cost !== '') { params.push(Number(fields.unit_cost) || 0); sets.push(`unit_cost = $${params.length}`); }
  if (fields && fields.price !== undefined && fields.price !== '') { params.push(Number(fields.price) || 0); sets.push(`price = $${params.length}`); }
  if (fields && fields.code !== undefined) { params.push(fields.code === null || String(fields.code).trim() === '' ? null : String(fields.code).trim()); sets.push(`code = $${params.length}`); }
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
  const { entry_date, amount, method, note, category, paid, paid_amount } = input;
  const a = Number(amount);
  if (!(a >= 0)) throw new Error('المبلغ مش صح');
  // المدفوع: رقم صريح لو اتبعت، وإلا بنترجم (اتدفع/آجل) لرقم كامل أو صفر
  const hasPaidAmount = paid_amount !== undefined && paid_amount !== null && paid_amount !== '';
  const wantedPaid = hasPaidAmount ? Number(paid_amount) : (typeof paid === 'boolean' ? (paid ? a : 0) : null);
  const paidAmount = wantedPaid === null || !Number.isFinite(wantedPaid)
    ? null
    : Math.min(a, Math.max(0, Math.round(wantedPaid * 100) / 100));
  const r = await db.query(
    `update entries set entry_date = coalesce($2, entry_date), amount = $3, method = coalesce($4, method),
       note = $5, category = $6, paid = coalesce($7, paid),
       paid_amount = case when kind = 'sale' and $8::numeric is not null then $8::numeric else paid_amount end
     where id = $1 returning id`,
    [id, entry_date || null, a, method || null, note || null, category || null,
     paidAmount === null ? (typeof paid === 'boolean' ? paid : null) : paidAmount >= a - 0.005,
     paidAmount]);
  if (!r.rows.length) throw new Error('الحركة دي مش موجودة');
  // لو الحركة فيها صنف واحد، بنخلي الصنف يتبع المبلغ الجديد عشان الفاتورة تفضل مظبوطة.
  // لو فيها أصناف كتير، المبلغ بيتقفل في شاشة التعديل ومحدش بيغيّره من هنا.
  const items = await entryItems(id);
  if (items.length === 1) {
    const q = items[0].qty > 0 ? items[0].qty : 1;
    await db.query('update entry_items set amount = $2, unit_price = round($2::numeric / $3, 2) where id = $1',
      [items[0].id, a, q]);
  }
  return r.rows[0].id;
}

// ---------- تعديل أصناف حركة موجودة ----------
// بيشيل أثر المخزن القديم، وبيحط الجديد، وبيظبط مبلغ الحركة والمدفوع.
// المبلغ: اللي اتدفع فعلاً لو اتبعت، وإلا مجموع الأصناف.
async function replaceItems(entryId, rawItems, opts) {
  const e = (await db.query("select id, kind, amount, paid_amount, paid, to_char(entry_date, 'YYYY-MM-DD') as entry_date from live_entries where id = $1", [entryId])).rows[0];
  if (!e) throw new Error('الحركة دي مش موجودة');
  const kind = e.kind;
  if (kind !== 'sale' && kind !== 'purchase' && kind !== 'goods_taken') throw new Error('تعديل الأصناف متاح للبيع والشراء بس');
  const items = cleanItems(rawItems, 'صنف');
  if (!items.length) throw new Error('لازم صنف واحد على الأقل');
  const itemsSum = Math.round(items.reduce((a, it) => a + it.amount, 0) * 100) / 100;

  // ١) نشيل أثر المخزن القديم (وكمان الدفعات)
  const old = (await db.query('select product_id, qty from entry_items where entry_id = $1', [entryId])).rows;
  for (const o of old) {
    const q = Number(o.qty) || 0;
    if (!o.product_id || !q) continue;
    if (kind === 'purchase') await db.query('update products set qty = greatest(0, qty - $2) where id = $1', [o.product_id, q]);
    else await db.query('update products set qty = qty + $2 where id = $1', [o.product_id, q]);
  }
  if (kind === 'purchase') await removePurchaseLots(entryId);
  else await releaseLots(entryId);

  // ٢) الأصناف الجديدة + أثرها على المخزن
  await db.query('delete from entry_items where entry_id = $1', [entryId]);
  for (const it of items) {
    let linked = it.product_id || null;
    if (!linked && it.add_to_stock && it.name) {
      const made = await db.query(`insert into products (name, category, qty, unit) values ($1,$2,0,'قطعة') returning id`, [it.name, null]);
      linked = made.rows[0].id;
    }
    await db.query('insert into entry_items (entry_id, position, name, qty, unit_price, amount, product_id) values ($1,$2,$3,$4,$5,$6,$7)',
      [entryId, it.position, it.name, it.qty, it.unit_price, it.amount, linked]);
    if (!linked) continue;
    if (kind === 'purchase') {
      await db.query(`update products set qty = qty + $2,
          unit_cost = case when $2::numeric > 0 and $3::numeric > 0 then round($3::numeric / $2::numeric, 2) else unit_cost end
        where id = $1`, [linked, it.qty, it.amount]);
      await addPurchaseLot(entryId, linked, it.qty, it.amount, e.entry_date);
    } else {
      await db.query('update products set qty = greatest(0, qty - $2) where id = $1', [linked, it.qty]);
      await takeFromLots(entryId, linked, it.qty);
    }
  }

  // ٣) المبلغ: اللي اتدفع فعلاً لو اتبعت، وإلا مجموع الأصناف
  const wanted = opts && opts.paidTotal !== undefined && opts.paidTotal !== null && String(opts.paidTotal).trim() !== ''
    ? Number(opts.paidTotal) : null;
  const amount = Number.isFinite(wanted) && wanted > 0 ? Math.round(wanted * 100) / 100 : itemsSum;
  if (kind === 'sale') {
    const oldPaid = e.paid_amount === null || e.paid_amount === undefined ? null : Number(e.paid_amount);
    const paid = oldPaid === null ? null : Math.min(oldPaid, amount);
    await db.query('update entries set amount = $2, paid_amount = coalesce($3, paid_amount), paid = case when $3::numeric is not null then $3::numeric >= $2::numeric - 0.005 else paid end where id = $1',
      [entryId, amount, paid]);
  } else {
    await db.query('update entries set amount = $2 where id = $1', [entryId, amount]);
  }
  return { amount, itemsSum };
}

async function restoreEntry(id) {
  const r0 = await db.query('select id, kind, product_id, qty, stock_returned from entries where id = $1 and deleted_at is not null', [id]);
  const e0 = r0.rows[0];
  if (e0 && e0.stock_returned && (e0.kind === 'sale' || e0.kind === 'goods_taken')) {
    // الحركة رجعت من السلة: الكمية تتخصم تاني والدفعات تتاخد تاني — عشان مايتضاعفش
    for (const l of await stockLinesOf(e0)) {
      await db.query('update products set qty = greatest(0, qty - $2) where id = $1', [l.product_id, l.qty]);
    }
    await reconsumeLots(id);
    await db.query('update entries set stock_returned = false where id = $1', [id]);
  }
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

module.exports = { allLots, entryLots, addMix, mixesFor, deleteMix, loanStatements, entryItems, itemsFor, cleanItems, orders, addOrder, deliverOrder, deleteOrder, pendingOrders, updateEntry, replaceItems, restoreEntry, trash, products, stockSummary, addProduct, adjustProduct, summary, monthSummary, partners, funding, addFundingNeed, customers, recentEntries, listEntries, byCategory, byMethod, addEntry, deleteEntry, findOrCreateCustomer, CASH_EXPR, topItems, dailySeries, monthlySeries, stats };
