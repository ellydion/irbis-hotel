-- =====================================================================
-- Irbis Hotel CRM · 002 · бизнес-логика: триггеры и внутренние функции
-- Все функции лежат в схеме app (не доступна через API).
-- =====================================================================

-- ---------- общие ----------
create function app.touch_updated_at() returns trigger
language plpgsql security definer set search_path = ''
as $$ begin new.updated_at := now(); return new; end $$;

create function app.set_created_by() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not app.is_system() then new.created_by := app.staff_id(); end if;
  return new;
end $$;

-- журнал изменений: при UPDATE сохраняются только изменившиеся поля [было, стало]
create function app.audit_row() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_row jsonb; v_old jsonb; v_data jsonb;
begin
  if tg_op = 'INSERT' then
    v_row := to_jsonb(new); v_data := v_row;
  elsif tg_op = 'DELETE' then
    v_row := to_jsonb(old); v_data := v_row;
  else
    v_row := to_jsonb(new); v_old := to_jsonb(old);
    select coalesce(jsonb_object_agg(n.key, jsonb_build_array(v_old -> n.key, n.value)), '{}'::jsonb)
      into v_data
      from jsonb_each(v_row) n
     where n.key <> 'updated_at' and (v_old -> n.key) is distinct from n.value;
    if v_data = '{}'::jsonb then return new; end if;
  end if;
  insert into public.audit_log (actor, table_name, row_id, action, data)
  values (app.staff_id(), tg_table_name, nullif(v_row ->> 'id', '')::bigint, lower(tg_op), v_data);
  return case when tg_op = 'DELETE' then old else new end;
end $$;

-- ---------- сотрудники ----------
create function app.staff_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_others integer;
begin
  if tg_op <> 'DELETE' then new.email := lower(btrim(new.email)); end if;
  if not app.is_system() and tg_op in ('UPDATE','DELETE') and old.role = 'owner' and old.is_active then
    if tg_op = 'DELETE' or new.role <> 'owner' or not new.is_active then
      select count(*) into v_others from public.staff where role = 'owner' and is_active and id <> old.id;
      if v_others = 0 then
        raise exception 'Нельзя удалить, отключить или понизить последнего владельца' using errcode = '42501';
      end if;
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger trg_guard before insert or update or delete on public.staff
  for each row execute function app.staff_guard();

-- ---------- настройки ----------
create function app.settings_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  begin
    perform now() at time zone new.timezone;
  exception when others then
    raise exception 'Неизвестный часовой пояс: %', new.timezone using errcode = '22023';
  end;
  new.updated_at := now();
  return new;
end $$;
create trigger trg_guard before update on public.hotel_settings
  for each row execute function app.settings_guard();

-- ---------- типы номеров и номера ----------
create trigger trg_touch before update on public.room_types
  for each row execute function app.touch_updated_at();
create trigger trg_touch before update on public.rooms
  for each row execute function app.touch_updated_at();

-- менять номер целиком может только управляющий; остальным доступен лишь статус уборки
create function app.rooms_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if app.is_system() or app.has_role('owner','manager') then return new; end if;
  if (new.number, new.floor, new.type_id, new.is_active, new.notes, new.sort_order)
     is distinct from (old.number, old.floor, old.type_id, old.is_active, old.notes, old.sort_order) then
    raise exception 'Недостаточно прав: можно менять только статус уборки' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger trg_guard before update on public.rooms
  for each row execute function app.rooms_guard();

-- статус номера <-> задания на уборку (срабатывает только на прямое изменение статуса)
create function app.rooms_status_sync() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if pg_trigger_depth() > 1 or new.housekeeping_status is not distinct from old.housekeeping_status then
    return null;
  end if;
  if new.housekeeping_status = 'dirty' then
    insert into public.tasks (room_id, kind, title)
    values (new.id, 'cleaning', 'Уборка: номер ' || new.number)
    on conflict do nothing;
  elsif new.housekeeping_status = 'cleaning' then
    update public.tasks set status = 'in_progress'
     where room_id = new.id and kind in ('checkout_cleaning','stayover_cleaning','cleaning') and status = 'open';
  elsif new.housekeeping_status = 'clean' then
    update public.tasks set status = 'done'
     where room_id = new.id and kind in ('checkout_cleaning','stayover_cleaning','cleaning') and status in ('open','in_progress');
  end if;
  return null;
