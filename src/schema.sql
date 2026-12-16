create table if not exists users (
  id serial primary key,
  username text unique not null,
  name text not null,
  role text not null default 'partner',
  password_hash text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists products (
  id serial primary key,
  name text not null,
  category text,
  qty numeric(12,3) not null default 0,
  unit text not null default 'قطعة',
  unit_cost numeric(12,2) not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
-- صور المنتجات (اختياري): اسم الملف في public/img/products
alter table products add column if not exists image text;
-- كود الصنف عند المورد (من الفاتورة)
alter table products add column if not exists code text;

create table if not exists customers (
  id serial primary key,
  name text not null,
  phone text,
  note text,
  created_at timestamptz not null default now()
);

create table if not exists entries (
  id serial primary key,
  entry_date date not null default current_date,
  kind text not null,
  amount numeric(12,2) not null,
  method text not null default 'cash',
  customer_id int references customers(id) on delete set null,
  partner_id int references users(id) on delete set null,
  paid boolean not null default true,
  note text,
  category text,
  source text not null default 'app',
  created_by int references users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint entries_kind_ck check (kind in ('opening','opening_debt','deposit','withdrawal','purchase','expense','sale','collection','contribution','loan','loan_repay','goods_taken')),
  constraint entries_amount_ck check (amount >= 0)
);

create index if not exists entries_date_idx on entries (entry_date desc, id desc);
create index if not exists entries_customer_idx on entries (customer_id);
create index if not exists entries_partner_idx on entries (partner_id);

alter table entries drop constraint if exists entries_kind_ck;
alter table entries add constraint entries_kind_ck check (kind in ('opening','opening_debt','deposit','withdrawal','purchase','expense','sale','collection','contribution','loan','loan_repay','goods_taken'));

create table if not exists funding_needs (
  id serial primary key,
  need_date date not null default current_date,
  amount numeric(12,2) not null check (amount > 0),
  note text,
  created_by int references users(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table entries add column if not exists deleted_at timestamptz;
alter table entries add column if not exists deleted_by int references users(id) on delete set null;

-- what a partner paid from his own pocket is a loan the project repays (owner), or a contribution (partner)
alter table users add column if not exists pocket_is_loan boolean not null default false;
update users set pocket_is_loan = true where role in ('owner','partner');

alter table entries add column if not exists product_id int references products(id) on delete set null;
alter table entries add column if not exists qty numeric(12,3);
alter table entries add column if not exists unit_cost numeric(12,2);

-- المدفوع من الفاتورة: ممكن يدفع جزء وقت البيع، والباقي يبقى على العميل
alter table entries add column if not exists paid_amount numeric(12,2);
-- تحصيل ممكن يتحدد إنه بيسدد فاتورة معيّنة (اختياري)، وإلا بيروح للأقدم
alter table entries add column if not exists settles_entry_id int references entries(id) on delete set null;
update entries set paid_amount = case when paid then amount else 0 end
  where kind = 'sale' and paid_amount is null;

-- everything the app counts reads this view, so a deleted entry stops counting everywhere
create or replace view live_entries as select * from entries where deleted_at is null;

-- طلبات العملاء: طلب بيتجهز، ولسه مش بيع لحد ما يتسلّم
create table if not exists orders (
  id serial primary key,
  customer_id int not null references customers(id) on delete cascade,
  item text not null,
  variant text,
  price numeric(12,2),
  status text not null default 'pending',
  order_date date not null default current_date,
  delivered_at timestamptz,
  note text,
  created_by int references users(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table orders drop constraint if exists orders_status_ck;
alter table orders add constraint orders_status_ck check (status in ('pending','delivered'));
create index if not exists orders_customer_idx on orders (customer_id, status);

-- أصناف الحركة: الحركة الواحدة ممكن يكون فيها أكتر من صنف (فاتورة بعشرة أصناف)
create table if not exists entry_items (
  id serial primary key,
  entry_id int not null references entries(id) on delete cascade,
  position int not null default 0,
  name text not null,
  qty numeric(12,3) not null default 1,
  unit_price numeric(12,2) not null default 0,
  amount numeric(12,2) not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists entry_items_entry_idx on entry_items (entry_id, position);

-- الحركات القديمة (بيع وشراء) بتتحول لصنف واحد من وصفها ومبلغها، عشان فواتيرها
-- تفضل زي ما هي. الشرط بيمنع التكرار في كل تشغيل.
insert into entry_items (entry_id, position, name, qty, unit_price, amount)
select e.id, 0,
       coalesce(nullif(btrim(e.note), ''), nullif(btrim(e.category), ''),
                case when e.kind = 'sale' then 'بيع' else 'شراء' end),
       coalesce(nullif(e.qty, 0), 1),
       round(e.amount / coalesce(nullif(e.qty, 0), 1), 2),
       e.amount
from entries e
where e.kind in ('sale', 'purchase')
  and not exists (select 1 from entry_items i where i.entry_id = e.id);

-- سعر البيع المتوقع للصنف، عشان الهامش يبان قبل البيع
-- (التكلفة في unit_cost، والفرق هو الهامش)
alter table products add column if not exists price numeric(12,2);

-- تكلفة مش مؤكدة: الرقم موجود كتوزيع محاسبي بس مش تكلفة حقيقية اتقالت،
-- فمينفعش يتحسب عليها هامش ولا يدخل في تكلفة خلطة
alter table products add column if not exists cost_unverified boolean not null default false;

-- رد سلفة اتدفع من فلوس كانت في إيد الشريك نفسه (مش من الصندوق)
alter table entries add column if not exists from_partner_hand boolean not null default false;

-- ربط صنف الحركة بصنف المخزن، عشان الهامش يتحسب من التكلفة المسجلة
alter table entry_items add column if not exists product_id int references products(id);
alter table entries add column if not exists loan_target_id int references entries(id);

-- تحصيل استلمه شريك ولسه معاه: بيسدد على العميل، بس مش داخل الصندوق
alter table entries add column if not exists held_outside boolean not null default false;


-- خلطة الزيوت اللي دخلت في زجاجة اتباعت: كل سطر بيخصم جرامات من صنف ويحسب تكلفتها
create table if not exists entry_mixes (
  id serial primary key,
  entry_id int not null references entries(id) on delete cascade,
  product_id int not null references products(id),
  grams numeric(12,3) not null default 0,
  unit_cost numeric(12,2) not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists entry_mixes_entry_idx on entry_mixes (entry_id);

-- دفعات الشراء: كل شراء بكمية بيبقى دفعة بتكلفتها، والبيع بيسحب منها الأول فالأول
create table if not exists purchase_lots (
  id serial primary key,
  entry_id int references entries(id) on delete set null,
  product_id int not null references products(id) on delete cascade,
  qty_in numeric(12,3) not null,
  qty_left numeric(12,3) not null,
  unit_cost numeric(12,2) not null,
  received_at date not null default current_date,
  created_at timestamptz not null default now()
);
create index if not exists purchase_lots_product_idx on purchase_lots (product_id, received_at, id);

create table if not exists sale_lot_allocations (
  id serial primary key,
  sale_entry_id int not null references entries(id) on delete cascade,
  lot_id int references purchase_lots(id) on delete set null,
  qty numeric(12,3) not null,
  unit_cost numeric(12,2) not null,
  created_at timestamptz not null default now()
);
create index if not exists sale_lot_sale_idx on sale_lot_allocations (sale_entry_id);

-- دفعة افتتاحية لكل صنف عنده مخزون، بتكلفته الحالية، عشان أول بيع بعد التغيير يلاقي حاجة يسحب منها
insert into purchase_lots (entry_id, product_id, qty_in, qty_left, unit_cost, received_at)
select null, p.id, p.qty, p.qty, p.unit_cost, current_date
from products p
where p.qty > 0 and p.active
  and not exists (select 1 from purchase_lots l where l.product_id = p.id);

-- تعديلات دفعات الشراء: حركة اتلغت وكمياتها رجعت للمخزن، والدفعات اللي اترجعت
alter table entries add column if not exists stock_returned boolean not null default false;
alter table sale_lot_allocations add column if not exists released_at timestamptz;
