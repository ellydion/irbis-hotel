-- =====================================================================
-- Irbis Hotel CRM · 004 · функции API (RPC)
-- anon (сайт): site_data, submit_booking_request.  Остальное — только для входа в CRM.
-- =====================================================================

-- ---------- сайт: публичные данные ----------
create function public.site_data() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'hotel', (select jsonb_build_object(
        'name', h.name, 'tagline_ru', h.tagline_ru, 'tagline_en', h.tagline_en,
        'about_ru', h.about_ru, 'about_en', h.about_en,
        'phone', h.phone, 'whatsapp', h.whatsapp, 'email', h.email,
        'address_ru', h.address_ru, 'address_en', h.address_en,
        'map_url', h.map_url, 'instagram_url', h.instagram_url,
        'check_in_time', h.check_in_time, 'check_out_time', h.check_out_time, 'currency', h.currency)
      from public.hotel_settings h where h.id = 1),
    'room_types', coalesce((select jsonb_agg(jsonb_build_object(
        'code', t.code, 'name_ru', t.name_ru, 'name_en', t.name_en,
        'description_ru', t.description_ru, 'description_en', t.description_en,
        'amenities_ru', t.amenities_ru, 'amenities_en', t.amenities_en,
        'capacity', t.capacity, 'area_m2', t.area_m2, 'base_price', t.base_price, 'photos', t.photos)
        order by t.sort_order, t.id)
      from public.room_types t where t.is_public and t.is_active), '[]'::jsonb)
  )
$$;

-- ---------- сайт: заявка на бронь ----------
create function public.submit_booking_request(
  p_name text, p_phone text, p_email text, p_check_in date, p_check_out date,
  p_adults integer, p_children integer, p_room_type text, p_comment text, p_lang text,
  p_hp text default ''
) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_today date := app.hotel_today();
  v_headers jsonb;
  v_xff text[];
  v_ip text;
  v_hash text;
  v_digits text;
  v_type bigint;
  v_id bigint;