end $$;
create trigger trg_status_sync after update of housekeeping_status on public.rooms
  for each row execute function app.rooms_status_sync();

-- ---------- закрытие номеров ----------
create function app.blocks_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_conflict bigint;
begin
  select b.id into v_conflict from public.bookings b
   where b.room_id = new.room_id and b.status in ('confirmed','checked_in')
     and daterange(b.check_in, b.check_out, '[)') && daterange(new.date_from, new.date_to, '[)')
   limit 1;
  if v_conflict is not null then
    raise exception 'На эти даты в номере есть бронь №%', v_conflict using errcode = '23514';
  end if;
  return new;
end $$;
create trigger trg_guard before insert or update on public.room_blocks
  for each row execute function app.blocks_guard();
create trigger trg_created_by before insert on public.room_blocks
  for each row execute function app.set_created_by();

-- ---------- гости ----------
create function app.guests_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  new.full_name := btrim(new.full_name);
  new.phone := btrim(new.phone);
  new.email := lower(btrim(new.email));
  if tg_op = 'INSERT' then
    if not app.is_system() then new.bonus_balance := 0; end if;
  elsif new.bonus_balance is distinct from old.bonus_balance and pg_trigger_depth() = 1 and not app.is_system() then
    raise exception 'Баланс бонусов меняется только операциями с бонусами' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger trg_guard before insert or update on public.guests
  for each row execute function app.guests_guard();

-- ---------- бонусы ----------
create function app.loyalty_immutable() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  -- разрешено только обнуление ссылок при удалении связанных записей
  if tg_op = 'UPDATE'
     and (new.id, new.guest_id, new.kind, new.points, new.note, new.created_at)
         is not distinct from (old.id, old.guest_id, old.kind, old.points, old.note, old.created_at)
     and (new.booking_id is null or new.booking_id is not distinct from old.booking_id)
     and (new.payment_id is null or new.payment_id is not distinct from old.payment_id)
     and (new.created_by is null or new.created_by is not distinct from old.created_by) then
    return new;
  end if;
  raise exception 'Записи журнала бонусов нельзя изменять или удалять' using errcode = '42501';
end $$;
create trigger trg_immutable before update or delete on public.loyalty_transactions
  for each row execute function app.loyalty_immutable();
create trigger trg_created_by before insert on public.loyalty_transactions
  for each row execute function app.set_created_by();

create function app.loyalty_after_insert() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_bal integer;
begin
  select g.bonus_balance into v_bal from public.guests g where g.id = new.guest_id for update;
  if v_bal + new.points < 0 then
    raise exception 'Недостаточно бонусов: на счёте %, требуется %', v_bal, -new.points using errcode = '23514';
  end if;
  update public.guests set bonus_balance = bonus_balance + new.points where id = new.guest_id;
  return null;
end $$;
create trigger trg_after_insert after insert on public.loyalty_transactions
  for each row execute function app.loyalty_after_insert();

