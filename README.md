# Сімейна медкартка (PWA)

## Запуск
1. supabase.com → New project. У **SQL Editor** виконайте `supabase/schema.sql`.
2. Settings → API: скопіюйте Project URL і anon key.
3. Локально: `cp .env.example .env.local`, вставте ключі, `npm i && npm run dev`.
4. Vercel: залийте проєкт на GitHub → Import у Vercel → додайте дві змінні з `.env.example` → Deploy.
5. Supabase → Authentication → URL Configuration: вкажіть URL вашого Vercel-сайту (Site URL).
   (Для швидкого старту можна вимкнути підтвердження email: Authentication → Providers → Email.)

## На телефоні
Відкрийте сайт → iPhone: Поділитись → «На початковий екран»; Android: меню → «Установити додаток».

## Оновлення (стиснення, пошук, нагадування, розпізнавання)
- Існуюча база: виконайте `supabase/migration2.sql` у SQL Editor.
- Розпізнавання тексту: ключ з console.anthropic.com → змінна `ANTHROPIC_API_KEY` у Vercel (і в `.env.local`), потім Redeploy. Ключ лишається на сервері.
- Фото стискаються в браузері до 1600 px. Пошук іде по назві, категорії та розпізнаному тексту.
- Нагадування показуються в застосунку за 7 днів до дати (push-сповіщень немає).

## Показники аналізів
Виконайте `supabase/migration4.sql`. Файл `app/api/extract/route.js` витягує показники з документа (Claude) у таблицю `lab_results`; вкладка «🧪 Показники» показує останні значення, норму та динаміку.

## ШІ безкоштовно (Gemini) з анонімізацією
Фото розпізнається на пристрої (tesseract.js), з тексту вилучаються особисті дані, і лише він надсилається в Gemini через `/api/analyze`. У Vercel потрібна змінна `GEMINI_API_KEY` (aistudio.google.com/api-keys); модель змінюється через `GEMINI_MODEL`.

## Наскрізне шифрування
Виконайте `supabase/migration6.sql`. Фото, мініатюри й аватари шифруються на пристрої (AES-GCM, ключ з пароля родини через PBKDF2). Пароль не зберігається на сервері й не відновлюється.

## Ліки
Виконайте `supabase/migration7.sql`. Вкладка «💊 Ліки»: що приймаю (з фото упаковки), призначення лікаря (з рецептів через ШІ або вручну) та порівняння за діючою речовиною, дозою й схемою. Маршрут `/api/medinfo` підказує діючу речовину за назвою або текстом упаковки.

## Календар і фото тіла
Виконайте `supabase/migration8.sql`. Календар: `/api/cal/<токен>.ics` (підписка для Google Календаря). Вкладка «📷 Тіло»: фото шифруються на пристрої, метадані зображення прибираються.

## Нагадування (безкоштовно)
Виконайте `supabase/migration9.sql`, потім `supabase/cron_setup.sql` (після ввімкнення pg_cron і pg_net). Канали: Telegram (бот), пошта (Gmail SMTP), ntfy. Змінні Vercel: див. `.env.example`.