begin
  -- ловушка для ботов: человек это поле не видит и не заполняет
  if btrim(coalesce(p_hp, '')) <> '' then
    return jsonb_build_object('ok', true);
  end if;

  p_name := btrim(coalesce(p_name, ''));
  p_phone := btrim(coalesce(p_phone, ''));
  p_email := lower(btrim(coalesce(p_email, '')));
  p_comment := btrim(coalesce(p_comment, ''));
  v_digits := regexp_replace(p_phone, '\D', '', 'g');

  if length(p_name) < 2 or length(p_name) > 100 then raise exception 'invalid_name'; end if;
  if length(v_digits) < 6 or length(v_digits) > 15 or length(p_phone) > 40 then raise exception 'invalid_phone'; end if;
  if p_email <> '' and (length(p_email) > 120 or p_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then
    raise exception 'invalid_email';
  end if;
  if p_check_in is null or p_check_out is null or p_check_out <= p_check_in
     or p_check_in < v_today - 1 or p_check_in > v_today + 730 or p_check_out - p_check_in > 60 then
    raise exception 'invalid_dates';
  end if;
  if p_adults is null or p_adults < 1 or p_adults > 10 or p_children is null or p_children < 0 or p_children > 10 then
    raise exception 'invalid_guests';
  end if;
  if length(p_comment) > 1000 then raise exception 'invalid_comment'; end if;

  select t.id into v_type from public.room_types t where t.code = p_room_type and t.is_public and t.is_active;

  -- ограничение частоты: по адресу посетителя, по телефону и общее
  v_headers := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
  v_xff := string_to_array(coalesce(v_headers ->> 'x-forwarded-for', ''), ',');
  v_ip := btrim(coalesce(nullif(v_headers ->> 'cf-connecting-ip', ''), v_xff[array_length(v_xff, 1)], ''));
  v_hash := md5((select s.value from app.secrets s where s.key = 'ip_salt') || ':' || v_ip);

  if v_ip <> '' and (select count(*) from public.booking_requests r
                      where r.ip_hash = v_hash and r.created_at > now() - interval '1 hour') >= 5 then
    raise exception 'rate_limited';
  end if;
  if (select count(*) from public.booking_requests r
       where regexp_replace(r.phone, '\D', '', 'g') = v_digits and r.created_at > now() - interval '1 hour') >= 3 then
    raise exception 'rate_limited';
  end if;
  if (select count(*) from public.booking_requests r where r.created_at > now() - interval '10 minutes') >= 60 then
    raise exception 'rate_limited';
  end if;

  insert into public.booking_requests
    (full_name, phone, email, room_type_id, check_in, check_out, adults, children, comment, lang, ip_hash)
  values
    (p_name, p_phone, p_email, v_type, p_check_in, p_check_out, p_adults, p_children, p_comment,
     case when p_lang = 'en' then 'en' else 'ru' end, case when v_ip = '' then '' else v_hash end)
  returning id into v_id;

  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- ---------- CRM: вход и первичная настройка ----------
create function public.crm_bootstrap() returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_staff public.staff;
  v_email text;
  v_confirmed boolean;
  v_any boolean;
begin
  if v_uid is null then
    raise exception 'Требуется вход' using errcode = '28000';
  end if;

  select * into v_staff from public.staff s where s.auth_user_id = v_uid;
  if not found then
    -- приглашённый сотрудник входит впервые: привязываем его учётную запись по подтверждённой почте
    select u.email, (u.email_confirmed_at is not null) into v_email, v_confirmed from auth.users u where u.id = v_uid;
    if coalesce(v_confirmed, false) and v_email is not null then
      update public.staff s set auth_user_id = v_uid
       where s.email = lower(btrim(v_email)) and s.auth_user_id is null and s.is_active
      returning * into v_staff;
    end if;
  end if;
  select exists (select 1 from public.staff) into v_any;

  return jsonb_build_object(
    'staff', case when v_staff.id is null then null else to_jsonb(v_staff) - 'auth_user_id' end,
    'needs_setup', not v_any,
    'today', app.hotel_today(),
    'server_time', now(),
    'settings', case when v_staff.id is not null and v_staff.is_active
                     then (select to_jsonb(h) from public.hotel_settings h where h.id = 1) else null end
  );
end $$;

-- первый вход владельца: работает только пока в системе нет ни одного сотрудника
create function public.claim_owner(p_full_name text default null) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_email text;
  v_confirmed boolean;
begin
  if v_uid is null then
    raise exception 'Требуется вход' using errcode = '28000';
  end if;
  perform pg_advisory_xact_lock(70001);
  if exists (select 1 from public.staff) then
    raise exception 'Система уже настроена' using errcode = '42501';
  end if;
  select u.email, (u.email_confirmed_at is not null) into v_email, v_confirmed from auth.users u where u.id = v_uid;
  if not coalesce(v_confirmed, false) or v_email is null then
    raise exception 'Подтвердите почту и повторите' using errcode = '42501';
  end if;
  insert into public.staff (auth_user_id, email, full_name, role)
  values (v_uid, lower(btrim(v_email)), coalesce(nullif(btrim(p_full_name), ''), 'Владелец'), 'owner');
  return public.crm_bootstrap();
end $$;

-- ---------- CRM: создание брони и подтверждение заявки ----------
create function public.create_booking(
  p_room_id bigint, p_check_in date, p_check_out date,
  p_guest_id bigint default null, p_guest jsonb default null,
  p_adults integer default 1, p_children integer default 0,
  p_source text default 'phone', p_price_per_night numeric default null,
  p_discount numeric default 0, p_notes text default '',
  p_status text default 'confirmed', p_request_id bigint default null
) returns bigint
language plpgsql volatile security invoker set search_path = ''
as $$
declare
  v_guest bigint := p_guest_id;
  v_price numeric := p_price_per_night;
  v_id bigint;
begin
  if v_guest is null then
    if p_guest is null or btrim(coalesce(p_guest ->> 'full_name', '')) = '' then
      raise exception 'Укажите гостя' using errcode = '22023';
    end if;
    insert into public.guests (full_name, phone, email, citizenship, doc_number, notes)
    values (btrim(p_guest ->> 'full_name'), coalesce(p_guest ->> 'phone', ''), coalesce(p_guest ->> 'email', ''),
            coalesce(p_guest ->> 'citizenship', ''), coalesce(p_guest ->> 'doc_number', ''), coalesce(p_guest ->> 'notes', ''))
    returning id into v_guest;
  end if;
  if v_price is null then
    select t.base_price into v_price
      from public.rooms r join public.room_types t on t.id = r.type_id where r.id = p_room_id;
  end if;
  insert into public.bookings
    (guest_id, room_id, check_in, check_out, adults, children, status, source, price_per_night, discount, notes, request_id)
  values
    (v_guest, p_room_id, p_check_in, p_check_out, p_adults, p_children, p_status, p_source,
     coalesce(v_price, 0), coalesce(p_discount, 0), coalesce(p_notes, ''), p_request_id)
  returning id into v_id;
  return v_id;
end $$;

create function public.confirm_request(
  p_request_id bigint, p_room_id bigint, p_price_per_night numeric default null,
  p_guest_id bigint default null, p_notes text default ''
) returns bigint
language plpgsql volatile security invoker set search_path = ''
as $$
declare
  r public.booking_requests;
  v_guest bigint := p_guest_id;
  v_booking bigint;
  v_notes text;
begin
  select * into r from public.booking_requests where id = p_request_id for update;
  if not found then
    raise exception 'Заявка не найдена' using errcode = 'P0002';
  end if;
  if r.status <> 'new' then
    raise exception 'Заявка уже обработана' using errcode = '22023';
  end if;
  if v_guest is null then
    insert into public.guests (full_name, phone, email) values (r.full_name, r.phone, r.email) returning id into v_guest;
  end if;
  v_notes := btrim(concat_ws(E'\n', nullif(r.comment, ''), nullif(btrim(coalesce(p_notes, '')), '')));
  v_booking := public.create_booking(p_room_id, r.check_in, r.check_out, v_guest, null, r.adults, r.children,
                                     'site', p_price_per_night, 0, v_notes, 'confirmed', r.id);
  update public.booking_requests set status = 'confirmed', booking_id = v_booking where id = r.id;
  return v_booking;
end $$;

-- ---------- CRM: отчёт за период ----------
create function public.report_summary(p_from date, p_to date) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_tz text := coalesce((select h.timezone from public.hotel_settings h where h.id = 1), 'Asia/Bishkek');
  v_rooms integer;
  v_result jsonb;
begin
  if not app.has_role('owner','manager') then
    raise exception 'Недостаточно прав для отчётов' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then
    raise exception 'Неверный период отчёта' using errcode = '22023';
  end if;
  select count(*) into v_rooms from public.rooms where is_active;

  with days as (
    select d::date as day from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') d
  ), bk as (
    select b.id, b.room_id, b.source, b.check_in, b.check_out, b.price_per_night, b.discount,
           (b.check_out - b.check_in) as nights
      from public.bookings b
     where b.status in ('confirmed','checked_in','checked_out') and b.check_in <= p_to and b.check_out > p_from
  ), nts as (
    select bk.id, bk.room_id, bk.source, d.day, (bk.price_per_night - bk.discount / bk.nights) as rate
      from bk join days d on d.day >= bk.check_in and d.day < bk.check_out
  ), blocked as (
    select d.day, count(distinct rb.room_id) as n
      from days d
      join public.room_blocks rb on d.day >= rb.date_from and d.day < rb.date_to
      join public.rooms r on r.id = rb.room_id and r.is_active
     group by d.day
  ), daily as (
    select d.day,
           coalesce(o.occupied, 0) as occupied,
           coalesce(o.revenue, 0) as revenue,
           v_rooms - coalesce(bl.n, 0) as available,
           coalesce(c.cash, 0) as cash
      from days d
      left join (select n.day, count(*) as occupied, sum(n.rate) as revenue from nts n group by n.day) o on o.day = d.day
      left join blocked bl on bl.day = d.day
      left join (select (p.paid_at at time zone v_tz)::date as day, sum(p.amount) as cash
                   from public.payments p
                  where p.voided_at is null and p.method <> 'bonus'
                    and (p.paid_at at time zone v_tz)::date between p_from and p_to
                  group by 1) c on c.day = d.day
  ), tot as (
    select coalesce(sum(occupied), 0) as sold, coalesce(sum(available), 0) as avail,
           coalesce(sum(revenue), 0) as revenue, coalesce(sum(cash), 0) as cash
      from daily
  )
  select jsonb_build_object(
    'from', p_from, 'to', p_to, 'days', p_to - p_from + 1, 'rooms', v_rooms,
    'totals', (select jsonb_build_object(
        'sold_nights', t.sold, 'available_nights', t.avail,
        'occupancy', case when t.avail > 0 then round(t.sold::numeric / t.avail * 100, 1) else 0 end,
        'room_revenue', round(t.revenue, 2),
        'adr', case when t.sold > 0 then round(t.revenue / t.sold, 2) else 0 end,
        'revpar', case when t.avail > 0 then round(t.revenue / t.avail, 2) else 0 end,
        'cash', t.cash,
        'extras_revenue', (select coalesce(sum(c.amount), 0) from public.booking_charges c
                            where (c.created_at at time zone v_tz)::date between p_from and p_to),
        'arrivals', (select count(*) from public.bookings b
                      where b.status in ('confirmed','checked_in','checked_out') and b.check_in between p_from and p_to),
        'departures', (select count(*) from public.bookings b
                        where b.status in ('confirmed','checked_in','checked_out') and b.check_out between p_from and p_to),
        'created', (select count(*) from public.bookings b
                     where (b.created_at at time zone v_tz)::date between p_from and p_to),
        'cancelled', (select count(*) from public.bookings b
                       where b.status = 'cancelled' and (b.cancelled_at at time zone v_tz)::date between p_from and p_to),
        'no_show', (select count(*) from public.bookings b
                     where b.status = 'no_show' and b.check_in between p_from and p_to)
      ) from tot t),
    'daily', coalesce((select jsonb_agg(jsonb_build_object(
        'day', x.day, 'occupied', x.occupied, 'available', x.available,
        'revenue', round(x.revenue, 2), 'cash', x.cash) order by x.day) from daily x), '[]'::jsonb),
    'by_source', coalesce((select jsonb_agg(jsonb_build_object(
        'source', s.source, 'bookings', s.bookings, 'nights', s.nights, 'revenue', round(s.revenue, 2))
        order by s.revenue desc)
      from (select n.source, count(distinct n.id) as bookings, count(*) as nights, sum(n.rate) as revenue
              from nts n group by n.source) s), '[]'::jsonb),
    'by_type', coalesce((select jsonb_agg(jsonb_build_object(
        'code', s.code, 'name', s.name, 'bookings', s.bookings, 'nights', s.nights, 'revenue', round(s.revenue, 2))
        order by s.revenue desc)
      from (select t.code, t.name_ru as name, count(distinct n.id) as bookings, count(*) as nights, sum(n.rate) as revenue
              from nts n join public.rooms r on r.id = n.room_id join public.room_types t on t.id = r.type_id
             group by t.id, t.code, t.name_ru) s), '[]'::jsonb),
    'by_method', coalesce((select jsonb_agg(jsonb_build_object(
        'method', m.method, 'amount', m.amount, 'count', m.cnt) order by m.amount desc)
      from (select p.method, sum(p.amount) as amount, count(*) as cnt
              from public.payments p
             where p.voided_at is null and (p.paid_at at time zone v_tz)::date between p_from and p_to
             group by p.method) m), '[]'::jsonb)
  ) into v_result;

  return v_result;
end $$;

-- ---------- уборка ----------
-- обзор номеров без персональных данных гостей (для горничных)
create function public.housekeeping_board() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_today date := app.hotel_today();
begin
  if not app.is_staff() then
    raise exception 'Недостаточно прав' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'number', r.number, 'floor', r.floor, 'type_id', r.type_id, 'type_name', t.name_ru,
      'housekeeping_status', r.housekeeping_status, 'is_active', r.is_active,
      'occupied', exists (select 1 from public.bookings b where b.room_id = r.id and b.status = 'checked_in'),
      'departure_today', exists (select 1 from public.bookings b
                                  where b.room_id = r.id and b.status = 'checked_in' and b.check_out <= v_today),
      'arrival_today', exists (select 1 from public.bookings b
                                where b.room_id = r.id and b.status = 'confirmed' and b.check_in = v_today),
      'blocked_today', exists (select 1 from public.room_blocks x
                                where x.room_id = r.id and v_today >= x.date_from and v_today < x.date_to)
    ) order by r.sort_order, r.number)
    from public.rooms r join public.room_types t on t.id = r.type_id
  ), '[]'::jsonb);
end $$;

-- задания «текущая уборка» для всех номеров, где гость живёт не первый день и остаётся дальше
create function public.generate_daily_tasks() returns integer
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_today date := app.hotel_today();
  v_count integer;
begin
  if not app.has_role('owner','manager','receptionist','housekeeper') then
    raise exception 'Недостаточно прав' using errcode = '42501';
  end if;
  with ins as (
    insert into public.tasks (room_id, booking_id, kind, title, due_date)
    select r.id, b.id, 'stayover_cleaning', 'Текущая уборка: номер ' || r.number, v_today
      from public.bookings b
      join public.rooms r on r.id = b.room_id
     where b.status = 'checked_in' and b.check_in < v_today and b.check_out > v_today
    on conflict do nothing
    returning 1
  )
  select count(*) into v_count from ins;
  return v_count;
end $$;

-- ---------- права на выполнение ----------
do $$
declare f record;
begin
  for f in
    select p.proname, format('public.%I(%s)', p.proname, pg_get_function_identity_arguments(p.oid)) as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prokind = 'f'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
    if f.proname in ('site_data', 'submit_booking_request') then
      execute format('grant execute on function %s to anon', f.sig);
    end if;
  end loop;
end $$;
