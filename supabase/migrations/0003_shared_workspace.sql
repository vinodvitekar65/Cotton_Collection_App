-- Shared workspaces: old accounts receive one personal workspace and existing farms are retained.
set search_path = public, extensions;
create extension if not exists pgcrypto;
create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  owner_id uuid not null references auth.users(id) on delete cascade,
  join_code_hash text not null unique,
  created_at timestamptz not null default now(),
  is_active boolean not null default true
);
create table if not exists public.workspace_members (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key(workspace_id,user_id)
);
alter table public.farms add column if not exists workspace_id uuid references public.workspaces(id);
insert into public.workspaces(name,owner_id,join_code_hash)
select 'Farm workspace',owners.owner_id,encode(digest(gen_random_bytes(32),'sha256'),'hex')
from (select distinct owner_id from public.farms) owners
where not exists(select 1 from public.workspaces w where w.owner_id=owners.owner_id);
insert into public.workspace_members(workspace_id,user_id)
select w.id,w.owner_id from public.workspaces w on conflict do nothing;
update public.farms f set workspace_id=(select w.id from public.workspaces w where w.owner_id=f.owner_id order by w.created_at limit 1) where f.workspace_id is null;
alter table public.farms alter column workspace_id set not null;
create index if not exists farms_workspace_idx on public.farms(workspace_id);
create or replace function public.is_workspace_member(target uuid) returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.workspace_members m where m.workspace_id=target and m.user_id=auth.uid()) $$;
create or replace function public.create_workspace(workspace_name text) returns table(workspace_id uuid,joining_code text)
language plpgsql security definer set search_path=public,extensions as $$
declare code text; wid uuid;
begin
 if auth.uid() is null then raise exception 'Sign in required'; end if;
 if length(trim(workspace_name))=0 then raise exception 'Workspace name is required'; end if;
 code:=upper(encode(gen_random_bytes(6),'hex'));
 select id into wid from public.workspaces where owner_id=auth.uid() order by created_at limit 1;
 if wid is null then
   insert into public.workspaces(name,owner_id,join_code_hash) values(trim(workspace_name),auth.uid(),encode(digest(code,'sha256'),'hex')) returning id into wid;
 else
   update public.workspaces set name=trim(workspace_name),join_code_hash=encode(digest(code,'sha256'),'hex'),is_active=true where id=wid;
 end if;
 insert into public.workspace_members(workspace_id,user_id) values(wid,auth.uid());
 return query select wid,code;
end $$;
create or replace function public.join_workspace(joining_code text) returns uuid
language plpgsql security definer set search_path=public,extensions as $$
declare wid uuid;
begin
 if auth.uid() is null then raise exception 'Sign in required'; end if;
 select w.id into wid from public.workspaces w where w.is_active and w.join_code_hash=encode(digest(upper(trim(joining_code)),'sha256'),'hex');
 if wid is null then raise exception 'Invalid joining code'; end if;
 insert into public.workspace_members(workspace_id,user_id) values(wid,auth.uid()) on conflict do nothing;
 insert into public.farm_memberships(farm_id,user_id,role) select f.id,auth.uid(),'owner' from public.farms f where f.workspace_id=wid on conflict(farm_id,user_id) do nothing;
 return wid;
end $$;
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
create policy workspace_member_read on public.workspaces for select using(public.is_workspace_member(id));
create policy workspace_member_list on public.workspace_members for select using(public.is_workspace_member(workspace_id));
drop policy if exists farms_member_read on public.farms;
drop policy if exists farms_owner_write on public.farms;
drop policy if exists farms_owner_insert on public.farms;
drop policy if exists farms_owner_update on public.farms;
create policy farms_workspace_access on public.farms for all using(public.is_workspace_member(workspace_id)) with check(public.is_workspace_member(workspace_id));
drop policy if exists labourers_member_access on public.labourers;
create policy labourers_workspace_read on public.labourers for select using(exists(select 1 from public.farm_labourers fl where fl.labourer_id=labourers.id and public.is_farm_member(fl.farm_id)));
create policy labourers_workspace_insert on public.labourers for insert with check(owner_id=auth.uid());
create policy labourers_workspace_update on public.labourers for update using(exists(select 1 from public.farm_labourers fl where fl.labourer_id=labourers.id and public.is_farm_member(fl.farm_id))) with check(exists(select 1 from public.farm_labourers fl where fl.labourer_id=labourers.id and public.is_farm_member(fl.farm_id)));
create or replace function public.add_workspace_farm_memberships() returns trigger language plpgsql security definer set search_path=public as $$
begin
 insert into public.farm_memberships(farm_id,user_id,role) select new.id,m.user_id,'owner' from public.workspace_members m where m.workspace_id=new.workspace_id on conflict(farm_id,user_id) do nothing;
 return new;
end $$;
drop trigger if exists farms_add_workspace_members on public.farms;
create trigger farms_add_workspace_members after insert on public.farms for each row execute function public.add_workspace_farm_memberships();
create or replace function public.is_farm_member(target_farm uuid) returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.farms f join public.workspace_members m on m.workspace_id=f.workspace_id where f.id=target_farm and m.user_id=auth.uid()) $$;
drop policy if exists workspace_member_self on public.workspace_members;
grant execute on function public.create_workspace(text) to authenticated;
grant execute on function public.join_workspace(text) to authenticated;
grant execute on function public.is_workspace_member(uuid) to authenticated;
create table if not exists public.yesnis (
 id uuid primary key default gen_random_uuid(),farm_id uuid not null references public.farms(id) on delete restrict,
 season_id uuid,yesni_number integer not null check(yesni_number>0),name text not null,
 start_date date not null,end_date date,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 unique(farm_id,id),unique(farm_id,yesni_number),foreign key(farm_id,season_id) references public.seasons(farm_id,id),
 check(end_date is null or end_date>=start_date));
alter table public.collection_days add column if not exists yesni_id uuid;
alter table public.collection_days add constraint collection_days_yesni_fk foreign key(farm_id,yesni_id) references public.yesnis(farm_id,id);
with legacy as (select farm_id,season_id,min(collection_date) min_date,max(collection_date) max_date,
 row_number() over(partition by farm_id order by min(collection_date)) number from public.collection_days group by farm_id,season_id)
insert into public.yesnis(farm_id,season_id,yesni_number,name,start_date,end_date)
select farm_id,season_id,number,'Historical collections',min_date,max_date from legacy
on conflict(farm_id,yesni_number) do nothing;
update public.collection_days d set yesni_id=y.id from public.yesnis y
where d.farm_id=y.farm_id and d.season_id is not distinct from y.season_id and d.yesni_id is null;
alter table public.yesnis enable row level security;
create policy yesnis_member_access on public.yesnis for all using(public.is_farm_member(farm_id)) with check(public.is_farm_member(farm_id));
create index if not exists yesnis_farm_dates_idx on public.yesnis(farm_id,start_date,end_date);
do $$
declare table_name text;
begin
 foreach table_name in array array['farms','farm_memberships','seasons','labourers','farm_labourers','farm_daily_rates','yesnis','collection_days','collection_entries','payments','payment_allocations','workspaces'] loop
   begin
     execute format('alter publication supabase_realtime add table public.%I',table_name);
   exception when duplicate_object then null;
   end;
 end loop;
end $$;
