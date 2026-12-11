-- =====================================================================
-- Irbis Hotel CRM · 001 · основная схема данных
-- =====================================================================

create extension if not exists btree_gist with schema extensions;

create schema if not exists app;
revoke all on schema app from public;
grant usage on schema app to authenticated;

-- по умолчанию ничего не доступно: права выдаются явно
alter default privileges for role postgres revoke execute on functions from public;
alter default privileges for role postgres in schema public revoke execute on functions from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on tables from anon;
alter default privileges for role postgres in schema public revoke all on sequences from anon;

-- служебные секреты (недоступны через API)
create table app.secrets (key text primary key, value text not null);
alter table app.secrets enable row level security;
revoke all on app.secrets from public, anon, authenticated;
insert into app.secrets (key, value) values ('ip_salt', gen_random_uuid()::text);

-- ---------------------------------------------------------------------
-- Сотрудники
-- ---------------------------------------------------------------------
create table public.staff (
  id bigint generated always as identity primary key,
  auth_user_id uuid unique references auth.users (id) on delete set null,
  email text not null,
  full_name text not null check (length(btrim(full_name)) > 0),
  role text not null check (role in ('owner','manager','receptionist','housekeeper','maintenance')),
  phone text not null default '',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint staff_email_format check (email = lower(btrim(email)) and position('@' in email) > 1)
);
create unique index staff_email_key on public.staff (email);

