// Параметры подключения сайта к базе.
// Ключ anon публичный по замыслу: через него сайт может только читать витрину site_data()
// и отправлять заявки через submit_booking_request(). Остальное закрыто правилами в самой базе.
// Секретный ключ service_role сюда класть нельзя.
export const CONFIG = {
  SUPABASE_URL: 'https://hzeewddslrwzzzcefiki.supabase.co',
  SUPABASE_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imh6ZWV3ZGRzbHJ3enp6Y2VmaWtpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY4ODc3NTIsImV4cCI6MjExMjQ2Mzc1Mn0.USmiKubVCl0ssNVfm0uCnvruDVydwC7rNRhLmFOIdFI',
  // код страны для ссылок «позвонить» и WhatsApp, если номер записан по-местному (0555…)
  DEFAULT_COUNTRY_CODE: '996',
};
