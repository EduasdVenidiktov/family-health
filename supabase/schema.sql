create table families(id uuid primary key default gen_random_uuid(), name text not null,
  invite_code text unique not null default substr(md5(random()::text||clock_timestamp()::text),1,8), created_at timestamptz default now());
create table family_users(family_id uuid references families on delete cascade, user_id uuid references auth.users on delete cascade, primary key(family_id,user_id));
create table people(id uuid primary key default gen_random_uuid(), family_id uuid not null references families on delete cascade, name text not null, created_at timestamptz default now());
create table documents(id uuid primary key default gen_random_uuid(), family_id uuid not null references families on delete cascade,
  person_id uuid not null references people on delete cascade, title text, category text, doc_date date, path text not null,
  created_by uuid default auth.uid(), created_at timestamptz default now());

create function is_member(fid uuid) returns boolean language sql security definer set search_path=public stable
as $$ select exists(select 1 from family_users where family_id=fid and user_id=auth.uid()) $$;

alter table families enable row level security; alter table family_users enable row level security;
alter table people enable row level security; alter table documents enable row level security;
create policy "fam read" on families for select using (is_member(id));
create policy "fu read" on family_users for select using (user_id=auth.uid());
create policy "people all" on people for all using (is_member(family_id)) with check (is_member(family_id));
create policy "docs all" on documents for all using (is_member(family_id)) with check (is_member(family_id));

create function create_family(fname text) returns uuid language plpgsql security definer set search_path=public as $$
declare fid uuid; begin
  insert into families(name) values(fname) returning id into fid;
  insert into family_users values(fid, auth.uid()); return fid; end $$;
create function join_family(code text) returns uuid language plpgsql security definer set search_path=public as $$
declare fid uuid; begin
  select id into fid from families where invite_code=code;
  if fid is null then raise exception 'Невірний код запрошення'; end if;
  insert into family_users values(fid, auth.uid()) on conflict do nothing; return fid; end $$;

insert into storage.buckets(id,name,public) values('docs','docs',false) on conflict do nothing;
create policy "docs files" on storage.objects for all to authenticated
  using (bucket_id='docs' and is_member(((storage.foldername(name))[1])::uuid))
  with check (bucket_id='docs' and is_member(((storage.foldername(name))[1])::uuid));
alter table documents add column if not exists ocr_text text, add column if not exists remind_on date;
alter table people add column if not exists birth_date date, add column if not exists sex text;
create table if not exists measurements(
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references families on delete cascade,
  person_id uuid not null references people on delete cascade,
  measured_on date not null default current_date,
  height_cm numeric, weight_kg numeric, head_cm numeric,
  created_at timestamptz default now());
alter table measurements enable row level security;
drop policy if exists "meas all" on measurements;
create policy "meas all" on measurements for all using (is_member(family_id)) with check (is_member(family_id));
grant select, insert, update, delete on measurements to authenticated;
create table if not exists lab_results(
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references families on delete cascade,
  person_id uuid not null references people on delete cascade,
  document_id uuid references documents on delete cascade,
  test_date date, name text not null, key text,
  value numeric, value_text text, unit text, ref_low numeric, ref_high numeric, ref_text text,
  created_at timestamptz default now());
create index if not exists lab_person_key on lab_results(person_id, key, test_date);
alter table lab_results enable row level security;
drop policy if exists "lab all" on lab_results;
create policy "lab all" on lab_results for all using (is_member(family_id)) with check (is_member(family_id));
grant select, insert, update, delete on lab_results to authenticated;
alter table documents add column if not exists organ text, add column if not exists doctor text, add column if not exists clinic text;
alter table people add column if not exists avatar_path text;
create table if not exists conditions(
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references families on delete cascade,
  person_id uuid not null references people on delete cascade,
  name text not null, since_year int, created_at timestamptz default now());
create table if not exists vitals(
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references families on delete cascade,
  person_id uuid not null references people on delete cascade,
  measured_at timestamptz default now(), sys int, dia int, pulse int, temp_c numeric, glucose numeric);