-- ---------------------------------------------------------------------
-- Настройки отеля (одна строка)
-- ---------------------------------------------------------------------
create table public.hotel_settings (
  id smallint primary key default 1 check (id = 1),
  name text not null default 'Irbis',
  tagline_ru text not null default '',
  tagline_en text not null default '',
  about_ru text not null default '',
  about_en text not null default '',
  phone text not null default '',
  whatsapp text not null default '',
  email text not null default '',
  address_ru text not null default '',
  address_en text not null default '',
  map_url text not null default '',
  instagram_url text not null default '',
  check_in_time text not null default '14:00' check (check_in_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  check_out_time text not null default '12:00' check (check_out_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  currency text not null default 'KGS' check (length(currency) between 1 and 8),
  timezone text not null default 'Asia/Bishkek',
  loyalty_enabled boolean not null default true,
  loyalty_percent numeric(5,2) not null default 5 check (loyalty_percent >= 0 and loyalty_percent <= 100),
  updated_at timestamptz not null default now()
);
insert into public.hotel_settings (id) values (1);

-- ---------------------------------------------------------------------
-- Вспомогательные функции доступа (схема app не видна через API)
-- ---------------------------------------------------------------------
create function app.staff_id() returns bigint
language sql stable security definer set search_path = ''
as $$ select s.id from public.staff s where s.auth_user_id = (select auth.uid()) and s.is_active limit 1 $$;

create function app.staff_role() returns text
language sql stable security definer set search_path = ''
as $$ select s.role from public.staff s where s.auth_user_id = (select auth.uid()) and s.is_active limit 1 $$;

create function app.has_role(variadic roles text[]) returns boolean
language sql stable security definer set search_path = ''
as $$ select coalesce((select s.role = any (roles) from public.staff s where s.auth_user_id = (select auth.uid()) and s.is_active limit 1), false) $$;

create function app.is_staff() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.staff s where s.auth_user_id = (select auth.uid()) and s.is_active) $$;

-- «системный» вызов: прямое подключение к базе или service_role (не пользователь и не anon)
create function app.is_system() returns boolean
language sql stable set search_path = ''
as $$ select (select auth.uid()) is null
          and coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', current_user) <> 'anon' $$;

-- «сегодня» по часовому поясу отеля
create function app.hotel_today() returns date
language sql stable security definer set search_path = ''
as $$ select (now() at time zone coalesce((select h.timezone from public.hotel_settings h where h.id = 1), 'Asia/Bishkek'))::date $$;

grant execute on function app.staff_id(), app.staff_role(), app.has_role(variadic text[]),
  app.is_staff(), app.is_system(), app.hotel_today() to authenticated;

-- ---------------------------------------------------------------------
-- Типы номеров и номера
-- ---------------------------------------------------------------------
create table public.room_types (
  id bigint generated always as identity primary key,
  code text not null unique check (code ~ '^[a-z0-9_]+$'),
  name_ru text not null,
  name_en text not null,
  description_ru text not null default '',
  description_en text not null default '',
  amenities_ru text[] not null default '{}',
  amenities_en text[] not null default '{}',
  capacity smallint not null check (capacity between 1 and 12),
  area_m2 numeric(5,1) check (area_m2 is null or area_m2 > 0),
  base_price numeric(12,2) not null check (base_price >= 0),
  photos text[] not null default '{}',
  sort_order integer not null default 0,
  is_public boolean not null default true,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.rooms (
  id bigint generated always as identity primary key,
  number text not null unique check (length(btrim(number)) > 0),
  floor smallint not null,
  type_id bigint not null references public.room_types (id) on delete restrict,
  housekeeping_status text not null default 'clean' check (housekeeping_status in ('clean','dirty','cleaning')),
  is_active boolean not null default true,
  notes text not null default '',
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index rooms_type_idx on public.rooms (type_id);

-- закрытие номера на даты (ремонт, блокировка)
create table public.room_blocks (
  id bigint generated always as identity primary key,
  room_id bigint not null references public.rooms (id) on delete cascade,
  date_from date not null,
  date_to date not null,
  reason text not null default '',
  created_by bigint references public.staff (id) on delete set null default app.staff_id(),
  created_at timestamptz not null default now(),
  constraint room_blocks_dates check (date_to > date_from),
  constraint room_blocks_no_overlap exclude using gist (room_id with =, daterange(date_from, date_to, '[)') with &&)
);

-- ---------------------------------------------------------------------
-- Гости и бонусы
-- ---------------------------------------------------------------------
create table public.guests (
  id bigint generated always as identity primary key,
  full_name text not null check (length(btrim(full_name)) > 0),
  phone text not null default '',
  phone_digits text generated always as (regexp_replace(phone, '\D', '', 'g')) stored,
  email text not null default '',
  citizenship text not null default '',
  doc_number text not null default '',
  birth_date date,
  notes text not null default '',
  is_blacklisted boolean not null default false,
  bonus_balance integer not null default 0 check (bonus_balance >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index guests_phone_idx on public.guests (phone_digits) where phone_digits <> '';
create index guests_name_idx on public.guests (lower(full_name));

-- ---------------------------------------------------------------------
-- Заявки с сайта
-- ---------------------------------------------------------------------
create table public.booking_requests (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  full_name text not null check (length(btrim(full_name)) between 2 and 100),
  phone text not null check (length(btrim(phone)) between 5 and 40),
  email text not null default '' check (length(email) <= 120),
  room_type_id bigint references public.room_types (id) on delete set null,
  check_in date not null,
  check_out date not null,
  adults smallint not null default 2 check (adults between 1 and 20),
  children smallint not null default 0 check (children between 0 and 20),
  comment text not null default '' check (length(comment) <= 1000),
  lang text not null default 'ru' check (lang in ('ru','en')),
  status text not null default 'new' check (status in ('new','confirmed','rejected','spam')),
  handled_by bigint references public.staff (id) on delete set null,
  handled_at timestamptz,
  reject_reason text not null default '',
  booking_id bigint,
  ip_hash text not null default '',
  constraint booking_requests_dates check (check_out > check_in)
);
create index requests_status_idx on public.booking_requests (status, created_at desc);
create index requests_ip_idx on public.booking_requests (ip_hash, created_at desc);
create index requests_phone_idx on public.booking_requests ((regexp_replace(phone, '\D', '', 'g')), created_at desc);

-- ---------------------------------------------------------------------
-- Брони
-- ---------------------------------------------------------------------
create table public.bookings (
  id bigint generated always as identity (start with 1001) primary key,
  guest_id bigint not null references public.guests (id) on delete restrict,
  room_id bigint not null references public.rooms (id) on delete restrict,
  check_in date not null,
  check_out date not null,
  adults smallint not null default 1 check (adults between 1 and 20),
  children smallint not null default 0 check (children between 0 and 20),
  status text not null default 'confirmed' check (status in ('confirmed','checked_in','checked_out','cancelled','no_show')),
  source text not null default 'phone' check (source in ('site','phone','walkin','whatsapp','instagram','booking_com','airbnb','agency','other')),
  price_per_night numeric(12,2) not null check (price_per_night >= 0),
  discount numeric(12,2) not null default 0 check (discount >= 0),
  notes text not null default '',
  request_id bigint references public.booking_requests (id) on delete set null,
  checked_in_at timestamptz,
  checked_out_at timestamptz,
  cancelled_at timestamptz,
  created_by bigint references public.staff (id) on delete set null default app.staff_id(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint bookings_dates check (check_out > check_in),
  -- один номер не может быть занят двумя бронями на одни ночи
  constraint bookings_no_overlap exclude using gist (room_id with =, daterange(check_in, check_out, '[)') with &&)
    where (status in ('confirmed','checked_in','checked_out'))
);
alter table public.booking_requests
  add constraint booking_requests_booking_fk foreign key (booking_id) references public.bookings (id) on delete set null;
create index bookings_room_idx on public.bookings (room_id, check_in);
create index bookings_checkin_idx on public.bookings (check_in);
create index bookings_checkout_idx on public.bookings (check_out);
create index bookings_guest_idx on public.bookings (guest_id);
create index bookings_status_idx on public.bookings (status);

-- дополнительные услуги в счёте брони
create table public.booking_charges (
  id bigint generated always as identity primary key,
  booking_id bigint not null references public.bookings (id) on delete cascade,
  title text not null check (length(btrim(title)) > 0),
  quantity integer not null default 1 check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  amount numeric(12,2) generated always as (quantity * unit_price) stored,
  created_by bigint references public.staff (id) on delete set null default app.staff_id(),
  created_at timestamptz not null default now()
);
create index charges_booking_idx on public.booking_charges (booking_id);

-- ---------------------------------------------------------------------
-- Оплаты (только добавление; ошибки исправляются аннулированием)
-- ---------------------------------------------------------------------
create table public.payments (
  id bigint generated always as identity primary key,
  booking_id bigint not null references public.bookings (id) on delete restrict,
  amount numeric(12,2) not null check (amount <> 0),
  method text not null check (method in ('cash','card','transfer','bonus','other')),
  paid_at timestamptz not null default now(),
  note text not null default '',
  voided_at timestamptz,
  voided_by bigint references public.staff (id) on delete set null,
  void_reason text not null default '',
  created_by bigint references public.staff (id) on delete set null default app.staff_id(),
  created_at timestamptz not null default now(),
  constraint payments_bonus_whole check (method <> 'bonus' or amount = trunc(amount))
);
create index payments_booking_idx on public.payments (booking_id);
create index payments_paid_at_idx on public.payments (paid_at);

-- журнал бонусов (неизменяемый)
create table public.loyalty_transactions (
  id bigint generated always as identity primary key,
  guest_id bigint not null references public.guests (id) on delete restrict,
  booking_id bigint references public.bookings (id) on delete set null,
  payment_id bigint references public.payments (id) on delete set null,
  kind text not null check (kind in ('accrual','accrual_reversal','redeem','redeem_reversal','adjust')),
  points integer not null check (points <> 0),
  note text not null default '',
  created_by bigint references public.staff (id) on delete set null default app.staff_id(),
  created_at timestamptz not null default now()
);
create index loyalty_guest_idx on public.loyalty_transactions (guest_id, created_at desc);
create index loyalty_booking_idx on public.loyalty_transactions (booking_id);

-- ---------------------------------------------------------------------
-- Задания (уборка, ремонт и т.д.)
-- ---------------------------------------------------------------------
create table public.tasks (
  id bigint generated always as identity primary key,
  room_id bigint references public.rooms (id) on delete cascade,
  booking_id bigint references public.bookings (id) on delete set null,
  kind text not null default 'cleaning' check (kind in ('checkout_cleaning','stayover_cleaning','cleaning','repair','laundry','other')),
  title text not null check (length(btrim(title)) > 0),
  description text not null default '',
  priority text not null default 'normal' check (priority in ('normal','high')),
  status text not null default 'open' check (status in ('open','in_progress','done','cancelled')),
  assigned_to bigint references public.staff (id) on delete set null,
  due_date date not null default app.hotel_today(),
  done_at timestamptz,
  done_by bigint references public.staff (id) on delete set null,
  created_by bigint references public.staff (id) on delete set null default app.staff_id(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index tasks_status_due_idx on public.tasks (status, due_date);
create index tasks_room_idx on public.tasks (room_id);
-- у номера не больше одного открытого задания на уборку
create unique index tasks_one_open_cleaning on public.tasks (room_id)
  where room_id is not null and kind in ('checkout_cleaning','stayover_cleaning','cleaning') and status in ('open','in_progress');

-- ---------------------------------------------------------------------
-- Журнал изменений
-- ---------------------------------------------------------------------
create table public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor bigint,
  table_name text not null,
  row_id bigint,
  action text not null check (action in ('insert','update','delete')),
  data jsonb
);
create index audit_row_idx on public.audit_log (table_name, row_id);
create index audit_at_idx on public.audit_log (at desc);

-- защита строк включена сразу для всех таблиц (политики — в следующей миграции)
alter table public.staff enable row level security;
alter table public.hotel_settings enable row level security;
alter table public.room_types enable row level security;
alter table public.rooms enable row level security;
alter table public.room_blocks enable row level security;
alter table public.guests enable row level security;
alter table public.booking_requests enable row level security;
alter table public.bookings enable row level security;
alter table public.booking_charges enable row level security;
alter table public.payments enable row level security;
alter table public.loyalty_transactions enable row level security;
alter table public.tasks enable row level security;
alter table public.audit_log enable row level security;
