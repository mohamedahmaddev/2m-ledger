'use strict';

const AR = 'ar-EG-u-nu-latn';
const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

function money(n) {
  const v = Number(n || 0);
  return nf.format(Math.round(v * 100) / 100);
}

function egp(n) { return money(n) + ' ج.م'; }

function today() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
}

function monthOf(dateStr) { return String(dateStr || '').slice(0, 7); }

function thisMonth() { return today().slice(0, 7); }

function monthBounds(month) {
  const m = /^\d{4}-\d{2}$/.test(month || '') ? month : thisMonth();
  const [y, mm] = m.split('-').map(Number);
  const start = `${m}-01`;
  const end = new Date(Date.UTC(y, mm, 0)).toISOString().slice(0, 10);
  return { month: m, start, end };
}

function toDate(value) {
  if (!value) return null;
  if (value instanceof Date) return isNaN(value) ? null : value;
  const d = new Date(String(value).slice(0, 10) + 'T12:00:00Z');
  return isNaN(d) ? null : d;
}

function isoDate(value) {
  if (!value) return '';
  if (value instanceof Date) {
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, '0');
    const d = String(value.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return String(value).slice(0, 10);
}

function arDate(value) {
  const d = toDate(value);
  if (!d) return '';
  const opts = { day: 'numeric', month: 'short', year: 'numeric' };
  if (!(value instanceof Date)) opts.timeZone = 'UTC';
  return new Intl.DateTimeFormat(AR, opts).format(d);
}

function arMonth(month) {
  const d = new Date(`${month}-01T12:00:00Z`);
  return new Intl.DateTimeFormat(AR, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d);
}

// Arabic-Indic digits -> latin, strips separators
function parseAmount(input) {
  const map = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9', '٫': '.' };
  const s = String(input == null ? '' : input)
    .replace(/[٠-٩٫]/g, (c) => map[c])
    .replace(/[,\s]/g, '')
    .replace(/[^\d.]/g, '');
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
}

const KINDS = {
  sale: { label: 'بيع', sign: 1, tone: 'in' },
  collection: { label: 'تحصيل من عميل', sign: 1, tone: 'in' },
  deposit: { label: 'مساهمة شريك', sign: 1, tone: 'in' },
  contribution: { label: 'تمويل من شريك', sign: 1, tone: 'in' },
  loan: { label: 'سلفة من شريك', sign: 1, tone: 'in' },
  loan_repay: { label: 'رد سلفة لشريك', sign: -1, tone: 'out' },
  purchase: { label: 'شراء', sign: -1, tone: 'out' },
  expense: { label: 'مصروف', sign: -1, tone: 'out' },
  withdrawal: { label: 'فلوس خدها شريك', sign: -1, tone: 'out' },
  // الشريك خد بضاعة من المخزن على حسابه: بتتخصم من اللي ليه، والصندوق ما بيتحركش
  goods_taken: { label: 'خد بضاعة على حسابه', sign: -1, tone: 'out' },
  opening: { label: 'رأس مال افتتاحي', sign: 1, tone: 'in' },
  // دين قديم على عميل: مش بيع ومش كاش — بيرفع اللي عليه لحد ما يتحصّل
  opening_debt: { label: 'دين قديم', sign: 1, tone: 'in' },
};

// رقم الفاتورة مربوط برقم الحركة نفسها، فمستحيل يختلفوا:
// 2M-<سنة الحركة>-<رقم الحركة بأربع خانات>  مثال: 2M-2026-0023
function invoiceNo(entry) {
  const e = entry || {};
  const d = e.entry_date;
  const y = String(d instanceof Date ? isoDate(d) : (d || today())).slice(0, 4);
  const id = Number(e.id) || 0;
  return '2M-' + y + '-' + String(id).padStart(4, '0');
}

const METHODS = { cash: 'كاش', vodafone: 'فودافون كاش', instapay: 'إنستاباي', bank: 'تحويل بنكي', other: 'طريقة تانية' };

// حاجة دفعها شريك من جيبه: مش كاش من الصندوق، فلازم تتكتب باسمه
function isPocketPaid(e) {
  return Boolean(e) && (e.kind === 'purchase' || e.kind === 'expense') && Boolean(e.partner_name);
}

// نص طريقة الدفع في سطور الحركات: «دفعها فلان من جيبه» بدل «كاش» لو دفعها شريك من جيبه،
// ولو دفعها من فلوس المشروع اللي كانت معاه (مش من جيبه) بنقول كده
function payerLabel(e) {
  if (isPocketPaid(e)) return ' · دفعها ' + e.partner_name + (e.from_partner_hand ? ' من الفلوس اللي معاه' : ' من جيبه');
  return METHODS[e.method] ? ' · ' + METHODS[e.method] : '';
}

module.exports = { money, egp, today, isoDate, monthOf, thisMonth, monthBounds, arDate, arMonth, parseAmount, invoiceNo, KINDS, METHODS, isPocketPaid, payerLabel };
