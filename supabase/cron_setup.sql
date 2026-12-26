-- ОДИН РАЗ у Supabase SQL Editor. Спершу увімкніть розширення pg_cron і pg_net (Database -> Extensions).
-- 1) Згенеруйте секрет: select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
-- 2) Підставте його замість ВАШ_СЕКРЕТ (двічі) і вкажіть свою адресу сайту. Той самий секрет додайте у Vercel як APP_SECRET.
insert into app_secrets(key, value) values ('app', 'ВАШ_СЕКРЕТ') on conflict (key) do update set value = excluded.value;

select cron.schedule('medkartka-remind', '* * * * *', $$
  select net.http_post(
    url := 'https://family-health-3xty.vercel.app/api/cron/remind',
    headers := jsonb_build_object('content-type', 'application/json', 'x-app-secret', 'ВАШ_СЕКРЕТ'),
    body := '{}'::jsonb) $$);
-- Вимкнути: select cron.unschedule('medkartka-remind');