-- начисление бонусов за проживание: целевая сумма считается от реально полученных денег (без оплаты бонусами),
-- записывается только разница с уже начисленным, поэтому вызов безопасно повторять
create function app.sync_accrual(p_booking bigint, p_enable boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_enabled boolean; v_pct numeric; v_guest bigint; v_due numeric; v_paid numeric;
  v_target integer; v_have integer; v_delta integer;
begin
  select h.loyalty_enabled, h.loyalty_percent into v_enabled, v_pct from public.hotel_settings h where h.id = 1;
  select b.guest_id,
         (b.check_out - b.check_in) * b.price_per_night - b.discount
           + coalesce((select sum(c.amount) from public.booking_charges c where c.booking_id = b.id), 0)
    into v_guest, v_due
    from public.bookings b where b.id = p_booking;
  select coalesce(sum(p.amount), 0) into v_paid
    from public.payments p where p.booking_id = p_booking and p.voided_at is null and p.method <> 'bonus';
  v_target := case when p_enable and v_enabled
                   then floor(greatest(least(v_paid, v_due), 0) * v_pct / 100)::integer else 0 end;
  select coalesce(sum(t.points), 0) into v_have
    from public.loyalty_transactions t where t.booking_id = p_booking and t.kind in ('accrual','accrual_reversal');
  v_delta := v_target - v_have;
  if v_delta > 0 then
    insert into public.loyalty_transactions (guest_id, booking_id, kind, points, note)
    values (v_guest, p_booking, 'accrual', v_delta, 'Начисление за проживание');
  elsif v_delta < 0 then
    insert into public.loyalty_transactions (guest_id, booking_id, kind, points, note)
    values (v_guest, p_booking, 'accrual_reversal', v_delta, 'Отмена начисления');
  end if;
end $$;

-- ---------- брони ----------
create function app.bookings_biu() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_priv boolean := app.is_system() or app.has_role('owner','manager');
  v_today date := app.hotel_today();
  v_room_active boolean;
  v_conflict bigint;
begin
  if new.check_out <= new.check_in then
    raise exception 'Дата выезда должна быть позже даты заезда' using errcode = '23514';
  end if;
  if new.check_out - new.check_in > 365 then
    raise exception 'Слишком длинное проживание (больше 365 ночей)' using errcode = '23514';
  end if;

  if tg_op = 'INSERT' then
    if new.status not in ('confirmed','checked_in') then
      raise exception 'Новая бронь может быть только подтверждённой или заселённой' using errcode = '23514';
    end if;
    if new.status = 'checked_in' then
      if new.check_in > v_today then
        raise exception 'Нельзя заселить: дата заезда ещё не наступила' using errcode = '23514';
      end if;
      new.checked_in_at := now();
    else
      new.checked_in_at := null;
    end if;
    new.checked_out_at := null;
    new.cancelled_at := null;
  else
    if new.status is distinct from old.status then
      if not ((old.status = 'confirmed' and new.status in ('checked_in','cancelled','no_show'))
           or (old.status = 'checked_in' and new.status in ('checked_out','confirmed'))
           or (old.status in ('cancelled','no_show') and new.status = 'confirmed')
           or (old.status = 'checked_out' and new.status = 'checked_in')) then
        raise exception 'Недопустимая смена статуса брони' using errcode = '23514';
      end if;
      if old.status in ('cancelled','no_show','checked_out') and not v_priv then
        raise exception 'Это действие доступно только управляющему' using errcode = '42501';
      end if;
      if new.status = 'checked_in' then
        if new.check_in > v_today then
          raise exception 'Нельзя заселить: дата заезда ещё не наступила' using errcode = '23514';
        end if;
        new.checked_in_at := now();
        new.checked_out_at := null;
      elsif new.status = 'checked_out' then
        new.checked_out_at := now();
      elsif new.status = 'cancelled' then
        new.cancelled_at := now();
      elsif new.status = 'confirmed' then
        new.checked_in_at := null;
        new.cancelled_at := null;
      end if;
    elsif old.status in ('checked_out','cancelled','no_show') and not v_priv then
      if (new.guest_id, new.room_id, new.check_in, new.check_out, new.adults, new.children, new.source, new.price_per_night, new.discount)
         is distinct from (old.guest_id, old.room_id, old.check_in, old.check_out, old.adults, old.children, old.source, old.price_per_night, old.discount) then
        raise exception 'Завершённую бронь может изменить только управляющий' using errcode = '42501';
      end if;
    end if;
  end if;

  -- номер должен быть в эксплуатации и не закрыт на эти даты
  if new.status in ('confirmed','checked_in')
     and (tg_op = 'INSERT' or old.status not in ('confirmed','checked_in')
          or new.room_id is distinct from old.room_id
          or new.check_in is distinct from old.check_in
          or new.check_out is distinct from old.check_out) then
    select r.is_active into v_room_active from public.rooms r where r.id = new.room_id;
    if not coalesce(v_room_active, false) then
      raise exception 'Номер выведен из эксплуатации' using errcode = '23514';
    end if;
    select b.id into v_conflict from public.room_blocks b
     where b.room_id = new.room_id
       and daterange(b.date_from, b.date_to, '[)') && daterange(new.check_in, new.check_out, '[)')
     limit 1;
    if v_conflict is not null then
      raise exception 'Номер закрыт на эти даты (ремонт или блокировка)' using errcode = '23514';
    end if;
  end if;

  new.updated_at := now();
  return new;
end $$;
create trigger trg_biu before insert or update on public.bookings
  for each row execute function app.bookings_biu();
create trigger trg_created_by before insert on public.bookings
  for each row execute function app.set_created_by();

-- побочные эффекты смены статуса: выезд -> номер грязный, задание на уборку, бонусы
create function app.bookings_status_after() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_number text;
begin
  if new.status = old.status then return null; end if;
  if new.status = 'checked_out' then
    select r.number into v_number from public.rooms r where r.id = new.room_id;
    update public.rooms set housekeeping_status = 'dirty' where id = new.room_id;
    insert into public.tasks (room_id, booking_id, kind, title, priority)
    values (new.room_id, new.id, 'checkout_cleaning', 'Уборка после выезда: номер ' || v_number, 'high')
    on conflict do nothing;
    perform app.sync_accrual(new.id, true);
  elsif old.status = 'checked_out' then
    perform app.sync_accrual(new.id, false);
    update public.tasks set status = 'cancelled'
     where booking_id = new.id and kind = 'checkout_cleaning' and status = 'open';
  end if;
  return null;
end $$;
create trigger trg_status_after after update of status on public.bookings
  for each row execute function app.bookings_status_after();

-- ---------- услуги в счёте ----------
create function app.charges_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_status text;
begin
  select b.status into v_status from public.bookings b
   where b.id = case when tg_op = 'DELETE' then old.booking_id else new.booking_id end;
  if v_status in ('checked_out','cancelled','no_show') and not (app.is_system() or app.has_role('owner','manager')) then
    raise exception 'В закрытую бронь услуги добавляет только управляющий' using errcode = '42501';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger trg_guard before insert or delete on public.booking_charges
  for each row execute function app.charges_guard();
create trigger trg_created_by before insert on public.booking_charges
  for each row execute function app.set_created_by();

-- ---------- оплаты ----------
create function app.payments_bi() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not app.is_system() then new.created_by := app.staff_id(); end if;
  new.voided_at := null; new.voided_by := null; new.void_reason := '';
  -- задним числом платёж может внести только управляющий
  if new.paid_at is null or not (app.is_system() or app.has_role('owner','manager')) then
    new.paid_at := now();
  end if;
  return new;
end $$;
create trigger trg_bi before insert on public.payments
  for each row execute function app.payments_bi();

create function app.payments_ai() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_guest bigint; v_status text;
begin
  select b.guest_id, b.status into v_guest, v_status from public.bookings b where b.id = new.booking_id;
  if new.method = 'bonus' then
    insert into public.loyalty_transactions (guest_id, booking_id, payment_id, kind, points, note)
    values (v_guest, new.booking_id, new.id,
            case when new.amount > 0 then 'redeem' else 'redeem_reversal' end,
            -(new.amount::integer),
            case when new.amount > 0 then 'Оплата бонусами' else 'Возврат бонусов' end);
  elsif v_status = 'checked_out' then
    perform app.sync_accrual(new.booking_id, true);
  end if;
  return null;
end $$;
create trigger trg_ai after insert on public.payments
  for each row execute function app.payments_ai();

-- платёж неизменяем; допускается только аннулирование с причиной
create function app.payments_bu() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.booking_id is distinct from old.booking_id or new.amount is distinct from old.amount
     or new.method is distinct from old.method or new.paid_at is distinct from old.paid_at
     or new.note is distinct from old.note or new.created_at is distinct from old.created_at
     or (new.created_by is not null and new.created_by is distinct from old.created_by) then
    raise exception 'Платёж нельзя изменить: аннулируйте его и создайте новый' using errcode = '42501';
  end if;
  if old.voided_at is not null then
    if new.voided_at is distinct from old.voided_at or new.void_reason is distinct from old.void_reason then
      raise exception 'Платёж уже аннулирован' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.voided_at is not null then
    if btrim(coalesce(new.void_reason, '')) = '' then
      raise exception 'Укажите причину аннулирования' using errcode = '22023';
    end if;
    new.voided_at := now();
    new.voided_by := app.staff_id();
  else
    new.voided_by := old.voided_by;
    new.void_reason := old.void_reason;
  end if;
  return new;
end $$;
create trigger trg_bu before update on public.payments
  for each row execute function app.payments_bu();

create function app.payments_au() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_guest bigint; v_status text;
begin
  if old.voided_at is null and new.voided_at is not null then
    select b.guest_id, b.status into v_guest, v_status from public.bookings b where b.id = new.booking_id;
    if new.method = 'bonus' then
      insert into public.loyalty_transactions (guest_id, booking_id, payment_id, kind, points, note)
      values (v_guest, new.booking_id, new.id,
              case when new.amount > 0 then 'redeem_reversal' else 'redeem' end,
              new.amount::integer, 'Аннулирование платежа №' || new.id);
    elsif v_status = 'checked_out' then
      perform app.sync_accrual(new.booking_id, true);
    end if;
  end if;
  return null;
end $$;
create trigger trg_au after update on public.payments
  for each row execute function app.payments_au();

-- ---------- задания ----------
create function app.tasks_biu() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if not app.is_system() and not app.has_role('owner','manager','receptionist') then
      if (new.room_id, new.booking_id, new.kind, new.title, new.description, new.priority, new.due_date, new.created_by)
         is distinct from (old.room_id, old.booking_id, old.kind, old.title, old.description, old.priority, old.due_date, old.created_by) then
        raise exception 'Недостаточно прав: можно менять только статус и исполнителя' using errcode = '42501';
      end if;
    end if;
    if new.status is distinct from old.status then
      if new.status = 'done' then
        new.done_at := now(); new.done_by := app.staff_id();
      elsif old.status = 'done' then
        new.done_at := null; new.done_by := null;
      end if;
      if new.status = 'in_progress' and new.assigned_to is null then
        new.assigned_to := app.staff_id();
      end if;
    end if;
  elsif new.status = 'done' then
    new.done_at := now(); new.done_by := app.staff_id();
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger trg_biu before insert or update on public.tasks
  for each row execute function app.tasks_biu();
create trigger trg_created_by before insert on public.tasks
  for each row execute function app.set_created_by();

-- задание на уборку -> статус номера
create function app.tasks_status_sync() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if pg_trigger_depth() > 1 or new.room_id is null
     or new.kind not in ('checkout_cleaning','stayover_cleaning','cleaning') then
    return null;
  end if;
  if new.status = 'in_progress' and old.status <> 'in_progress' then
    update public.rooms set housekeeping_status = 'cleaning' where id = new.room_id and housekeeping_status <> 'cleaning';
  elsif new.status = 'done' and old.status <> 'done' then
    update public.rooms set housekeeping_status = 'clean' where id = new.room_id and housekeeping_status <> 'clean';
  end if;
  return null;
end $$;
create trigger trg_status_sync after update of status on public.tasks
  for each row execute function app.tasks_status_sync();

-- ---------- заявки с сайта ----------
create function app.requests_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    if new.status = 'confirmed' and new.booking_id is null then
      raise exception 'Заявка подтверждается созданием брони' using errcode = '22023';
    end if;
    if new.status = 'new' then
      new.handled_by := null; new.handled_at := null;
    else
      new.handled_by := app.staff_id(); new.handled_at := now();
    end if;
  end if;
  return new;
end $$;
create trigger trg_guard before update on public.booking_requests
  for each row execute function app.requests_guard();

-- ---------- журнал изменений ----------
create trigger trg_audit after insert or update or delete on public.bookings
  for each row execute function app.audit_row();
create trigger trg_audit after insert or update or delete on public.payments
  for each row execute function app.audit_row();
create trigger trg_audit after insert or update or delete on public.booking_charges
  for each row execute function app.audit_row();
create trigger trg_audit after update or delete on public.booking_requests
  for each row execute function app.audit_row();
create trigger trg_audit after insert or update or delete on public.guests
  for each row execute function app.audit_row();
create trigger trg_audit after insert or update or delete on public.room_blocks
  for each row execute function app.audit_row();
create trigger trg_audit after insert or update or delete on public.room_types
  for each row execute function app.audit_row();
create trigger trg_audit after update on public.hotel_settings
  for each row execute function app.audit_row();
create trigger trg_audit after insert or update or delete on public.staff
  for each row execute function app.audit_row();
