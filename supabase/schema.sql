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
