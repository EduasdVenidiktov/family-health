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