alter table conditions enable row level security; alter table vitals enable row level security;
drop policy if exists "cond all" on conditions; drop policy if exists "vit all" on vitals;
create policy "cond all" on conditions for all using (is_member(family_id)) with check (is_member(family_id));
create policy "vit all" on vitals for all using (is_member(family_id)) with check (is_member(family_id));
grant select, insert, update, delete on conditions, vitals to authenticated;
alter table families add column if not exists enc_salt text, add column if not exists enc_check text;
alter table documents add column if not exists enc boolean not null default false;
drop policy if exists "fam upd" on families;
create policy "fam upd" on families for update using (is_member(id)) with check (is_member(id));
create table if not exists meds(
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references families on delete cascade,
  person_id uuid not null references people on delete cascade,
  kind text not null default 'own',  -- own: приймаю, rx: призначено лікарем
  document_id uuid references documents on delete cascade,
  name text not null, substance text, dose text,
  per_day int, times text, meal text, days int, lifelong boolean not null default false,
  start_date date, doctor text, note text, photo_path text,
  active boolean not null default true, created_at timestamptz default now());
create index if not exists meds_person on meds(person_id, kind);
alter table meds enable row level security;
drop policy if exists "meds all" on meds;
create policy "meds all" on meds for all using (is_member(family_id)) with check (is_member(family_id));
grant select, insert, update, delete on meds to authenticated;
-- Календар прийому ліків (посилання-підписка)
create table if not exists cal_tokens(
  id uuid primary key default gen_random_uuid(),
  token text unique not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  family_id uuid not null references families on delete cascade,
  person_id uuid not null references people on delete cascade,
  show_names boolean not null default false,
  created_by uuid default auth.uid(), created_at timestamptz default now());
alter table cal_tokens enable row level security;
drop policy if exists "cal all" on cal_tokens;
create policy "cal all" on cal_tokens for all using (is_member(family_id)) with check (is_member(family_id));
grant select, insert, update, delete on cal_tokens to authenticated;

create or replace function calendar_feed(tok text)
returns table(id uuid, name text, dose text, meal text, times text, start_date date, days int, lifelong boolean, pname text, show_names boolean)
language sql security definer set search_path=public as $$
  select m.id, m.name, m.dose, m.meal, m.times, m.start_date, m.days, m.lifelong, p.name, t.show_names
  from cal_tokens t
  join meds m on m.person_id = t.person_id and m.kind = 'own' and m.active and m.times is not null
  join people p on p.id = m.person_id
  where t.token = tok $$;
revoke all on function calendar_feed(text) from public;
grant execute on function calendar_feed(text) to anon, authenticated;

-- Фото тіла
create table if not exists body_photos(
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references families on delete cascade,
  person_id uuid not null references people on delete cascade,
  taken_on date not null default current_date,
  area text, kind text, note text, path text not null,
  private boolean not null default false,
  created_by uuid default auth.uid(), created_at timestamptz default now());
alter table body_photos enable row level security;
drop policy if exists "body sel" on body_photos; drop policy if exists "body ins" on body_photos; drop policy if exists "body mod" on body_photos; drop policy if exists "body del" on body_photos;
create policy "body sel" on body_photos for select using (is_member(family_id) and (not private or created_by = auth.uid()));
create policy "body ins" on body_photos for insert with check (is_member(family_id) and created_by = auth.uid());
create policy "body mod" on body_photos for update using (is_member(family_id) and created_by = auth.uid());
create policy "body del" on body_photos for delete using (is_member(family_id) and created_by = auth.uid());
grant select, insert, update, delete on body_photos to authenticated;
-- Нагадування: канали (Telegram, пошта, ntfy), журнал відправок і функції для планувальника
create table if not exists app_secrets(key text primary key, value text not null);
alter table app_secrets enable row level security;  -- без політик: читає лише функція

