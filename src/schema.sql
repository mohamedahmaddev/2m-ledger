create table if not exists users (
  id serial primary key,
  username text unique not null,
  name text not null,
  role text not null default 'partner',
  password_hash text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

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
  constraint entries_kind_ck check (kind in ('opening','deposit','withdrawal','purchase','expense','sale','collection')),
  constraint entries_amount_ck check (amount >= 0)
);

create index if not exists entries_date_idx on entries (entry_date desc, id desc);
create index if not exists entries_customer_idx on entries (customer_id);
create index if not exists entries_partner_idx on entries (partner_id);
