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
