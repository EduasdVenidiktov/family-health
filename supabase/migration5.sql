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
