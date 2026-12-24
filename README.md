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
