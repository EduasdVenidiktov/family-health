-- Для вже створеної бази (нові встановлення беруть це зі schema.sql)
alter table documents add column if not exists ocr_text text, add column if not exists remind_on date;
