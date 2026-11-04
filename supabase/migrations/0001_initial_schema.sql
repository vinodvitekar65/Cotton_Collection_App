-- Supabase counterpart to the local SQLite model. Apply through Supabase migrations.
create extension if not exists pgcrypto;

create table public.farms (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete restrict,
  name text not null check (length(trim(name)) > 0),
  location text,
  description text,
  default_rate_per_kg_paise bigint not null default 0 check (default_rate_per_kg_paise >= 0),
  is_active boolean not null default true,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.farm_memberships (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references public.farms(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  role text not null check (role in ('owner', 'manager', 'viewer')),
  created_at timestamptz not null default now(),
  unique (farm_id, user_id)
);
create function public.add_farm_owner_membership() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.farm_memberships (farm_id, user_id, role) values (new.id, new.owner_id, 'owner');
  return new;
end;
$$;
create trigger farms_add_owner_membership after insert on public.farms
for each row execute function public.add_farm_owner_membership();
create table public.seasons (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references public.farms(id) on delete restrict,
  name text not null check (length(trim(name)) > 0),
  start_date date not null,
  end_date date not null check (end_date >= start_date),
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  unique (farm_id, id)
);
create table public.labourers (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete restrict,
  full_name text not null check (length(trim(full_name)) > 0),
  mobile_number text,
  joining_date date not null,
  photo_path text,
  notes text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.farm_labourers (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references public.farms(id) on delete restrict,
  labourer_id uuid not null references public.labourers(id) on delete restrict,
  rate_override_paise bigint check (rate_override_paise is null or rate_override_paise >= 0),
  is_active boolean not null default true,
  assigned_at timestamptz not null default now(),
  unique (farm_id, labourer_id),
  unique (farm_id, id)
);
create table public.farm_daily_rates (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references public.farms(id) on delete restrict,
  rate_date date not null,
  rate_per_kg_paise bigint not null check (rate_per_kg_paise >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (farm_id, rate_date)
);
create table public.collection_days (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references public.farms(id) on delete restrict,
  season_id uuid,
  collection_date date not null,
  unassigned_weight_grams bigint not null default 0 check (unassigned_weight_grams >= 0),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (farm_id, collection_date),
  unique (farm_id, id),
  foreign key (farm_id, season_id) references public.seasons(farm_id, id) on delete restrict
);
create table public.collection_entries (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references public.farms(id) on delete restrict,
  collection_day_id uuid not null,
  season_id uuid,
  labourer_id uuid not null,
  weight_grams bigint not null check (weight_grams > 0),
  rate_per_kg_paise bigint not null check (rate_per_kg_paise >= 0),
  earnings_paise bigint not null check (earnings_paise >= 0),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (farm_id, id),
  unique (farm_id, id, labourer_id),
  unique (farm_id, collection_day_id, labourer_id),
  foreign key (farm_id, collection_day_id) references public.collection_days(farm_id, id) on delete restrict,
  foreign key (farm_id, season_id) references public.seasons(farm_id, id) on delete restrict,
  foreign key (farm_id, labourer_id) references public.farm_labourers(farm_id, labourer_id) on delete restrict
);
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references public.farms(id) on delete restrict,
  labourer_id uuid not null,
  payment_date date not null,
  amount_paise bigint not null check (amount_paise > 0),
  method text not null check (method in ('cash', 'upi', 'other')),
  transaction_reference text,
  notes text,
  reverses_payment_id uuid,
  created_at timestamptz not null default now(),
  unique (farm_id, id),
  unique (farm_id, id, labourer_id),
  unique (farm_id, reverses_payment_id),
  unique (farm_id, transaction_reference),
  foreign key (farm_id, labourer_id) references public.farm_labourers(farm_id, labourer_id) on delete restrict,
  foreign key (farm_id, reverses_payment_id) references public.payments(farm_id, id) on delete restrict
);
create function public.prevent_payment_mutation() returns trigger language plpgsql as $$
begin
  raise exception 'Posted payments are immutable; record a reversal instead.';
end;
$$;
create trigger payments_immutable_update before update or delete on public.payments
for each row execute function public.prevent_payment_mutation();
create table public.payment_allocations (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references public.farms(id) on delete restrict,
  payment_id uuid not null,
  collection_entry_id uuid not null,
  labourer_id uuid not null,
  amount_paise bigint not null check (amount_paise > 0),
  created_at timestamptz not null default now(),
  unique (farm_id, id),
  unique (farm_id, payment_id, collection_entry_id),
  foreign key (farm_id, payment_id, labourer_id) references public.payments(farm_id, id, labourer_id) on delete restrict,
  foreign key (farm_id, collection_entry_id, labourer_id) references public.collection_entries(farm_id, id, labourer_id) on delete restrict
);
create function public.prevent_payment_allocation_mutation() returns trigger language plpgsql as $$
begin
  raise exception 'Posted payment allocations are immutable.';
end;
$$;
create trigger payment_allocations_immutable_update before update or delete on public.payment_allocations
for each row execute function public.prevent_payment_allocation_mutation();
create function public.guard_payment_allocation() returns trigger language plpgsql security definer set search_path = public as $$
declare payment_amount bigint;
declare allocated_amount bigint;
begin
  select amount_paise into payment_amount from public.payments where farm_id = new.farm_id and id = new.payment_id;
  select coalesce(sum(amount_paise), 0) into allocated_amount from public.payment_allocations where farm_id = new.farm_id and payment_id = new.payment_id;
  if payment_amount is null or allocated_amount + new.amount_paise > payment_amount then
    raise exception 'Payment allocations cannot exceed the posted payment amount.';
  end if;
  return new;
end;
$$;
create trigger payment_allocation_amount_guard before insert on public.payment_allocations
for each row execute function public.guard_payment_allocation();
create function public.guard_payment_outstanding() returns trigger language plpgsql security definer set search_path = public as $$
declare earnings bigint;
declare paid bigint;
begin
  if new.reverses_payment_id is not null then
    if not exists (select 1 from public.payments p where p.farm_id = new.farm_id and p.id = new.reverses_payment_id
      and p.labourer_id = new.labourer_id and p.amount_paise = new.amount_paise and p.reverses_payment_id is null) then
      raise exception 'Payment reversal does not match a valid original payment.';
    end if;
    return new;
  end if;
  select coalesce(sum(e.earnings_paise), 0) into earnings from public.collection_entries e
    where e.farm_id = new.farm_id and e.labourer_id = new.labourer_id;
  select coalesce(sum(case when p.reverses_payment_id is null then a.amount_paise else -a.amount_paise end), 0) into paid
    from public.payment_allocations a join public.payments p on p.farm_id = a.farm_id and p.id = a.payment_id
    where a.farm_id = new.farm_id and a.labourer_id = new.labourer_id;
  if new.amount_paise > earnings - paid then
    raise exception 'Payment exceeds the labourer outstanding earnings.';
  end if;
  return new;
end;
$$;
create trigger payments_outstanding_guard before insert on public.payments
for each row execute function public.guard_payment_outstanding();
create table public.sync_metadata (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  entity_type text not null,
  entity_id uuid not null,
  farm_id uuid references public.farms(id) on delete restrict,
  operation text not null check (operation in ('upsert', 'delete')),
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'syncing', 'failed')),
  attempts integer not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (entity_type, entity_id, operation)
);

create index farms_owner_idx on public.farms(owner_id) where archived_at is null;
create index seasons_farm_dates_idx on public.seasons(farm_id, start_date, end_date);
create index farm_labourers_farm_idx on public.farm_labourers(farm_id, is_active);
create index collection_days_farm_date_idx on public.collection_days(farm_id, collection_date);
create index collection_entries_labourer_idx on public.collection_entries(farm_id, labourer_id);
create index payments_labourer_date_idx on public.payments(farm_id, labourer_id, payment_date);
create index sync_pending_idx on public.sync_metadata(user_id, status, created_at);

-- Access is granted only through farm membership. Policies are enabled now and finalized with sync/auth.
alter table public.farms enable row level security;
alter table public.farm_memberships enable row level security;
alter table public.seasons enable row level security;
alter table public.labourers enable row level security;
alter table public.farm_labourers enable row level security;
alter table public.farm_daily_rates enable row level security;
alter table public.collection_days enable row level security;
alter table public.collection_entries enable row level security;
alter table public.payments enable row level security;
alter table public.payment_allocations enable row level security;
alter table public.sync_metadata enable row level security;

create policy farms_member_read on public.farms for select using (
  exists (select 1 from public.farm_memberships m where m.farm_id = farms.id and m.user_id = auth.uid())
);
create policy farms_owner_write on public.farms for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy membership_self_read on public.farm_memberships for select using (user_id = auth.uid());

create function public.is_farm_member(target_farm uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.farm_memberships where farm_id = target_farm and user_id = auth.uid())
$$;
create policy seasons_member_access on public.seasons for all using (public.is_farm_member(farm_id)) with check (public.is_farm_member(farm_id));
create policy farm_labourers_member_access on public.farm_labourers for all using (public.is_farm_member(farm_id)) with check (public.is_farm_member(farm_id));
create policy farm_daily_rates_member_access on public.farm_daily_rates for all using (public.is_farm_member(farm_id)) with check (public.is_farm_member(farm_id));
create policy collection_days_member_access on public.collection_days for all using (public.is_farm_member(farm_id)) with check (public.is_farm_member(farm_id));
create policy collection_entries_member_access on public.collection_entries for all using (public.is_farm_member(farm_id)) with check (public.is_farm_member(farm_id));
create policy payments_member_access on public.payments for all using (public.is_farm_member(farm_id)) with check (public.is_farm_member(farm_id));
create policy payment_allocations_member_access on public.payment_allocations for all using (public.is_farm_member(farm_id)) with check (public.is_farm_member(farm_id));
create policy labourers_member_access on public.labourers for all using (
  exists (select 1 from public.farm_labourers fl where fl.labourer_id = labourers.id and public.is_farm_member(fl.farm_id))
) with check (owner_id = auth.uid());
create policy sync_owner_access on public.sync_metadata for all using (user_id = auth.uid()) with check (user_id = auth.uid());
