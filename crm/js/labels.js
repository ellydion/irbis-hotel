// Подписи на русском для значений из базы.
export const BOOKING_STATUS = {
  confirmed: 'Ожидается',
  checked_in: 'Проживает',
  checked_out: 'Выехал',
  cancelled: 'Отменена',
  no_show: 'Не заехал',
};
export const SOURCE = {
  site: 'Сайт',
  phone: 'Телефон',
  walkin: 'С улицы',
  whatsapp: 'WhatsApp',
  instagram: 'Instagram',
  booking_com: 'Booking.com',
  airbnb: 'Airbnb',
  agency: 'Агентство',
  other: 'Другое',
};
export const METHOD = { cash: 'Наличные', card: 'Карта', transfer: 'Перевод', bonus: 'Бонусы', other: 'Другое' };
export const ROLE = {
  owner: 'Владелец',
  manager: 'Управляющий',
  receptionist: 'Администратор',
  housekeeper: 'Горничная',
  maintenance: 'Техник',
};
export const HK_STATUS = { clean: 'Чистый', dirty: 'Грязный', cleaning: 'Убирается' };
export const TASK_KIND = {
  checkout_cleaning: 'Уборка после выезда',
  stayover_cleaning: 'Текущая уборка',
  cleaning: 'Уборка',
  repair: 'Ремонт',
  laundry: 'Прачечная',
  other: 'Другое',
};
export const TASK_STATUS = { open: 'Новое', in_progress: 'В работе', done: 'Готово', cancelled: 'Отменено' };
export const REQUEST_STATUS = { new: 'Новая', confirmed: 'Подтверждена', rejected: 'Отклонена', spam: 'Спам' };
export const LOYALTY_KIND = {
  accrual: 'Начисление',
  accrual_reversal: 'Отмена начисления',
  redeem: 'Оплата бонусами',
  redeem_reversal: 'Возврат бонусов',
  adjust: 'Корректировка',
};
export const AUDIT_TABLE = {
  bookings: 'Бронь',
  payments: 'Оплата',
  booking_charges: 'Услуга в счёте',
  booking_requests: 'Заявка',
  guests: 'Гость',
  room_blocks: 'Закрытие номера',
  room_types: 'Тип номера',
  hotel_settings: 'Настройки',
  staff: 'Сотрудник',
};
export const AUDIT_ACTION = { insert: 'создано', update: 'изменено', delete: 'удалено' };
export const FIELD = {
  status: 'статус', check_in: 'заезд', check_out: 'выезд', room_id: 'номер (id)', guest_id: 'гость (id)',
  price_per_night: 'цена за ночь', discount: 'скидка', notes: 'заметка', adults: 'взрослые', children: 'дети',
  source: 'источник', amount: 'сумма', method: 'способ', voided_at: 'аннулировано', void_reason: 'причина',
  full_name: 'имя', phone: 'телефон', email: 'почта', role: 'роль', is_active: 'активен',
  base_price: 'цена', name_ru: 'название', is_blacklisted: 'чёрный список', title: 'название',
  quantity: 'количество', unit_price: 'цена', reason: 'причина', date_from: 'с', date_to: 'по',
  loyalty_percent: 'процент бонусов', loyalty_enabled: 'бонусы включены', name: 'название',
};

export const BOOKING_STATUS_ORDER = ['confirmed', 'checked_in', 'checked_out', 'cancelled', 'no_show'];
export const ROLES_ALL = ['owner', 'manager', 'receptionist', 'housekeeper', 'maintenance'];
