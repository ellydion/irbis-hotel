-- =====================================================================
-- Irbis Hotel CRM · 003 · представления, права доступа (RLS), хранилище фото
-- =====================================================================

-- ---------- представления для списков (учитывают права вызывающего) ----------
create view public.v_bookings with (security_invoker = true) as
select
  b.id, b.guest_id, b.room_id, b.check_in, b.check_out, b.adults, b.children, b.status, b.source,
  b.price_per_night, b.discount, b.notes, b.request_id,
  b.checked_in_at, b.checked_out_at, b.cancelled_at, b.created_by, b.created_at, b.updated_at,
  (b.check_out - b.check_in) as nights,
  g.full_name as guest_name, g.phone as guest_phone, g.is_blacklisted as guest_blacklisted, g.bonus_balance as guest_bonus,
  r.number as room_number, r.floor as room_floor, r.type_id as room_type_id,
  rt.name_ru as room_type_name, rt.code as room_type_code,
  ((b.check_out - b.check_in) * b.price_per_night - b.discount) as room_total,
  ch.charges_total,
  ((b.check_out - b.check_in) * b.price_per_night - b.discount + ch.charges_total) as total_due,
  pay.paid_money, pay.paid_bonus,
  ((b.check_out - b.check_in) * b.price_per_night - b.discount + ch.charges_total - pay.paid_money - pay.paid_bonus) as balance
from public.bookings b
join public.guests g on g.id = b.guest_id
join public.rooms r on r.id = b.room_id
join public.room_types rt on rt.id = r.type_id
cross join lateral (
  select coalesce(sum(c.amount), 0)::numeric(12,2) as charges_total
    from public.booking_charges c where c.booking_id = b.id) ch
cross join lateral (
  select coalesce(sum(p.amount) filter (where p.method <> 'bonus'), 0)::numeric(12,2) as paid_money,
         coalesce(sum(p.amount) filter (where p.method = 'bonus'), 0)::numeric(12,2) as paid_bonus
    from public.payments p where p.booking_id = b.id and p.voided_at is null) pay;

create view public.v_payments with (security_invoker = true) as
select
  p.id, p.booking_id, p.amount, p.method, p.paid_at, p.note,
  p.voided_at, p.void_reason, p.created_by, s.full_name as created_by_name,
  b.room_id, r.number as room_number, g.id as guest_id, g.full_name as guest_name
from public.payments p
join public.bookings b on b.id = p.booking_id
join public.rooms r on r.id = b.room_id
join public.guests g on g.id = b.guest_id
left join public.staff s on s.id = p.created_by;

-- ---------- права на уровне строк ----------
-- настройки
create policy settings_select on public.hotel_settings for select to authenticated
  using ((select app.is_staff()));
create policy settings_update on public.hotel_settings for update to authenticated
  using ((select app.has_role('owner','manager'))) with check ((select app.has_role('owner','manager')));

-- типы номеров
create policy room_types_select on public.room_types for select to authenticated
  using ((select app.is_staff()));
create policy room_types_insert on public.room_types for insert to authenticated
  with check ((select app.has_role('owner','manager')));
create policy room_types_update on public.room_types for update to authenticated
  using ((select app.has_role('owner','manager'))) with check ((select app.has_role('owner','manager')));
create policy room_types_delete on public.room_types for delete to authenticated
  using ((select app.has_role('owner','manager')));

-- номера
create policy rooms_select on public.rooms for select to authenticated
  using ((select app.is_staff()));
create policy rooms_insert on public.rooms for insert to authenticated
  with check ((select app.has_role('owner','manager')));
create policy rooms_update on public.rooms for update to authenticated
  using ((select app.has_role('owner','manager','receptionist','housekeeper')))
  with check ((select app.has_role('owner','manager','receptionist','housekeeper')));
create policy rooms_delete on public.rooms for delete to authenticated
  using ((select app.has_role('owner','manager')));

-- закрытие номеров
create policy blocks_select on public.room_blocks for select to authenticated
  using ((select app.is_staff()));
create policy blocks_insert on public.room_blocks for insert to authenticated
  with check ((select app.has_role('owner','manager','receptionist','maintenance')));
create policy blocks_update on public.room_blocks for update to authenticated
  using ((select app.has_role('owner','manager','receptionist','maintenance')))
  with check ((select app.has_role('owner','manager','receptionist','maintenance')));
create policy blocks_delete on public.room_blocks for delete to authenticated
  using ((select app.has_role('owner','manager','receptionist','maintenance')));

