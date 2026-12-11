// Параметры подключения к базе.
// Ключ anon — публичный по замыслу: он только открывает вход, а доступ к данным
// ограничен правилами безопасности в самой базе (RLS). Секретный ключ service_role сюда класть нельзя.
export const CONFIG = {
  SUPABASE_URL: 'https://hzeewddslrwzzzcefiki.supabase.co',
  SUPABASE_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imh6ZWV3ZGRzbHJ3enp6Y2VmaWtpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY4ODc3NTIsImV4cCI6MjExMjQ2Mzc1Mn0.USmiKubVCl0ssNVfm0uCnvruDVydwC7rNRhLmFOIdFI',
  // код страны для ссылок «позвонить» и WhatsApp, если номер записан по-местному (с нуля)
  DEFAULT_COUNTRY_CODE: '996',
  APP_VERSION: '1.0.0',
};
