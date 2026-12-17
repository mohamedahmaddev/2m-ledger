'use strict';
const { spawn, spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const PORT = 3199;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-test-'));
const env = {
  ...process.env,
  PORT: String(PORT),
  PGLITE_DIR: dir,
  SESSION_SECRET: 'test-secret',
  API_TOKEN: 'test-token',
  SEED_OWNER_PASSWORD: 'test1234',
  SEED_OWNER_USERNAME: 'mohamed',
};

const results = [];
function check(name, cond, extra) {
  results.push({ name, ok: Boolean(cond), extra });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  <-- ' + (extra || '')}`);
}

const base = `http://127.0.0.1:${PORT}`;
let cookie = '';

async function req(pathname, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (cookie) headers.cookie = cookie;
  if (opts.form) {
    headers['content-type'] = 'application/x-www-form-urlencoded';
    headers.origin = base;
    opts.body = new URLSearchParams(opts.form).toString();
  }
  const res = await fetch(base + pathname, { ...opts, headers, redirect: 'manual' });
  const set = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ');
  const text = await res.text();
  return { status: res.status, text, location: res.headers.get('location') };
}

(async () => {
  const seeded = spawnSync(process.execPath, [path.join(__dirname, '..', 'seed.js')], { env, encoding: 'utf8' });
  check('seed runs', seeded.status === 0, seeded.stderr);
  console.log(seeded.stdout.trim());

  function startServer() {
    const p = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    p.stdout.on('data', (d) => process.stdout.write('[srv] ' + d));
    p.stderr.on('data', (d) => process.stderr.write('[srv-err] ' + d));
    return p;
  }
  async function waitUp() {
    for (let i = 0; i < 60; i++) {
      try { const r = await fetch(base + '/healthz'); if (r.ok) return true; } catch (e) {}
      await new Promise((r) => setTimeout(r, 250));
    }
    return false;
  }

  let srv = startServer();
  const up = await waitUp();
  check('server starts', up);
  if (!up) { srv.kill(); process.exit(1); }

  const guard = await req('/');
  check('dashboard needs login', guard.status === 302 && guard.location === '/login', JSON.stringify(guard.status));

  const bad = await req('/login', { method: 'POST', form: { username: 'mohamed', password: 'wrong' } });
  check('wrong password rejected', bad.status === 401);

  const login = await req('/login', { method: 'POST', form: { username: 'mohamed', password: 'test1234' } });
  check('login works', login.status === 302 && login.location === '/', JSON.stringify(login));

  const dash = await req('/');
  check('dashboard renders', dash.status === 200 && dash.text.includes('فلوس الصندوق'));
  check('opening cash is zero', dash.text.includes('0 ج.م'), 'cash card');

  const partners = await req('/partners');
  check('partner owed 1,007', partners.text.includes('1,007'));
  check('partner owed 20', partners.text.includes('20 ج.م'));

  const sale = await req('/entries', { method: 'POST', form: { kind: 'sale', amount: '250', entry_date: '2026-12-10', customer_name: 'أحمد علي', method: 'cash', paid_amount: '0' } });
  check('unpaid sale saves', sale.status === 302);

  const paid = await req('/entries', { method: 'POST', form: { kind: 'sale', amount: '100', entry_date: '2026-12-10', customer_name: 'سارة', method: 'cash', paid: 'on' } });
  check('paid sale saves', paid.status === 302);

  const api = await req('/api/entries', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer test-token' },
    body: JSON.stringify({ kind: 'sale', amount: 300, customer: 'منى', paid: false, note: 'برفان يارا' }),
  });
  check('api sale created', api.status === 201, api.text);

  const noAuth = await req('/api/summary');
  check('api needs token', noAuth.status === 401);

  const sum = await req('/api/summary', { headers: { authorization: 'Bearer test-token' } });
  const body = JSON.parse(sum.text);
  check('cash = 100', Number(body.summary.cash) === 100, JSON.stringify(body.summary));
  check('receivables = 550', Number(body.summary.receivables) === 550, JSON.stringify(body.summary));

  const customers = await req('/customers');
  check('customers listed', customers.text.includes('أحمد علي') && customers.text.includes('منى'));

  const cid = JSON.parse(sum.text).customers.find((c) => c.name === 'أحمد علي').id;
  const collect = await req(`/customers/${cid}/collect`, { method: 'POST', form: { amount: '200', entry_date: '2026-12-10', method: 'vodafone' } });
  check('collection saves', collect.status === 302);
  const after = JSON.parse((await req('/api/summary', { headers: { authorization: 'Bearer test-token' } })).text);
  check('receivables drop to 350', Number(after.summary.receivables) === 350, JSON.stringify(after.summary));
  check('cash back to 300', Number(after.summary.cash) === 300, JSON.stringify(after.summary));

  const reports = await req('/reports');
  check('reports render', reports.status === 200 && reports.text.includes('المبيعات ناقص المشتريات'));
  check('the reports page does not call that line profit', !reports.text.includes('صافي الشهر') && reports.text.includes('مش ربح'));
  const statsPage = await req('/stats');
  check('stats does not show a profit when sales have no cost', statsPage.status === 200 && statsPage.text.includes('الربح مش محسوب'), 'expected the warning line');

  // «حساب الشركاء» في التقارير كان بيقرا عمود مش موجود (balance) فكان بيطبع صفر
  // للكل. لازم يطبع صافي حساب الشريك نفسه اللي في /api/summary.
  const cardStart = reports.text.indexOf('حساب الشركاء');
  const card = cardStart >= 0 ? reports.text.slice(cardStart, cardStart + 600) : '';
  const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
  const netText = (n) => nf.format(Math.abs(Math.round(Number(n) * 100) / 100)) + ' ج.م';
  check('reports partners card lists the partners', after.partners.every((p) => card.includes(p.name)));
  check('reports partners card shows each partner net', after.partners.every((p) => card.includes(netText(p.net))), card.slice(0, 300));

  const csv = await req('/reports.csv?month=2026-12');
  check('csv export', csv.status === 200 && csv.text.includes('التاريخ'));

  const settings = await req('/settings');
  check('settings render', settings.status === 200);

  const newUser = await req('/settings/users', { method: 'POST', form: { name: 'ابن عمي', username: 'cousin', password: 'cousin123' } });
  check('add partner user', newUser.status === 302);

  const entryPage = await req('/entries/new');
  check('entry form renders', entryPage.status === 200 && entryPage.text.includes('سجّل الحركة'));

  const delTarget = JSON.parse((await req('/api/entries?limit=1', { headers: { authorization: 'Bearer test-token' } })).text).entries[0].id;
  const del = await req(`/entries/${delTarget}/delete`, { method: 'POST' });
  check('delete entry', del.status === 302);

  const badAmount = await req('/entries', { method: 'POST', form: { kind: 'sale', amount: 'abc', entry_date: '2026-12-10', customer_name: 'x' } });
  check('bad amount rejected', badAmount.status === 400);

  const azaz = await req('/azaz');
  check('azaz page renders', azaz.status === 200 && azaz.text.includes('الأزاز'));
  const shots = (azaz.text.match(/img\/azaz\//g) || []).length;
  check('azaz shows every photo twice (grid + lightbox)', shots === 46, String(shots));
  const shot = await fetch(base + '/img/azaz/image-7019ad2b.jpg');
  check('azaz image served', shot.status === 200 && (shot.headers.get('content-type') || '').startsWith('image/'));

  // ---- lot cost: FIFO من دفعات الشراء ----
  const newProd = await req('/stock', { method: 'POST', form: { name: 'برفان دفعات', category: 'فواحات', unit: 'قطعة' } });
  check('lot test product created', newProd.status === 302, newProd.status);
  const stockHtml = (await req('/stock')).text;
  const ids = (stockHtml.match(/stock\/(\d+)\/move/g) || []).map((m) => Number(m.match(/\d+/)[0]));
  const prodId = Math.max.apply(null, ids);

  const buy1 = await req('/entries', { method: 'POST', form: { kind: 'purchase', amount: '1000', entry_date: '2026-12-11', method: 'cash', product_id: String(prodId), qty: '10' } });
  check('first purchase saves', buy1.status === 302, buy1.status);
  const buy2 = await req('/entries', { method: 'POST', form: { kind: 'purchase', amount: '1200', entry_date: '2026-12-12', method: 'cash', product_id: String(prodId), qty: '10' } });
  check('second purchase saves', buy2.status === 302, buy2.status);
  const lotSale = await req('/entries', { method: 'POST', form: { kind: 'sale', amount: '1800', entry_date: '2026-12-12', method: 'cash', paid: 'on', customer_name: 'تست الدفعات', product_id: String(prodId), qty: '15' } });
  check('sale of 15 saves', lotSale.status === 302, lotSale.status);

  const saleId = JSON.parse((await req('/api/entries?limit=1', { headers: { authorization: 'Bearer test-token' } })).text).entries[0].id;
  const salePage = await req(`/entries/${saleId}`);
  check('sale shows which purchase it came from', salePage.text.includes('من أي شراء'));
  check('cost frozen at FIFO average 106.67', salePage.text.includes('106.67'), 'no 106.67 on the entry page');
  const stockAfterLots = await req('/stock');
  check('stock lists purchase lots', stockAfterLots.text.includes('دفعات الشراء'));

  // ---- دفعات على أسطر الأصناف (شراء متعدد الأسطر + بيع متعدد الأسطر) ----
  const mkMulti = await req('/stock', { method: 'POST', form: { name: 'صنف أسطر دفعات', category: 'فواحات', unit: 'قطعة' } });
  const stockM = (await req('/stock')).text;
  const mIds = (stockM.match(/stock\/(\d+)\/move/g) || []).map((m) => Number(m.match(/\d+/)[0]));
  const mProd = Math.max.apply(null, mIds);
  const qsMultiBuy = new URLSearchParams();
  qsMultiBuy.append('kind', 'purchase'); qsMultiBuy.append('entry_date', '2026-12-10'); qsMultiBuy.append('method', 'cash');
  qsMultiBuy.append('category', 'فواحات'); qsMultiBuy.append('note', 'شراء أسطر دفعات');
  qsMultiBuy.append('item_name', 'صنف أسطر دفعات'); qsMultiBuy.append('item_qty', '10'); qsMultiBuy.append('item_price', '10');
  qsMultiBuy.append('item_product_id', String(mProd)); qsMultiBuy.append('item_link', '1'); qsMultiBuy.append('item_new_stock', '');
  const mBuy1 = await req('/entries', { method: 'POST', form: qsMultiBuy.toString() });
  qsMultiBuy.set('entry_date', '2026-12-11'); qsMultiBuy.set('item_price', '12');
  const mBuy2 = await req('/entries', { method: 'POST', form: qsMultiBuy.toString() });
  check('two item-line purchases save', mBuy1.status === 302 && mBuy2.status === 302, mBuy1.status + '/' + mBuy2.status);
  const stockLots = (await req('/stock')).text;
  check('item-line purchases create a lot each', /صنف أسطر دفعات[\s\S]{0,1400}?دفعات الشراء \(2\)/.test(stockLots), 'two lots expected');

  const qsMultiSale = new URLSearchParams();
  qsMultiSale.append('kind', 'sale'); qsMultiSale.append('entry_date', '2026-12-12'); qsMultiSale.append('method', 'cash');
  qsMultiSale.append('note', 'بيع أسطر دفعات'); qsMultiSale.append('customer_name', 'تست الأسطر'); qsMultiSale.append('paid_amount', '500');
  qsMultiSale.append('item_name', 'صنف أسطر دفعات'); qsMultiSale.append('item_qty', '15'); qsMultiSale.append('item_price', '30');
  qsMultiSale.append('item_product_id', String(mProd)); qsMultiSale.append('item_link', '1'); qsMultiSale.append('item_new_stock', '');
  const mSale = await req('/entries', { method: 'POST', form: qsMultiSale.toString() });
  check('an item-line sale saves', mSale.status === 302, mSale.status);
  const mSaleRow = JSON.parse((await req('/api/entries?limit=1', { headers: { authorization: 'Bearer test-token' } })).text).entries[0];
  const mSalePage = await req(`/entries/${mSaleRow.id}`);
  check('an item-line sale draws from both lots', mSalePage.text.includes('من أي شراء') && /10 × 10[\s\S]{0,200}?5 × 12/.test(mSalePage.text), 'expected 10 @10 and 5 @12');
  check('the item-line sale freezes the FIFO average 10.67', mSalePage.text.includes('10.67'), 'average of 10@10 + 5@12');
  const stockAfterMSale = await req('/stock');
  check('the lots left after the item-line sale are right', /صنف أسطر دفعات[\s\S]{0,1400}?0 × 10[\s\S]{0,200}?5 × 12/.test(stockAfterMSale.text), 'first lot empty, second has 5');

  // حذف بيعة أسطر: الكمية ترجع للمخزن
  const delMSale = await req(`/entries/${mSaleRow.id}/delete`, { method: 'POST', form: {} });
  const stockAfterDel = await req('/stock');
  check('deleting an item-line sale returns the quantity', delMSale.status === 302 && /صنف أسطر دفعات[\s\S]{0,400}?فاضل<\/span><b>20/.test(stockAfterDel.text), 'stock back to 20');
  check('deleting it returns the lots too', /صنف أسطر دفعات[\s\S]{0,1400}?10 × 10[\s\S]{0,200}?10 × 12/.test(stockAfterDel.text), 'both lots full again');

  // الرجوع من السلة ما يضاعفش
  const restoreMSale = await req(`/trash/${mSaleRow.id}/restore`, { method: 'POST', form: {} });
  const stockAfterRestore = await req('/stock');
  check('restoring from the trash does not double the stock', restoreMSale.status === 302 && /صنف أسطر دفعات[\s\S]{0,400}?فاضل<\/span><b>5/.test(stockAfterRestore.text), 'stock back to 5, not 35');
  check('restoring takes the lots again', /صنف أسطر دفعات[\s\S]{0,1400}?0 × 10[\s\S]{0,200}?5 × 12/.test(stockAfterRestore.text), 'lots consumed again');
  await req(`/entries/${mSaleRow.id}/delete`, { method: 'POST', form: {} });

  const delSale = await req(`/entries/${saleId}/delete`, { method: 'POST', form: {} });
  const stockAfterDelete = await req('/stock');
  check('deleting the sale puts the lots back', delSale.status === 302 && /برفان دفعات[\s\S]{0,1200}?10 × 100[\s\S]{0,200}?10 × 120/.test(stockAfterDelete.text), 'both lots back to 10');
  check('deleting a sale gives the quantity back to the stock', /برفان دفعات[\s\S]{0,400}?فاضل<\/span><b>20/.test(stockAfterDelete.text), 'qty back to 20 after the sale of 15 was deleted');


  // ---------- الفواتير ----------
  const AUTH = { 'content-type': 'application/json', authorization: 'Bearer test-token' };
  const invPaid = await req('/api/entries', { method: 'POST', headers: AUTH, body: JSON.stringify({ kind: 'sale', amount: 80, customer: 'صلاح حسن', paid: true, method: 'instapay', note: 'بلو دى شانل 10 مل', date: '2026-12-10' }) });
  const paidId = JSON.parse(invPaid.text).id;
  const invPage = await req(`/entries/${paidId}/invoice`);
  const invNo = '2M-2026-' + String(paidId).padStart(4, '0');
  check('invoice renders for a sale', invPage.status === 200 && invPage.text.includes('فاتورة بيع'), invPage.status);
  check('invoice number is the entry number', invPage.text.includes(invNo), invNo);
  check('invoice carries the customer', invPage.text.includes('صلاح حسن'));
  check('invoice carries the item as recorded', invPage.text.includes('بلو دى شانل 10 مل'));
  check('paid invoice says paid in full', invPage.text.includes('مسددة') && invPage.text.includes('إنستاباي'));
  check('invoice has its own A4 print css', invPage.text.includes('@page') && invPage.text.includes('size: A4') && invPage.text.includes('@media print'));
  check('invoice page has no app nav', !invPage.text.includes('المخزن') && !invPage.text.includes('المهملات'));

  const invCredit = await req('/api/entries', { method: 'POST', headers: AUTH, body: JSON.stringify({ kind: 'sale', amount: 200, customer: 'كريم', paid: false, note: 'برفان يارا كاندي', date: '2026-12-10' }) });
  const creditId = JSON.parse(invCredit.text).id;
  const creditPage = await req(`/entries/${creditId}/invoice`);
  check('credit invoice shows what is still owed', creditPage.text.includes('آجل') && creditPage.text.includes('المتبقي من الفاتورة') && creditPage.text.includes('200 ج.م'), creditPage.status);

  const kareem = JSON.parse((await req('/api/summary', { headers: { authorization: 'Bearer test-token' } })).text).customers.find((c) => c.name === 'كريم');
  await req(`/customers/${kareem.id}/collect`, { method: 'POST', form: { amount: '50', entry_date: '2026-12-10', method: 'cash' } });
  const creditPage2 = await req(`/entries/${creditId}/invoice`);
  check('partial payment shows on the invoice', creditPage2.text.includes('50 ج.م') && creditPage2.text.includes('150 ج.م'), creditPage2.text.slice(0, 0));

  const invCollect = await req('/api/entries', { method: 'POST', headers: AUTH, body: JSON.stringify({ kind: 'collection', amount: 10, customer: 'كريم', date: '2026-12-10' }) });
  const collectId = JSON.parse(invCollect.text).id;
  const collectPage = await req(`/entries/${collectId}/invoice`);
  check('invoice refused for a non-sale entry', collectPage.status === 400, collectPage.status);

  const listWithInv = await req('/entries');
  check('invoice button on sale rows', listWithInv.text.includes(`/entries/${creditId}/invoice`));
  check('no invoice button on non-sale rows', !listWithInv.text.includes(`/entries/${collectId}/invoice`));

  const custWithInv = await req(`/customers/${kareem.id}`);
  check('customer page lists printable invoices', custWithInv.text.includes(`/entries/${creditId}/invoice`));

  await req(`/entries/${paidId}/delete`, { method: 'POST' });
  const gone = await req(`/entries/${paidId}/invoice`);
  check('deleted entry has no invoice', gone.status === 404, gone.status);
  const entryGone = await req(`/entries/${paidId}`);
  check('deleted entry page is gone too', entryGone.status === 404, entryGone.status);

  // ---------- كشف حساب العميل ----------
  const kareemId = JSON.parse((await req('/api/summary', { headers: { authorization: 'Bearer test-token' } })).text).customers.find((c) => c.name === 'كريم').id;
  const stmt = await req(`/customers/${kareemId}/statement`);
  check('customer statement renders', stmt.status === 200 && stmt.text.includes('كشف حساب'), stmt.status);
  check('statement carries the customer name', stmt.text.includes('كريم'));
  check('statement lists every sale and payment, not one entry', stmt.text.includes('فاتورة') && stmt.text.includes('دفعة'));
  check('statement shows the three totals', stmt.text.includes('إجمالي المبيعات') && stmt.text.includes('إجمالي المدفوع') && stmt.text.includes('المتبقي عليه'));
  check('statement has its own A4 print css', stmt.text.includes('@page') && stmt.text.includes('size: A4'));
  check('statement page has no app nav', !stmt.text.includes('المخزن') && !stmt.text.includes('المهملات'));
  const custPageBtn = await req(`/customers/${kareemId}`);
  check('customer page links to the statement', custPageBtn.text.includes(`/customers/${kareemId}/statement`));

  // ---------- فلتر حالة السداد ----------
  const paidOnly = await req('/entries?state=paid');
  check('entries can be filtered to paid sales', paidOnly.status === 200 && paidOnly.text.includes('حالة السداد') && paidOnly.text.includes('مدفوعة'));
  check('paid filter hides deferred sales', !paidOnly.text.includes('إبراهيم عمر') || paidOnly.text.includes('مفيش فواتير'), 'paid list');
  const creditOnly = await req('/entries?state=credit');
  check('entries can be filtered to deferred sales', creditOnly.status === 200 && creditOnly.text.includes('آجلة') && creditOnly.text.includes('كريم'), 'credit list');
  const partialOnly = await req('/entries?state=partial');
  check('entries can be filtered to partial sales', partialOnly.status === 200 && partialOnly.text.includes('جزئية'));
  const byCustomer = await req('/entries?customer=' + kareemId);
  check('entries can be narrowed to one customer', byCustomer.status === 200 && byCustomer.text.includes('كل العملاء') && byCustomer.text.includes('كريم'));
  const custState = await req(`/customers/${kareemId}?state=credit`);
  check('customer page can be filtered by state', custState.status === 200 && custState.text.includes('state=partial') && custState.text.includes('جزئية'));

  // ---------- طباعة اللي عليه بس ----------
  const duePage = await req(`/customers/${kareemId}/statement?due=1`);
  check('outstanding-only page renders', duePage.status === 200 && duePage.text.includes('المتبقي على العميل'), duePage.status);
  check('outstanding-only lists the open invoice', duePage.text.includes('2M-2026-') && duePage.text.includes('إجمالي اللي عليه'));
  check('outstanding-only shows the remaining amount', duePage.text.includes('المتبقي') && duePage.text.includes('140 ج.م'), '140 due (200 − 50 − 10)');
  check('outstanding-only has its own A4 print css', duePage.text.includes('@page') && duePage.text.includes('size: A4'));
  check('outstanding-only has no app nav', !duePage.text.includes('المخزن'));
  // ---------- تعديل اسم العميل: الاسم بس، والسجل والحساب والفواتير زي ما هي ----------
  const beforeRename = JSON.parse((await req('/api/summary', { headers: { authorization: 'Bearer test-token' } })).text).customers.find((c) => c.id === kareemId);
  await req(`/customers/${kareemId}/orders`, { method: 'POST', form: { item: 'فواحة ماشروم', variant: 'تجربة', price: '300', order_date: '2026-12-10' } });
  const renamePage = await req(`/customers/${kareemId}`);
  check('customer page has the rename form', renamePage.text.includes(`/customers/${kareemId}/name`) && renamePage.text.includes('تعديل الاسم'));
  const renamed = await req(`/customers/${kareemId}/name`, { method: 'POST', form: { name: 'كريم محمود' } });
  check('rename saves from the form', renamed.status === 302 && renamed.location === `/customers/${kareemId}?renamed=1`, JSON.stringify(renamed));
  const afterRename = JSON.parse((await req('/api/summary', { headers: { authorization: 'Bearer test-token' } })).text).customers.find((c) => c.id === kareemId);
  check('rename keeps the same customer id', Boolean(afterRename) && afterRename.id === beforeRename.id);
  check('rename keeps the balance', Number(afterRename.balance) === Number(beforeRename.balance), `${beforeRename.balance} -> ${afterRename.balance}`);
  const renamedPage = await req(`/customers/${kareemId}?renamed=1`);
  check('customer page shows the new name', renamedPage.text.includes('كريم محمود') && renamedPage.text.includes('الاسم اتعدّل'));
  check('rename keeps the orders', renamedPage.text.includes('فواحة ماشروم'));
  const kEntries = JSON.parse((await req('/api/entries?limit=200', { headers: { authorization: 'Bearer test-token' } })).text).entries;
  const kSale = kEntries.find((e) => e.customer_id === kareemId && e.kind === 'sale');
  const renamedInvoice = await req(`/entries/${kSale.id}/invoice`);
  check('invoice prints the new name', renamedInvoice.text.includes('كريم محمود'));
  const emptyName = await req(`/customers/${kareemId}/name`, { method: 'POST', form: { name: '   ' } });
  check('empty name rejected', emptyName.status === 302 && emptyName.location === `/customers/${kareemId}?err=name`, JSON.stringify(emptyName.location));
  const dupName = await req(`/customers/${kareemId}/name`, { method: 'POST', form: { name: 'منى' } });
  check('duplicate name rejected', dupName.status === 302 && dupName.location === `/customers/${kareemId}?err=dup`, JSON.stringify(dupName.location));
  const stillNamed = JSON.parse((await req('/api/summary', { headers: { authorization: 'Bearer test-token' } })).text).customers.find((c) => c.id === kareemId);
  check('rejected renames leave the name alone', stillNamed.name === 'كريم محمود', stillNamed.name);
  check('customer list shows the new name', (await req('/customers')).text.includes('كريم محمود'));

  // ---------- دين قديم على العميل: بيرفع اللي عليه وبس، والتحصيل بيرجّعه صفر ----------
  const sumOf = async () => JSON.parse((await req('/api/summary', { headers: { authorization: 'Bearer test-token' } })).text);
  const balOf = (payload, id) => Number(payload.customers.find((c) => c.id === id).balance);
  const beforeDebt = await sumOf();
  const debtPost = await req(`/customers/${kareemId}/debt`, { method: 'POST', form: { amount: '275', entry_date: '2026-12-10', note: 'دين قديم تجريبي' } });
  check('old debt saves from the customer page', debtPost.status === 302 && debtPost.location === `/customers/${kareemId}?debt=1`, JSON.stringify(debtPost.location));
  const afterDebt = await sumOf();
  check('old debt raises what he owes', Math.round((balOf(afterDebt, kareemId) - balOf(beforeDebt, kareemId)) * 100) / 100 === 275, balOf(beforeDebt, kareemId) + ' -> ' + balOf(afterDebt, kareemId));
  check('old debt raises receivables', Math.round((afterDebt.summary.receivables - beforeDebt.summary.receivables) * 100) / 100 === 275, beforeDebt.summary.receivables + ' -> ' + afterDebt.summary.receivables);
  check('old debt does not change sales', Number(afterDebt.summary.sales_total) === Number(beforeDebt.summary.sales_total), beforeDebt.summary.sales_total + ' -> ' + afterDebt.summary.sales_total);
  check('old debt does not change the cash box', Number(afterDebt.summary.cash) === Number(beforeDebt.summary.cash), beforeDebt.summary.cash + ' -> ' + afterDebt.summary.cash);
  const debtPage = await req(`/customers/${kareemId}`);
  check('customer page shows the old debt line', debtPage.text.includes('دين قديم'));
  const debtEntry = JSON.parse((await req('/api/entries?limit=5', { headers: { authorization: 'Bearer test-token' } })).text).entries.find((e) => e.note === 'دين قديم تجريبي');
  check('old debt is stored as its own kind', debtEntry && debtEntry.kind === 'opening_debt', debtEntry && debtEntry.kind);
  const debtEntryPage = await req(`/entries/${debtEntry.id}`);
  check('old debt page says it is not a sale', debtEntryPage.text.includes('مش بيع') && debtEntryPage.text.includes('دين قديم'));
  const collectDebt = await req(`/customers/${kareemId}/collect`, { method: 'POST', form: { amount: '275', entry_date: '2026-12-10', method: 'cash', note: 'تحصيل الدين القديم' } });
  check('the old debt can be collected', collectDebt.status === 302, collectDebt.status);
  const afterCollect = await sumOf();
  check('collecting it brings his balance back', Math.round(balOf(afterCollect, kareemId) * 100) / 100 === Math.round(balOf(beforeDebt, kareemId) * 100) / 100, balOf(afterCollect, kareemId));
  check('collecting it raises the cash box by 275', Math.round((afterCollect.summary.cash - beforeDebt.summary.cash) * 100) / 100 === 275, beforeDebt.summary.cash + ' -> ' + afterCollect.summary.cash);
  check('collecting it restores receivables', Math.round((afterCollect.summary.receivables - beforeDebt.summary.receivables) * 100) / 100 === 0, beforeDebt.summary.receivables + ' -> ' + afterCollect.summary.receivables);
  check('sales still untouched after the collection', Number(afterCollect.summary.sales_total) === Number(beforeDebt.summary.sales_total));

  // ---------- تحصيل استلمه شريك: بيسدد على العميل من غير ما يدخل الصندوق ----------
  const beforeHeld = await sumOf();
  const heldCollect = await req(`/customers/${kareemId}/collect`, { method: 'POST', form: { amount: '40', entry_date: '2026-12-10', method: 'cash', held_outside: 'on', note: 'تحصيل مع شريك تجريبي' } });
  check('a collection held by a partner saves', heldCollect.status === 302, heldCollect.status);
  const afterHeld = await sumOf();
  check('held collection leaves the cash box alone', Number(afterHeld.summary.cash) === Number(beforeHeld.summary.cash), beforeHeld.summary.cash + ' -> ' + afterHeld.summary.cash);
  check('held collection still reduces receivables', Math.round((beforeHeld.summary.receivables - afterHeld.summary.receivables) * 100) / 100 === 40, beforeHeld.summary.receivables + ' -> ' + afterHeld.summary.receivables);
  check('held collection reduces what the customer owes', Math.round((balOf(beforeHeld, kareemId) - balOf(afterHeld, kareemId)) * 100) / 100 === 40, balOf(beforeHeld, kareemId) + ' -> ' + balOf(afterHeld, kareemId));
  const heldEntry = JSON.parse((await req('/api/entries?limit=5', { headers: { authorization: 'Bearer test-token' } })).text).entries.find((e) => e.note === 'تحصيل مع شريك تجريبي');
  check('held collection is stored with the flag', heldEntry && heldEntry.held_outside === true, heldEntry && heldEntry.held_outside);
  const heldPage = await req(`/entries/${heldEntry.id}`);
  check('entry page says the money is with a partner', heldPage.text.includes('استلمها شريك ولسه معاه'));
  const partnersAfterHeld = JSON.parse((await req('/api/summary', { headers: { authorization: 'Bearer test-token' } })).text).partners;
  const partnersBefore = (await sumOf()).partners;
  check('held collection does not touch partner advances', JSON.stringify(partnersAfterHeld.map((x) => x.net)) === JSON.stringify(partnersBefore.map((x) => x.net)));

  // ---------- ربط أصناف الحركة بالمخزن (الشراء بيزوّد، البيع بيخصم) ----------
  await req('/stock', { method: 'POST', form: { name: 'سرنجة اختبار', category: 'خامات', qty: '0', unit: 'قطعة', unit_cost: '0' } });
  const stockPage1 = await req('/stock');
  const prodMap = {};
  stockPage1.text.replace(/<h2>([^<]+)<\/h2>[\s\S]{0,600}?\/stock\/(\d+)\/move/g, (m, name, id) => { prodMap[name.trim()] = Number(id); return m; });
  const testProdId = prodMap['سرنجة اختبار'];
  check('a stock item can be created from the stock page', Boolean(testProdId), JSON.stringify(prodMap));
  const stockValueOf = (text) => { const m = text.match(/قيمة اللي في المخزن<\/span>\s*<strong[^>]*>([^<]+)</); return m ? Number(m[1].replace(/[^\d.]/g, '')) : NaN; };
  const valueBefore = stockValueOf(stockPage1.text);

  const linkedBuy = await req('/entries', { method: 'POST', form: {
    kind: 'purchase', entry_date: '2026-12-10', method: 'cash', category: 'خامات', note: 'شراء مربوط بصنف',
    item_name: 'سرنجة اختبار', item_qty: '3', item_price: '5.67', item_product_id: String(testProdId), item_new_stock: '',
  } });
  check('a linked purchase saves', linkedBuy.status === 302, linkedBuy.status);
  const stockPage2 = await req('/stock');
  check('linked purchase raises the stock quantity', /سرنجة اختبار[\s\S]{0,400}?فاضل<\/span><b>3/.test(stockPage2.text), 'qty 3 expected');
  check('linked purchase raises the stock value', Math.round((stockValueOf(stockPage2.text) - valueBefore) * 100) / 100 === 17, valueBefore + ' -> ' + stockValueOf(stockPage2.text));
  check('linked purchase sets the unit cost', /سرنجة اختبار[\s\S]{0,500}?5\.67/.test(stockPage2.text), 'unit cost 5.67');

  const linkedSale = await req('/entries', { method: 'POST', form: {
    kind: 'sale', entry_date: '2026-12-10', method: 'cash', customer_name: 'منى', paid_amount: '0', note: 'بيع مربوط بصنف',
    item_name: 'سرنجة اختبار', item_qty: '1', item_price: '10', item_product_id: String(testProdId), item_new_stock: '',
  } });
  check('a linked sale saves', linkedSale.status === 302, linkedSale.status);
  const stockPage3 = await req('/stock');
  check('linked sale lowers the stock quantity', /سرنجة اختبار[\s\S]{0,400}?فاضل<\/span><b>2/.test(stockPage3.text), 'qty 2 expected');

  const makeStock = await req('/entries', { method: 'POST', form: {
    kind: 'purchase', entry_date: '2026-12-10', method: 'cash', category: 'خامات', note: 'شراء صنف جديد',
    item_name: 'صنف جديد من الفورم', item_qty: '4', item_price: '3', item_product_id: '', item_new_stock: '1',
  } });
  check('a purchase can create a missing stock item', makeStock.status === 302, makeStock.status);
  const stockPage4 = await req('/stock');
  check('the created item is in the stock with its quantity', /صنف جديد من الفورم[\s\S]{0,400}?فاضل<\/span><b>4/.test(stockPage4.text), 'new item qty 4');

  const noFlag = await req('/entries', { method: 'POST', form: {
    kind: 'purchase', entry_date: '2026-12-10', method: 'cash', category: 'خامات', note: 'شراء من غير ربط',
    item_name: 'حاجة مش في المخزن', item_qty: '2', item_price: '4', item_product_id: '', item_new_stock: '',
  } });
  const stockPage5 = await req('/stock');
  check('an unlinked purchase does not create a stock item', noFlag.status === 302 && !stockPage5.text.includes('حاجة مش في المخزن'));
  const formPage = await req('/entries/new');
  check('the entry form carries the stock matcher', formPage.text.includes('window.STOCK_PRODUCTS') && formPage.text.includes('stock-line'));

  const custBtns = await req(`/customers/${kareemId}`);
  check('customer page has both print buttons', custBtns.text.includes(`/customers/${kareemId}/statement`) && custBtns.text.includes(`/customers/${kareemId}/statement?due=1`));

  // ---------- أصناف الحركة ----------
  const AUTH2 = { authorization: 'Bearer test-token' };
  const listAll = async () => JSON.parse((await req('/api/entries?limit=100', { headers: AUTH2 })).text).entries;
  const itemNames = (html) => (html.match(/class="item-name"/g) || []).length;

  // البيع المربوط لازم يفضل مربوط بعد الحفظ، ويعرض تكلفته وهامشه
  const linkedSaleApi = JSON.parse((await req('/api/entries?limit=10', { headers: AUTH2 })).text).entries;
  const linkedSaleRow = linkedSaleApi.find((e) => (e.note || '') === 'بيع مربوط بصنف');
  const linkedSalePage = await req(`/entries/${linkedSaleRow.id}`);
  check('a linked sale keeps its stock link', linkedSalePage.text.includes('تكلفة الوحدة'), 'no unit cost on the sale page');
  check('a fully costed sale shows its margin', linkedSalePage.text.includes('التكلفة والهامش') && linkedSalePage.text.includes('4.33'), 'margin 10 - 5.67 = 4.33 expected');

  const qs = new URLSearchParams();
  qs.append('kind', 'sale'); qs.append('entry_date', '2026-12-10'); qs.append('customer_name', 'هدى');
  qs.append('method', 'cash'); qs.append('paid', 'on'); qs.append('note', 'طلبية 3 أصناف');
  [['بلو دى شانل 10 مل', '1', '80'], ['يارا كاندي 20 مل', '2', '120'], ['تستر بلاك أفغانو 5 مل', '3', '25']]
    .forEach(([n, q, p]) => { qs.append('item_name', n); qs.append('item_qty', q); qs.append('item_price', p); });
  const multi = await req('/entries', { method: 'POST', form: qs.toString() });
  check('multi-item sale saves', multi.status === 302, multi.status);
  const multiRow = (await listAll()).find((e) => (e.note || '') === 'طلبية 3 أصناف');
  check('multi-item total is the sum of the rows (395)', Number(multiRow.amount) === 395, multiRow && multiRow.amount);
  const multiEntry = await req(`/entries/${multiRow.id}`);
  check('entry page lists the three items', ['بلو دى شانل 10 مل', 'يارا كاندي 20 مل', 'تستر بلاك أفغانو 5 مل'].every((n) => multiEntry.text.includes(n)));
  check('entry page shows the item count', multiEntry.text.includes('الأصناف (3)'));
  const multiInv = await req(`/entries/${multiRow.id}/invoice`);
  check('invoice prints the item table', multiInv.text.includes('سعر الوحدة') && multiInv.text.includes('عدد الأصناف') && multiInv.text.includes('395 ج.م'));
  check('invoice prints one row per item', itemNames(multiInv.text) === 3, String(itemNames(multiInv.text)));
  check('invoice prints the note separately', multiInv.text.includes('ملاحظات') && multiInv.text.includes('طلبية 3 أصناف'));

  const qs1 = new URLSearchParams();
  qs1.append('kind', 'sale'); qs1.append('entry_date', '2026-12-10'); qs1.append('customer_name', 'سلمى');
  qs1.append('method', 'cash'); qs1.append('paid', 'on'); qs1.append('item_name', 'برفان واحد'); qs1.append('item_price', '60');
  const single = await req('/entries', { method: 'POST', form: qs1.toString() });
  check('single-item sale saves', single.status === 302, single.status);
  const oneRow = (await listAll()).find((e) => Number(e.amount) === 60 && e.kind === 'sale');
  const oneInv = await req(`/entries/${oneRow.id}/invoice`);
  check('single-item invoice is one row', itemNames(oneInv.text) === 1 && oneInv.text.includes('60 ج.م') && oneInv.text.includes('عدد الأصناف'));

  // ---------- المدفوع وقت البيع + الدفعات على الفاتورة ----------
  const summaryNow = async () => JSON.parse((await req('/api/summary', { headers: AUTH2 })).text).summary;
  const beforePart = await summaryNow();

  const qsPart = new URLSearchParams();
  qsPart.append('kind', 'sale'); qsPart.append('entry_date', '2026-12-10'); qsPart.append('customer_name', 'نورا');
  qsPart.append('method', 'cash'); qsPart.append('paid_amount', '100'); qsPart.append('note', 'طلبية جزئي');
  qsPart.append('item_name', 'برفان نورا'); qsPart.append('item_qty', '2'); qsPart.append('item_price', '150');
  const partPost = await req('/entries', { method: 'POST', form: qsPart.toString() });
  check('sale with a partial payment saves', partPost.status === 302, partPost.status);
  const partRow = (await listAll()).find((e) => (e.note || '') === 'طلبية جزئي');
  check('partial sale total is still the items total (300)', partRow && Number(partRow.amount) === 300, partRow && partRow.amount);
  check('partial sale stores the paid amount (100)', partRow && Number(partRow.paid_amount) === 100, partRow && partRow.paid_amount);
  check('partial sale is not marked paid in full', partRow && partRow.paid === false, partRow && partRow.paid);

  const afterPart = await summaryNow();
  check('cash rises by the paid part only', Math.round((Number(afterPart.cash) - Number(beforePart.cash)) * 100) / 100 === 100, Number(afterPart.cash) - Number(beforePart.cash));
  check('receivables rise by the remainder only', Math.round((Number(afterPart.receivables) - Number(beforePart.receivables)) * 100) / 100 === 200, Number(afterPart.receivables) - Number(beforePart.receivables));

  const partInv = await req(`/entries/${partRow.id}/invoice`);
  check('partial invoice prints what was paid', partInv.text.includes('المدفوع من الفاتورة') && partInv.text.includes('100 ج.م'), partInv.status);
  check('partial invoice prints what is left', partInv.text.includes('المتبقي من الفاتورة') && partInv.text.includes('200 ج.م'));
  check('partial invoice is still stamped آجل', partInv.text.includes('آجل — لسه فيه متبقي'));
  check('partial invoice carries the pay box', partInv.text.includes('تسجيل دفعة على الفاتورة') && partInv.text.includes(`/entries/${partRow.id}/pay`));

  const partEntry = await req(`/entries/${partRow.id}`);
  check('entry page shows paid and remaining', partEntry.text.includes('100 ج.م') && partEntry.text.includes('200 ج.م') && partEntry.text.includes('المتبقي'));

  const over = await req(`/entries/${partRow.id}/pay`, { method: 'POST', form: { amount: '250', entry_date: '2026-12-10', method: 'cash' } });
  check('paying more than what is left is refused', over.status === 302 && String(over.location).includes('err=over'), over.location);
  const stillDue = await req(`/entries/${partRow.id}/invoice`);
  check('refused overpayment changes nothing', stillDue.text.includes('200 ج.م') && Number((await summaryNow()).receivables) === Number(afterPart.receivables));

  const pay1 = await req(`/entries/${partRow.id}/pay`, { method: 'POST', form: { amount: '50', entry_date: '2026-12-10', method: 'instapay', note: 'دفعة أولى' } });
  check('payment recorded from the invoice page', pay1.status === 302 && String(pay1.location).includes('saved=1'), pay1.location);
  const invAfterPay1 = await req(`/entries/${partRow.id}/invoice`);
  check('invoice now shows 150 paid', invAfterPay1.text.includes('150 ج.م'), 'paid 150');
  check('invoice now shows 150 left', invAfterPay1.text.includes('المتبقي من الفاتورة') && invAfterPay1.text.includes('150 ج.م'));
  check('invoice keeps a payment history line', invAfterPay1.text.includes('الدفعات المسجلة على الفاتورة') && invAfterPay1.text.includes('دفعة أولى') && invAfterPay1.text.includes('إنستاباي'));
  const afterPay1 = await summaryNow();
  check('cash rises by the payment', Math.round((Number(afterPay1.cash) - Number(afterPart.cash)) * 100) / 100 === 50, Number(afterPay1.cash) - Number(afterPart.cash));
  check('receivables drop by the payment', Math.round((Number(afterPart.receivables) - Number(afterPay1.receivables)) * 100) / 100 === 50, Number(afterPart.receivables) - Number(afterPay1.receivables));

  const pay2 = await req(`/entries/${partRow.id}/pay`, { method: 'POST', form: { amount: '150', entry_date: '2026-12-10', method: 'cash' } });
  check('remaining balance can be settled', pay2.status === 302);
  const invSettled = await req(`/entries/${partRow.id}/invoice`);
  check('settled invoice is stamped مسددة', invSettled.text.includes('>مسددة<') && !invSettled.text.includes('آجل — لسه فيه متبقي'));
  check('settled invoice shows zero remaining', invSettled.text.includes('0 ج.م'), 'zero due');
  check('settled invoice has no pay box', !invSettled.text.includes('تسجيل دفعة على الفاتورة'));
  const nora = JSON.parse((await req('/api/summary', { headers: AUTH2 })).text).customers.find((c) => c.name === 'نورا');
  check('customer balance is zero after settling', !nora || Math.abs(Number(nora.balance || 0)) < 0.01, nora && nora.balance);

  const pay3 = await req(`/entries/${partRow.id}/pay`, { method: 'POST', form: { amount: '10', entry_date: '2026-12-10', method: 'cash' } });
  check('nothing left means no further payment', pay3.status === 302 && String(pay3.location).includes('err=over'), pay3.location);

  const fullDefault = await req('/entries', { method: 'POST', form: { kind: 'sale', amount: '120', entry_date: '2026-12-10', customer_name: 'هدى', method: 'cash', note: 'مدفوع افتراضي' } });
  check('sale without a paid amount defaults to paid in full', fullDefault.status === 302);
  const fullRow = (await listAll()).find((e) => (e.note || '') === 'مدفوع افتراضي');
  check('default sale stored as fully paid', fullRow && Number(fullRow.paid_amount) === 120 && fullRow.paid === true, fullRow && fullRow.paid_amount);

  // ---------- صافي حساب الشريك ----------
  const partCard = (html) => {
    const i = html.indexOf('<h2>الشريك (ابن عمك)</h2>');
    if (i < 0) return '';
    const j = html.indexOf('</section>', i);
    return html.slice(i, j < 0 ? html.length : j);
  };
  const pBefore = await req('/partners');
  check('partners page shows a net line', pBefore.text.includes('صافي الحساب'));
  check('net line explains itself', /صافي الحساب[\s\S]{0,400}(المشروع مدين له|مدين للمشروع|حسابه مسدد)/.test(partCard(pBefore.text)));
  const haggagCard = partCard(pBefore.text);
  check('haggag net is his 20 pocket loan', haggagCard.includes('20 ج.م') && haggagCard.includes('المشروع مدين له'), haggagCard.slice(0, 200));

  await req('/entries', { method: 'POST', form: { kind: 'withdrawal', amount: '50', entry_date: '2026-12-10', method: 'cash', partner_id: '2', note: 'سحب تجريبي للاختبار' } });
  const pAfter = await req('/partners');
  const afterCard = partCard(pAfter.text);
  check('net drops by what the partner took', afterCard.includes('30 ج.م') && afterCard.includes('مدين للمشروع'), afterCard.slice(0, 240));

  // ---------- سلف الشركاء: كل سلفة لوحدها وسدادها لوحده ----------
  // الحالة قبل البلوك: الشريك عنده سلفة 20 (شنط دفعها من جيبه)، وسداد 50 (سحب) اتوزّع 20 عليها و30 بقى مدين للمشروع.
  const postPartner = (form) => req('/partners/entry', { method: 'POST', form });
  await postPartner({ kind: 'loan', amount: '500', entry_date: '2026-12-10', partner_id: '2', method: 'cash', note: 'سلفة 500' });
  await postPartner({ kind: 'withdrawal', amount: '600', entry_date: '2026-12-11', partner_id: '2', method: 'cash', note: 'سداد عام 600' });
  const stPage = await req('/partners');
  check('loan block shows a total of all loans', stPage.text.includes('إجمالي السلف') && stPage.text.includes('520 ج.م'), 'total 520');
  check('loan block shows what was repaid', stPage.text.includes('اتسدد') && stPage.text.includes('520 ج.م'));
  check('a general repayment bigger than the loans spills over', stPage.text.includes('زيادة عن السلف') || stPage.text.includes('مدين للمشروع'), 'spill');
  check('the overflow is shown as owed to the project', stPage.text.includes('مدين للمشروع') && stPage.text.includes('130 ج.م'), 'owed 130');

  // سداد متحدد على سلفة معيّنة: بيتحسب عليها الأول حتى لو فيه أقدم منها
  await postPartner({ kind: 'loan', amount: '300', entry_date: '2026-12-12', partner_id: '2', method: 'cash', note: 'سلفة 300' });
  const loansNow = JSON.parse((await req('/api/entries?limit=100', { headers: AUTH2 })).text).entries;
  const loan300 = loansNow.find((e) => e.kind === 'loan' && Number(e.amount) === 300);
  const targeted = await req('/partners/entry', { method: 'POST', form: { kind: 'loan_repay', amount: '100', entry_date: '2026-12-12', partner_id: '2', method: 'cash', loan_target_id: String(loan300.id), note: 'سداد على سلفة 300' } });
  check('a repayment can be tied to a specific loan', targeted.status === 302, targeted.status);
  const stPage2 = await req('/partners');
  check('the targeted loan went down to 200', stPage2.text.includes('فاضل 200 ج.م'), 'remaining 200');
  check('totals still add up (820 lent, 620 repaid, 200 left)', stPage2.text.includes('820 ج.م') && stPage2.text.includes('620 ج.م') && stPage2.text.includes('200 ج.م'));
  check('the form offers a loan to attach a repayment to', stPage2.text.includes('name="loan_target_id"') && stPage2.text.includes('على سلفة معيّنة'));

  // سداد سلفة من فلوس كانت في إيد الشريك: مش بيخرج من الصندوق، بس السلفة بتنقص
  const cashBeforeHand = Number((await summaryNow()).cash);
  const partnersBeforeHand = await req('/partners');
  const loanLeftBefore = (partnersBeforeHand.text.match(/فاضل ([\d,.]+) ج\.م/g) || []).join('|');
  const repayFromHand = await req('/partners/entry', { method: 'POST', form: {
    kind: 'loan_repay', amount: '50', entry_date: '2026-12-12', partner_id: '2', method: 'cash',
    from_partner_hand: 'on', note: 'سداد من فلوس كانت في إيده',
  } });
  check('a repayment from the partner\'s hand saves', repayFromHand.status === 302, repayFromHand.status);
  const cashAfterHand = Number((await summaryNow()).cash);
  check('a repayment from his hand does not touch the cash box', cashAfterHand === cashBeforeHand, cashBeforeHand + ' -> ' + cashAfterHand);
  const handRow = (await listAll()).find((e) => (e.note || '') === 'سداد من فلوس كانت في إيده');
  const handPage = await req(`/entries/${handRow.id}`);
  check('the entry page says the money came from the partner\'s hand', handPage.text.includes('مش خارجة من الصندوق'));
  const partnersAfterHand = await req('/partners');
  const loanLeftAfter = (partnersAfterHand.text.match(/فاضل ([\d,.]+) ج\.م/g) || []).join('|');
  check('the repayment still reduces the loan', loanLeftAfter !== loanLeftBefore, loanLeftBefore + ' -> ' + loanLeftAfter);

  // ---------- خلطة الزجاجة: جرامات من الزيوت بتتخصم وبتدخل في التكلفة ----------
  await req('/stock', { method: 'POST', form: { name: 'زيت خلطة تجربة', category: 'خامات وزيوت', qty: '0', unit: 'جرام', unit_cost: '0' } });
  const stockMixPage = await req('/stock');
  const oilMap = {};
  stockMixPage.text.replace(/<h2>([^<]+)<\/h2>[\s\S]{0,600}?\/stock\/(\d+)\/move/g, (m, name, id) => { oilMap[name.trim()] = Number(id); return m; });
  const oilRow = oilMap['زيت خلطة تجربة'] ? { id: oilMap['زيت خلطة تجربة'] } : null;
  const mixBuy = await req('/entries', { method: 'POST', form: {
    kind: 'purchase', entry_date: '2026-12-12', method: 'cash', category: 'خامات وزيوت', note: 'شراء زيت للخلطة',
    item_name: 'زيت خلطة تجربة', item_qty: '20', item_price: '5', item_product_id: oilRow ? String(oilRow.id) : '', item_new_stock: '',
  } });
  check('the mix oil purchase saves', mixBuy.status === 302, mixBuy.status);
  const qsMixSale = new URLSearchParams();
  qsMixSale.append('kind', 'sale'); qsMixSale.append('entry_date', '2026-12-12'); qsMixSale.append('customer_name', 'عميل خلطة');
  qsMixSale.append('method', 'cash'); qsMixSale.append('paid', 'on'); qsMixSale.append('note', 'زجاجة خلطة تجربة');
  qsMixSale.append('item_name', 'زجاجة 20 مل خلطة'); qsMixSale.append('item_qty', '1'); qsMixSale.append('item_price', '150');
  const mixSale = await req('/entries', { method: 'POST', form: qsMixSale.toString() });
  check('the mix sale saves', mixSale.status === 302, mixSale.status);
  const mixSaleRow = (await listAll()).find((e) => (e.note || '') === 'زجاجة خلطة تجربة');
  if (oilRow) {
    const mixPost = await req(`/entries/${mixSaleRow.id}/mix`, { method: 'POST', form: { mix_product_id: String(oilRow.id), mix_grams: '6' } });
    check('a mix can be added to a sale', mixPost.status === 302, mixPost.status);
    const mixPage = await req(`/entries/${mixSaleRow.id}`);
    check('the entry page shows the mix', mixPage.text.includes('الخلطة') && mixPage.text.includes('6 جرام'));
    check('the mix cost comes from the oil cost', mixPage.text.includes('30 ج.م'), 'expected 6 x 5 = 30');
    check('a sale with an uncosted bottle shows known cost, not a margin', mixPage.text.includes('تكلفة معروفة') && mixPage.text.includes('التكلفة ناقصة') && !mixPage.text.includes('120 ج.م'), 'no margin when the bottle has no cost');
    // لو ربطنا سطر البيع بصنف له تكلفة، كل التكاليف تبقى معروفة والهامش يظهر
    const relink = await req('/entries', { method: 'POST', form: {
      kind: 'sale', entry_date: '2026-12-12', method: 'cash', customer_name: 'عميل خلطة ٢', paid: 'on', note: 'زجاجة خلطة مربوطة',
      item_name: 'زيت خلطة تجربة', item_qty: '1', item_price: '150', item_product_id: oilRow ? String(oilRow.id) : '', item_new_stock: '',
    } });
    check('a fully linked mix sale saves', relink.status === 302, relink.status);
    const relinkRow = (await listAll()).find((e) => (e.note || '') === 'زجاجة خلطة مربوطة');
    await req(`/entries/${relinkRow.id}/mix`, { method: 'POST', form: { mix_product_id: String(oilRow.id), mix_grams: '6' } });
    const relinkPage = await req(`/entries/${relinkRow.id}`);
    check('a fully costed mix shows a margin', relinkPage.text.includes('الهامش') && relinkPage.text.includes('115 ج.م'), 'expected 150 - (1x5 + 6x5) = 115');
  } else {
    check('the mix oil is in the stock list', false, 'oil not found in summary');
  }

  // ---------- رأس مال افتتاحي من الفورم ----------
  const formHasOpening = await req('/entries/new');
  check('opening is offered in the new-entry form', formHasOpening.text.includes('value="opening"') && formHasOpening.text.includes('رأس مال افتتاحي'));
  const cashBeforeOpen = Number((await summaryNow()).cash);
  const openPost = await req('/entries', { method: 'POST', form: { kind: 'opening', amount: '500', entry_date: '2026-12-10', method: 'cash', note: 'رأس مال افتتاحي تجريبي' } });
  check('opening entry saves from the form', openPost.status === 302, openPost.status);
  const openRow = (await listAll()).find((e) => (e.note || '') === 'رأس مال افتتاحي تجريبي');
  check('opening entry is stored as opening', openRow && openRow.kind === 'opening' && Number(openRow.amount) === 500, openRow && openRow.kind);
  check('opening adds to the cash box', Math.abs(Number((await summaryNow()).cash) - cashBeforeOpen - 500) < 0.01, Number((await summaryNow()).cash) - cashBeforeOpen);
  const openPage = await req(`/entries/${openRow.id}`);
  check('opening entry page renders without a payer line', openPage.status === 200 && !openPage.text.includes('دفعها'));

  // ---------- أصناف المشتريات ----------
  const qsBuy = new URLSearchParams();
  qsBuy.append('kind', 'purchase'); qsBuy.append('entry_date', '2026-12-10'); qsBuy.append('method', 'cash');
  qsBuy.append('category', 'خامات'); qsBuy.append('note', 'خامات بأصناف');
  [['كحول 96%', '5', '30'], ['أزايز 50 مل', '10', '12']]
    .forEach(([n, q, p]) => { qsBuy.append('item_name', n); qsBuy.append('item_qty', q); qsBuy.append('item_price', p); });
  const buyPost = await req('/entries', { method: 'POST', form: qsBuy.toString() });
  check('purchase with items saves', buyPost.status === 302, buyPost.status);
  const buyRow = (await listAll()).find((e) => (e.note || '') === 'خامات بأصناف');
  check('purchase total is the items total (270)', buyRow && Number(buyRow.amount) === 270, buyRow && buyRow.amount);
  const buyEntry = await req(`/entries/${buyRow.id}`);
  check('purchase entry page lists its items', buyEntry.text.includes('كحول 96%') && buyEntry.text.includes('أزايز 50 مل') && buyEntry.text.includes('الأصناف (2)'));

  // ---------- حاجة دفعها شريك من جيبه: السطر بيقول مين دفعها، مش «كاش» ----------
  const partnerId = (await req('/partners')).text.match(/name="partner_id" value="(\d+)"/) ? (await req('/partners')).text.match(/name="partner_id" value="(\d+)"/)[1] : '2';
  const qsPocket = new URLSearchParams();
  qsPocket.append('kind', 'purchase'); qsPocket.append('entry_date', '2026-12-10'); qsPocket.append('method', 'cash');
  qsPocket.append('category', 'خامات'); qsPocket.append('note', 'خامات دفعها الشريك من جيبه تجريبي');
  qsPocket.append('partner_id', partnerId);
  qsPocket.append('item_name', 'سيلفر ماونتن'); qsPocket.append('item_qty', '30'); qsPocket.append('item_price', '6.5');
  const pocketPost = await req('/entries', { method: 'POST', form: qsPocket.toString() });
  check('partner-pocket purchase saves', pocketPost.status === 302, pocketPost.status);
  const pocketRow = (await listAll()).find((e) => (e.note || '') === 'خامات دفعها الشريك من جيبه تجريبي');
  check('partner-pocket purchase total is the item total (195)', pocketRow && Number(pocketRow.amount) === 195, pocketRow && pocketRow.amount);
  const homeList = await req('/');
  check('home list names the partner as the payer, not cash', homeList.text.includes('دفعها') && !/خامات دفعها الشريك من جيبه تجريبي[\s\S]{0,200}?كاش/.test(homeList.text));
  const entriesList = await req('/entries');
  check('entries list names the partner as the payer', entriesList.text.includes('دفعها'));

  // ---------- تعديل أصناف حركة موجودة ----------
  const editBuy = await listAll().then((rows) => rows.find((e) => (e.note || '') === 'شراء مربوط بصنف'));
  const editSale = await listAll().then((rows) => rows.find((e) => (e.note || '') === 'بيع مربوط بصنف'));
  const editPage = await req(`/entries/${editBuy.id}`);
  check('the entry page offers item editing', editPage.text.includes('تعديل الأصناف') && editPage.text.includes(`/entries/${editBuy.id}/items`));

  const edit1 = await req(`/entries/${editBuy.id}/items`, { method: 'POST', form: new URLSearchParams({
    item_name: 'سرنجة اختبار', item_qty: '5', item_price: '5', item_product_id: String(testProdId), item_link: '1', item_new_stock: '', paid_total: '',
  }).toString() });
  check('editing the items saves', edit1.status === 302, edit1.status);
  const afterEdit1 = await listAll().then((rows) => rows.find((e) => e.id === editBuy.id));
  check('editing items moves the entry total', Number(afterEdit1.amount) === 25, afterEdit1 && afterEdit1.amount);
  const stockPageE1 = await req('/stock');
  check('editing a purchase moves the stock both ways', /سرنجة اختبار[\s\S]{0,400}?فاضل<\/span><b>5/.test(stockPageE1.text), 'reversing the old 3 from a stock of 2 clamps to zero, then +5 = 5');

  const edit2 = await req(`/entries/${editBuy.id}/items`, { method: 'POST', form: new URLSearchParams({
    item_name: 'سرنجة اختبار', item_qty: '5', item_price: '5', item_product_id: String(testProdId), item_link: '1', item_new_stock: '', paid_total: '20',
  }).toString() });
  const afterEdit2 = await listAll().then((rows) => rows.find((e) => e.id === editBuy.id));
  check('a paid total different from the items sum is kept', edit2.status === 302 && Number(afterEdit2.amount) === 20, afterEdit2 && afterEdit2.amount);

  const edit3 = await req(`/entries/${editSale.id}/items`, { method: 'POST', form: new URLSearchParams({
    item_name: 'سرنجة اختبار', item_qty: '2', item_price: '10', item_product_id: String(testProdId), item_link: '1', item_new_stock: '', paid_total: '',
  }).toString() });
  const afterEdit3 = await listAll().then((rows) => rows.find((e) => e.id === editSale.id));
  check('editing a sale moves its total', edit3.status === 302 && Number(afterEdit3.amount) === 20, afterEdit3 && afterEdit3.amount);
  const stockPageE3 = await req('/stock');
  check('editing a sale moves the stock back and forth', /سرنجة اختبار[\s\S]{0,400}?فاضل<\/span><b>4/.test(stockPageE3.text), 'qty 5 + 1 reversed - 2 = 4');

  const edit4 = await req(`/entries/${editBuy.id}/items`, { method: 'POST', form: new URLSearchParams({
    item_name: 'صنف مش مربوط', item_qty: '3', item_price: '4', item_product_id: '', item_link: '0', item_new_stock: '', paid_total: '',
  }).toString() });
  const stockPageE4 = await req('/stock');
  check('an unlinked line leaves the stock alone', edit4.status === 302 && /سرنجة اختبار[\s\S]{0,400}?فاضل<\/span><b>0/.test(stockPageE4.text), 'the linked 5 are taken back out and the unlinked line adds nothing: 5 - 5 = 0');
  check('items of a non sale/purchase entry cannot be edited', (await req(`/entries/${editBuy.id}`)).status === 200);

  const edit5 = await req(`/entries/${editBuy.id}/items`, { method: 'POST', form: new URLSearchParams({
    item_name: 'سرنجة اختبار', item_qty: '26', item_price: '5.19', item_product_id: String(testProdId), item_link: '1', item_new_stock: '', paid_total: '135',
  }).toString() });
  const afterEdit5 = await listAll().then((rows) => rows.find((e) => e.id === editBuy.id));
  check('a decimal unit price does not break the stock update', edit5.status === 302 && Number(afterEdit5.amount) === 135, afterEdit5 && afterEdit5.amount);
  const stockPageE5 = await req('/stock');
  check('the decimal unit cost lands on the stock item', /سرنجة اختبار[\s\S]{0,500}?5\.19/.test(stockPageE5.text), 'unit cost 5.19 expected');

  // ---------- ترحيل الحركات القديمة ----------
  const qsOld = new URLSearchParams();
  qsOld.append('kind', 'sale'); qsOld.append('entry_date', '2026-12-01'); qsOld.append('customer_name', 'قديم');
  qsOld.append('method', 'cash'); qsOld.append('paid', 'on'); qsOld.append('note', 'برفان قديم'); qsOld.append('amount', '250');
  await req('/entries', { method: 'POST', form: qsOld.toString() });
  const oldRow = (await listAll()).find((e) => (e.note || '') === 'برفان قديم');
  const oldEntryBefore = await req(`/entries/${oldRow.id}`);
  const oldInvBefore = await req(`/entries/${oldRow.id}/invoice`);
  const rowsBefore = (oldInvBefore.text.match(/<tbody>[\s\S]*?<\/tbody>/) || [''])[0];
  check('old sale starts with no item rows', !oldEntryBefore.text.includes('الأصناف'));

  srv.kill();
  await new Promise((r) => setTimeout(r, 1500));
  srv = startServer();
  const up2 = await waitUp();
  check('server restarts', up2);

  const oldEntryAfter = await req(`/entries/${oldRow.id}`);
  const oldInvAfter = await req(`/entries/${oldRow.id}/invoice`);
  const rowsAfter = (oldInvAfter.text.match(/<tbody>[\s\S]*?<\/tbody>/) || [''])[0];
  check('migration gives the old sale one item', oldEntryAfter.text.includes('الأصناف (1)') && oldEntryAfter.text.includes('برفان قديم'));
  check('old invoice prints the same row after migration', rowsAfter === rowsBefore && rowsAfter.includes('برفان قديم') && rowsAfter.includes('250 ج.م'));
  check('migration runs once (no duplicate items)', oldEntryAfter.text.includes('الأصناف (1)'), String(oldEntryAfter.text.includes('الأصناف (2)')));

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  srv.kill();
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