-- гости
create policy guests_select on public.guests for select to authenticated
  using ((select app.has_role('owner','manager','receptionist')));
create policy guests_insert on public.guests for insert to authenticated
  with check ((select app.has_role('owner','manager','receptionist')));
create policy guests_update on public.guests for update to authenticated
  using ((select app.has_role('owner','manager','receptionist')))
  with check ((select app.has_role('owner','manager','receptionist')));
create policy guests_delete on public.guests for delete to authenticated
  using ((select app.has_role('owner')));

-- брони
create policy bookings_select on public.bookings for select to authenticated
  using ((select app.has_role('owner','manager','receptionist')));
create policy bookings_insert on public.bookings for insert to authenticated
  with check ((select app.has_role('owner','manager','receptionist')));
create policy bookings_update on public.bookings for update to authenticated
  using ((select app.has_role('owner','manager','receptionist')))
  with check ((select app.has_role('owner','manager','receptionist')));
create policy bookings_delete on public.bookings for delete to authenticated
  using ((select app.has_role('owner')));

-- услуги в счёте
create policy charges_select on public.booking_charges for select to authenticated
  using ((select app.has_role('owner','manager','receptionist')));
create policy charges_insert on public.booking_charges for insert to authenticated
  with check ((select app.has_role('owner','manager','receptionist')));
create policy charges_delete on public.booking_charges for delete to authenticated
  using ((select app.has_role('owner','manager')));

-- оплаты (изменение — только аннулирование управляющим; удаления нет)
create policy payments_select on public.payments for select to authenticated
  using ((select app.has_role('owner','manager','receptionist')));
create policy payments_insert on public.payments for insert to authenticated
  with check ((select app.has_role('owner','manager','receptionist')));
create policy payments_update on public.payments for update to authenticated
  using ((select app.has_role('owner','manager'))) with check ((select app.has_role('owner','manager')));

-- бонусы (начисления делают триггеры; вручную — только корректировка)
create policy loyalty_select on public.loyalty_transactions for select to authenticated
  using ((select app.has_role('owner','manager','receptionist')));
create policy loyalty_insert on public.loyalty_transactions for insert to authenticated
  with check ((select app.has_role('owner','manager')) and kind = 'adjust');

-- заявки с сайта (создаются только через функцию submit_booking_request)
create policy requests_select on public.booking_requests for select to authenticated
  using ((select app.has_role('owner','manager','receptionist')));
create policy requests_update on public.booking_requests for update to authenticated
  using ((select app.has_role('owner','manager','receptionist')))
  with check ((select app.has_role('owner','manager','receptionist')));
create policy requests_delete on public.booking_requests for delete to authenticated
  using ((select app.has_role('owner','manager')));

-- задания
create policy tasks_select on public.tasks for select to authenticated
  using ((select app.is_staff()));
create policy tasks_insert on public.tasks for insert to authenticated
  with check ((select app.is_staff()));
create policy tasks_update on public.tasks for update to authenticated
  using ((select app.is_staff())) with check ((select app.is_staff()));
create policy tasks_delete on public.tasks for delete to authenticated
  using ((select app.has_role('owner','manager')));

-- сотрудники
create policy staff_select on public.staff for select to authenticated
  using ((select app.is_staff()));
create policy staff_insert on public.staff for insert to authenticated
  with check ((select app.has_role('owner')));
create policy staff_update on public.staff for update to authenticated
  using ((select app.has_role('owner'))) with check ((select app.has_role('owner')));
create policy staff_delete on public.staff for delete to authenticated
  using ((select app.has_role('owner')));

-- журнал изменений
create policy audit_select on public.audit_log for select to authenticated
  using ((select app.has_role('owner','manager')));

-- ---------- гостям сайта (anon) прямой доступ к таблицам закрыт полностью ----------
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
grant select on public.v_bookings, public.v_payments to authenticated;

-- ---------- хранилище фото номеров ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

create policy media_select on storage.objects for select to authenticated
  using (bucket_id = 'media' and (select app.is_staff()));
create policy media_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and (select app.has_role('owner','manager')));
create policy media_update on storage.objects for update to authenticated
  using (bucket_id = 'media' and (select app.has_role('owner','manager')))
  with check (bucket_id = 'media' and (select app.has_role('owner','manager')));
create policy media_delete on storage.objects for delete to authenticated
  using (bucket_id = 'media' and (select app.has_role('owner','manager')));
