-- =====================================================================
-- Irbis Hotel CRM · 005 · начальные данные: настройки, типы номеров, 74 номера
-- Тексты и цены — стартовые, правятся в CRM (Настройки, Номера и цены).
-- =====================================================================

update public.hotel_settings set
  name = 'Irbis',
  tagline_ru = 'Спокойный отдых в тёплой атмосфере',
  tagline_en = 'A calm stay in a warm atmosphere',
  about_ru = 'Irbis — отель на 74 номера: от уютных стандартных номеров до просторных семейных люксов и номеров высшей категории.',
  about_en = 'Irbis is a 74-room hotel: from cozy standard rooms to spacious family suites and top-category rooms.'
where id = 1;

insert into public.room_types
  (code, name_ru, name_en, description_ru, description_en, amenities_ru, amenities_en, capacity, base_price, sort_order)
values
  ('standard', 'Стандарт', 'Standard',
   'Уютный номер для одного или двоих гостей.',
   'A cozy room for one or two guests.',
   array['Wi-Fi','Телевизор','Санузел в номере','Постельное бельё и полотенца'],
   array['Wi-Fi','TV','Private bathroom','Linen and towels'],
   2, 4000, 1),
  ('lux', 'Люкс', 'Lux',
   'Просторный номер повышенной комфортности.',
   'A spacious room with a higher level of comfort.',
   array['Wi-Fi','Телевизор','Санузел в номере','Постельное бельё и полотенца'],
   array['Wi-Fi','TV','Private bathroom','Linen and towels'],
   3, 6000, 2),
  ('family_lux', 'Семейный люкс', 'Family Lux',
   'Номер для семьи или небольшой компании.',
   'A room for a family or a small group.',
   array['Wi-Fi','Телевизор','Санузел в номере','Постельное бельё и полотенца'],
   array['Wi-Fi','TV','Private bathroom','Linen and towels'],
   4, 8000, 3),
  ('penta_lux', 'Пента-люкс', 'Penta Lux',
   'Номер высшей категории нашего отеля.',
   'The top-category room of our hotel.',
   array['Wi-Fi','Телевизор','Санузел в номере','Постельное бельё и полотенца'],
   array['Wi-Fi','TV','Private bathroom','Linen and towels'],
   2, 8500, 4);

-- 74 номера: этажи 3 и 4 (по 28), этаж 5 (18)
insert into public.rooms (number, floor, type_id, sort_order)
select (f * 100 + n)::text, f,
       (select t.id from public.room_types t
         where t.code = case when n <= 23 then 'standard' when n <= 26 then 'lux' else 'family_lux' end),
       f * 100 + n
  from generate_series(3, 4) f, generate_series(1, 28) n
union all
select (500 + n)::text, 5, (select t.id from public.room_types t where t.code = 'penta_lux'), 500 + n
  from generate_series(1, 18) n;
