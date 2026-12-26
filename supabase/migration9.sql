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
