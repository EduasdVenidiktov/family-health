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
