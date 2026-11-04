-- Conflict timestamps and role-aware access for multi-device offline sync.
alter table public.seasons add column updated_at timestamptz not null default now();
alter table public.farm_labourers add column updated_at timestamptz not null default now();

create function public.touch_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
create trigger farms_touch_updated_at before update on public.farms for each row execute function public.touch_updated_at();
create trigger seasons_touch_updated_at before update on public.seasons for each row execute function public.touch_updated_at();
create trigger labourers_touch_updated_at before update on public.labourers for each row execute function public.touch_updated_at();
create trigger farm_labourers_touch_updated_at before update on public.farm_labourers for each row execute function public.touch_updated_at();
create trigger farm_daily_rates_touch_updated_at before update on public.farm_daily_rates for each row execute function public.touch_updated_at();
create trigger collection_days_touch_updated_at before update on public.collection_days for each row execute function public.touch_updated_at();
create trigger collection_entries_touch_updated_at before update on public.collection_entries for each row execute function public.touch_updated_at();

create function public.guard_collection_earnings() returns trigger language plpgsql as $$
declare paid bigint;
begin
  select coalesce(sum(case when p.reverses_payment_id is null then a.amount_paise else -a.amount_paise end),0) into paid
    from public.payment_allocations a join public.payments p on p.farm_id=a.farm_id and p.id=a.payment_id
    where a.farm_id=new.farm_id and a.collection_entry_id=new.id;
  if new.earnings_paise < paid then
    raise exception 'Collection earnings cannot be reduced below posted payments.';
  end if;
  return new;
end;
$$;
create trigger collection_earnings_guard before update of earnings_paise on public.collection_entries for each row execute function public.guard_collection_earnings();

-- Count all posted amounts, including ones awaiting allocation sync, to prevent concurrent double payment.
create or replace function public.guard_payment_outstanding() returns trigger language plpgsql security definer set search_path = public as $$
declare earnings bigint;
declare posted_net bigint;
begin
  if new.reverses_payment_id is not null then
    if not exists (select 1 from public.payments p where p.farm_id = new.farm_id and p.id = new.reverses_payment_id
      and p.labourer_id = new.labourer_id and p.amount_paise = new.amount_paise and p.reverses_payment_id is null) then
      raise exception 'Payment reversal does not match a valid original payment.';
    end if;
    return new;
  end if;
  perform 1 from public.farm_labourers where farm_id = new.farm_id and labourer_id = new.labourer_id for update;
  select coalesce(sum(e.earnings_paise), 0) into earnings from public.collection_entries e
    where e.farm_id = new.farm_id and e.labourer_id = new.labourer_id;
  select coalesce(sum(case when p.reverses_payment_id is null then p.amount_paise else -p.amount_paise end), 0) into posted_net
    from public.payments p where p.farm_id = new.farm_id and p.labourer_id = new.labourer_id;
  if new.amount_paise > earnings - posted_net then
    raise exception 'Payment exceeds the labourer outstanding earnings.';
  end if;
  return new;
end;
$$;

create or replace function public.guard_payment_allocation() returns trigger language plpgsql security definer set search_path = public as $$
declare payment_amount bigint;
declare payment_reversal uuid;
declare allocated_amount bigint;
declare entry_earnings bigint;
declare entry_paid bigint;
begin
  select amount_paise,reverses_payment_id into payment_amount,payment_reversal from public.payments
    where farm_id=new.farm_id and id=new.payment_id for update;
  select earnings_paise into entry_earnings from public.collection_entries where farm_id=new.farm_id and id=new.collection_entry_id for update;
  if payment_amount is null or entry_earnings is null then raise exception 'Payment allocation target is unavailable.'; end if;
  select coalesce(sum(amount_paise),0) into allocated_amount from public.payment_allocations where farm_id=new.farm_id and payment_id=new.payment_id;
  if allocated_amount+new.amount_paise>payment_amount then raise exception 'Payment allocations cannot exceed the posted payment amount.'; end if;
  if payment_reversal is not null then
    if not exists(select 1 from public.payment_allocations original where original.farm_id=new.farm_id and original.payment_id=payment_reversal
      and original.collection_entry_id=new.collection_entry_id and original.amount_paise=new.amount_paise) then
      raise exception 'Reversal allocations must match the original payment.';
    end if;
  else
    select coalesce(sum(case when p.reverses_payment_id is null then a.amount_paise else -a.amount_paise end),0) into entry_paid
      from public.payment_allocations a join public.payments p on p.farm_id=a.farm_id and p.id=a.payment_id
      where a.farm_id=new.farm_id and a.collection_entry_id=new.collection_entry_id;
    if entry_paid+new.amount_paise>entry_earnings then raise exception 'Payment allocation exceeds collection earnings.'; end if;
  end if;
  return new;
end;
$$;

create or replace function public.is_farm_manager(target_farm uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.farm_memberships where farm_id = target_farm and user_id = auth.uid() and role in ('owner', 'manager'))
$$;

drop policy seasons_member_access on public.seasons;
create policy seasons_member_read on public.seasons for select using (public.is_farm_member(farm_id));
create policy seasons_manager_write on public.seasons for all using (public.is_farm_manager(farm_id)) with check (public.is_farm_manager(farm_id));

drop policy farm_labourers_member_access on public.farm_labourers;
create policy farm_labourers_member_read on public.farm_labourers for select using (public.is_farm_member(farm_id));
create policy farm_labourers_manager_write on public.farm_labourers for all using (public.is_farm_manager(farm_id)) with check (public.is_farm_manager(farm_id));

drop policy farm_daily_rates_member_access on public.farm_daily_rates;
create policy farm_daily_rates_member_read on public.farm_daily_rates for select using (public.is_farm_member(farm_id));
create policy farm_daily_rates_manager_write on public.farm_daily_rates for all using (public.is_farm_manager(farm_id)) with check (public.is_farm_manager(farm_id));

drop policy collection_days_member_access on public.collection_days;
create policy collection_days_member_read on public.collection_days for select using (public.is_farm_member(farm_id));
create policy collection_days_manager_write on public.collection_days for all using (public.is_farm_manager(farm_id)) with check (public.is_farm_manager(farm_id));

drop policy collection_entries_member_access on public.collection_entries;
create policy collection_entries_member_read on public.collection_entries for select using (public.is_farm_member(farm_id));
create policy collection_entries_manager_write on public.collection_entries for all using (public.is_farm_manager(farm_id)) with check (public.is_farm_manager(farm_id));

drop policy payments_member_access on public.payments;
create policy payments_member_read on public.payments for select using (public.is_farm_member(farm_id));
create policy payments_manager_insert on public.payments for insert with check (public.is_farm_manager(farm_id));

drop policy payment_allocations_member_access on public.payment_allocations;
create policy payment_allocations_member_read on public.payment_allocations for select using (public.is_farm_member(farm_id));
create policy payment_allocations_manager_insert on public.payment_allocations for insert with check (public.is_farm_manager(farm_id));

drop policy farms_owner_write on public.farms;
create policy farms_owner_insert on public.farms for insert with check (owner_id = auth.uid());
create policy farms_owner_update on public.farms for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());
