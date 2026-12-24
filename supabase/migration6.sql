alter table families add column if not exists enc_salt text, add column if not exists enc_check text;
alter table documents add column if not exists enc boolean not null default false;
drop policy if exists "fam upd" on families;
create policy "fam upd" on families for update using (is_member(id)) with check (is_member(id));
