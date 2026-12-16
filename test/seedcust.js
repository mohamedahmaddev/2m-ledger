process.env.PGLITE_DIR = '/tmp/pgl-picker';
const db = require('../src/db');
(async () => {
  await db.init();
  const names = ['محمد حجاج', 'محمود جازية', 'أحمد صبحي', 'عم محمد', 'عادل رفاعي', 'يوسف المقاول', 'أبو فريدة', 'نبيل صبحي'];
  for (const n of names) {
    const ex = await db.query('select id from customers where name = $1', [n]);
    if (!ex.rows.length) await db.query('insert into customers (name) values ($1)', [n]);
  }
  const c = await db.query('select count(*) n from customers');
  console.log('customers', c.rows[0].n);
  const e = await db.query('select count(*) n from entries');
  console.log('entries', e.rows[0].n);
  process.exit(0);
})();
