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
