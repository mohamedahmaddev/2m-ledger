'use strict';
const db = require('./src/db');
const { hash } = require('./src/auth');

const OWNER_USERNAME = process.env.SEED_OWNER_USERNAME || 'mohamed';
const OWNER_NAME = process.env.SEED_OWNER_NAME || 'محمد';
const OWNER_PASSWORD = process.env.SEED_OWNER_PASSWORD || 'ledger1234';
const PARTNER_NAME = process.env.SEED_PARTNER_NAME || 'الشريك (ابن عمك)';
const OPENING_DATE = process.env.SEED_DATE || '2026-12-09';

async function seed() {
  await db.init();

  const users = await db.query('select count(*)::int as n from users');
  let ownerId;
  let partnerId;
  if (!users.rows[0].n) {
    const o = await db.query(
      'insert into users (username, name, role, password_hash, active) values ($1,$2,$3,$4,true) returning id',
      [OWNER_USERNAME, OWNER_NAME, 'owner', hash(OWNER_PASSWORD)]);
    ownerId = o.rows[0].id;
    const p = await db.query(
      'insert into users (username, name, role, password_hash, active) values ($1,$2,$3,$4,false) returning id',
      ['partner', PARTNER_NAME, 'partner', hash(require('crypto').randomBytes(18).toString('hex'))]);
    partnerId = p.rows[0].id;
    console.log('users created:', OWNER_USERNAME, '/ partner id', partnerId);
  } else {
    const rows = await db.query('select id, username, role from users order by id');
    ownerId = (rows.rows.find((u) => u.role === 'owner') || rows.rows[0]).id;
    partnerId = (rows.rows.find((u) => u.role === 'partner') || {}).id;
  }

  await db.query("update users set pocket_is_loan = true where role in ('owner','partner')");

  const existing = await db.query('select count(*)::int as n from entries');
  if (existing.rows[0].n) {
    console.log('entries already present:', existing.rows[0].n, '- seed skipped');
    return;
  }

  const add = (kind, amount, opts) => db.query(
    `insert into entries (entry_date, kind, amount, method, customer_id, partner_id, paid, note, category, source)
     values ($1,$2,$3,$4,null,$5,$6,$7,$8,'seed')`,
    [OPENING_DATE, kind, amount, opts.method || 'cash', opts.partner || null, opts.paid !== false, opts.note || null, opts.category || null]);

  await add('opening', 1130, { note: 'فلوس المشروع اللي كانت معانا قبل الشراء' });
  await add('purchase', 20, { partner: partnerId, category: 'شنط', note: 'دستة شنط سودا (12 شنطة) - دفعها الشريك من جيبه' });
  await add('purchase', 350, { category: 'أزايز وعبوات', note: 'أزايز وعبوات - من كاش المشروع' });
  await add('purchase', 780, { category: 'فواحات', note: 'فواحات - الجزء اللي اتدفع من كاش المشروع' });
  await add('purchase', 827, { partner: ownerId, category: 'فواحات', note: 'فواحات - الجزء اللي دفعته من جيبي' });
  await add('purchase', 180, { partner: ownerId, category: 'خامات', note: 'خامات - دفعتها من جيبي' });

  const s = await db.query(`select coalesce(sum(case when kind='opening' then amount when kind in ('deposit','contribution','loan') then amount when kind='sale' and paid then amount when kind='collection' then amount when kind='withdrawal' then -amount when kind in ('purchase','expense') and partner_id is null then -amount else 0 end),0) as cash from entries`);
  console.log('seeded. cash =', s.rows[0].cash);
}

seed().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
