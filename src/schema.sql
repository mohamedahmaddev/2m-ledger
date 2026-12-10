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
  constraint entries_kind_ck check (kind in ('opening','deposit','withdrawal','purchase','expense','sale','collection','contribution','loan','loan_repay')),
  constraint entries_amount_ck check (amount >= 0)
);

create index if not exists entries_date_idx on entries (entry_date desc, id desc);
create index if not exists entries_customer_idx on entries (customer_id);
create index if not exists entries_partner_idx on entries (partner_id);

alter table entries drop constraint if exists entries_kind_ck;
alter table entries add constraint entries_kind_ck check (kind in ('opening','deposit','withdrawal','purchase','expense','sale','collection','contribution','loan','loan_repay'));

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