create table if not exists notify_channels(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  family_id uuid not null references families on delete cascade,
  person_id uuid references people on delete cascade,  -- null = усі члени родини
  kind text not null check (kind in ('telegram','email','ntfy')),
  address text not null,
  show_names boolean not null default false,
  enabled boolean not null default true,
  created_at timestamptz default now());
alter table notify_channels enable row level security;
drop policy if exists "nch all" on notify_channels;
create policy "nch all" on notify_channels for all using (user_id = auth.uid()) with check (user_id = auth.uid() and is_member(family_id));
grant select, insert, update, delete on notify_channels to authenticated;

create table if not exists tg_links(
  code text primary key default substr(replace(gen_random_uuid()::text, '-', ''), 1, 12),
  user_id uuid not null default auth.uid(),
  family_id uuid not null references families on delete cascade,
  person_id uuid references people on delete cascade,
  created_at timestamptz default now());
alter table tg_links enable row level security;
drop policy if exists "tgl all" on tg_links;
create policy "tgl all" on tg_links for all using (user_id = auth.uid()) with check (user_id = auth.uid() and is_member(family_id));
grant select, insert, delete on tg_links to authenticated;

create table if not exists reminder_log(
  channel_id uuid references notify_channels on delete cascade,
  med_id uuid references meds on delete cascade,
  slot timestamp not null,
  primary key (channel_id, med_id, slot));
alter table reminder_log enable row level security;

create or replace function due_reminders(p_secret text, p_now timestamptz default now())
returns table(channel_id uuid, kind text, address text, show_names boolean, med_name text, dose text, meal text, pname text, hhmm text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare ln timestamp := (p_now at time zone 'Europe/Kiev');
begin
  if p_secret is distinct from (select value from app_secrets where key = 'app') then raise exception 'forbidden'; end if;
  delete from reminder_log where slot < ln - interval '3 days';
  return query
  with cand as (
    select c.id as cid, c.kind as k, c.address as a, c.show_names as sn, m.id as mid, m.name as mn, m.dose as dz, m.meal as ml, p.name as pn, t.t as hh,
           case when t.t ~ '^[0-9]{1,2}:[0-9]{2}$' then (ln::date + t.t::time) end as slot
    from notify_channels c
    join meds m on m.family_id = c.family_id and m.kind = 'own' and m.active and m.times is not null and (c.person_id is null or c.person_id = m.person_id)
    join people p on p.id = m.person_id
    cross join lateral unnest(string_to_array(m.times, ',')) as t(t)
    where c.enabled and (m.start_date is null or m.start_date <= ln::date)
      and (m.lifelong or coalesce(m.start_date, ln::date) + coalesce(m.days, 30) > ln::date)
  ), due as (
    select * from cand where slot is not null and ln >= slot and ln < slot + interval '25 minutes'
  ), ins as (
    insert into reminder_log(channel_id, med_id, slot) select cid, mid, slot from due on conflict do nothing
    returning channel_id as ci, med_id as mi, slot as sl
  )
  select d.cid, d.k, d.a, d.sn, d.mn, d.dz, d.ml, d.pn, d.hh from due d join ins i on i.ci = d.cid and i.mi = d.mid and i.sl = d.slot;
end $$;

create or replace function tg_link(p_secret text, p_code text, p_chat text)
returns text language plpgsql security definer set search_path = public as $$
declare l tg_links%rowtype;
begin
  if p_secret is distinct from (select value from app_secrets where key = 'app') then raise exception 'forbidden'; end if;
  select * into l from tg_links where code = p_code and created_at > now() - interval '1 hour';
  if not found then return 'bad'; end if;
  insert into notify_channels(user_id, family_id, person_id, kind, address) values (l.user_id, l.family_id, l.person_id, 'telegram', p_chat);
  delete from tg_links where code = p_code;
  return 'ok';
end $$;

revoke all on function due_reminders(text, timestamptz) from public;
revoke all on function tg_link(text, text, text) from public;
grant execute on function due_reminders(text, timestamptz) to anon, authenticated;
grant execute on function tg_link(text, text, text) to anon, authenticated;
