-- Apply rewards credit as a one-time percentage discount at hosted Pro checkout.
create table if not exists public.wallet_checkout_credits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  plan text not null check (plan in ('monthly', 'yearly')),
  plan_price numeric(14,2) not null check (plan_price > 0),
  amount numeric(14,2) not null check (amount > 0),
  discount_basis_points integer not null check (discount_basis_points between 1 and 10000),
  status text not null default 'reserved'
    check (status in ('reserved', 'redeemed', 'released', 'expired')),
  payment_reference text unique,
  expires_at timestamptz not null default now() + interval '2 hours',
  created_at timestamptz not null default now(),
  settled_at timestamptz
);

create unique index if not exists wallet_checkout_credits_one_active_per_user
  on public.wallet_checkout_credits(user_id) where status = 'reserved';
create index if not exists wallet_checkout_credits_expiry_idx
  on public.wallet_checkout_credits(user_id, expires_at) where status = 'reserved';

alter table public.wallet_checkout_credits enable row level security;
revoke all on public.wallet_checkout_credits from public, anon, authenticated, service_role;

create or replace function public.preserve_reserved_wallet_credit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  reserved_amount numeric(14,2);
begin
  if new.wallet_balance < old.wallet_balance then
    select coalesce(sum(amount), 0) into reserved_amount
    from public.wallet_checkout_credits
    where user_id = new.id
      and status = 'reserved'
      and expires_at > now();
    if new.wallet_balance < reserved_amount then
      raise exception 'Wallet balance is reserved for a pending checkout';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_preserve_reserved_wallet_credit on public.profiles;
create trigger profiles_preserve_reserved_wallet_credit
before update of wallet_balance on public.profiles
for each row execute function public.preserve_reserved_wallet_credit();

alter table public.wallet_transactions
  drop constraint if exists wallet_transactions_type_check;
alter table public.wallet_transactions
  drop constraint if exists wallet_transactions_check;
alter table public.wallet_transactions
  drop constraint if exists wallet_transactions_valid_type_check;
alter table public.wallet_transactions
  drop constraint if exists wallet_transactions_valid_payload_check;
alter table public.wallet_transactions
  add constraint wallet_transactions_valid_type_check
  check (type in ('referral_reward', 'admin_credit', 'subscription_redemption', 'subscription_discount'));
alter table public.wallet_transactions
  add constraint wallet_transactions_valid_payload_check
  check (
    (type = 'referral_reward' and amount > 0 and referral_id is not null)
    or (type = 'subscription_redemption' and amount < 0 and referral_id is null)
    or (type = 'subscription_discount' and amount < 0 and referral_id is null)
    or (type = 'admin_credit' and referral_id is null)
  );

create or replace function public.reserve_wallet_credit_for_checkout(
  p_user_id uuid,
  p_plan text,
  p_plan_price numeric
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  profile_row public.profiles%rowtype;
  reservation_id uuid;
  credit_amount numeric(14,2);
  discount_basis_points integer;
begin
  if p_user_id is null or p_plan is null or p_plan not in ('monthly', 'yearly')
    or p_plan_price is null or p_plan_price <= 0 or p_plan_price > 100000 then
    raise exception 'Invalid wallet checkout request';
  end if;

  select * into profile_row
  from public.profiles
  where id = p_user_id
  for update;
  if not found then
    raise exception 'Profile not found';
  end if;

  update public.wallet_checkout_credits
  set status = 'expired'
  where user_id = p_user_id
    and status = 'reserved'
    and expires_at <= now();

  if exists (
    select 1 from public.wallet_checkout_credits
    where user_id = p_user_id and status = 'reserved'
  ) then
    raise exception 'WALLET_CHECKOUT_PENDING';
  end if;

  credit_amount := least(profile_row.wallet_balance, p_plan_price);
  discount_basis_points := floor(credit_amount / p_plan_price * 10000)::integer;
  credit_amount := least(
    credit_amount,
    round(p_plan_price * discount_basis_points / 10000, 2)
  );
  if credit_amount <= 0 then
    return null;
  end if;

  insert into public.wallet_checkout_credits
    (user_id, plan, plan_price, amount, discount_basis_points)
  values
    (p_user_id, p_plan, p_plan_price, credit_amount, discount_basis_points)
  returning id into reservation_id;

  return jsonb_build_object(
    'reservationId', reservation_id,
    'amount', credit_amount,
    'planPrice', p_plan_price,
    'discountBasisPoints', discount_basis_points,
    'expiresAt', now() + interval '2 hours'
  );
end;
$$;

create or replace function public.release_wallet_credit_checkout(
  p_user_id uuid,
  p_reservation_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_user_id is null or p_reservation_id is null then
    raise exception 'Invalid wallet checkout release request';
  end if;

  update public.wallet_checkout_credits
  set status = 'released'
  where id = p_reservation_id
    and user_id = p_user_id
    and status = 'reserved';
  return found;
end;
$$;

create or replace function public.settle_wallet_credit_checkout(
  p_user_id uuid,
  p_reservation_id uuid,
  p_payment_reference text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  profile_row public.profiles%rowtype;
  reservation_row public.wallet_checkout_credits%rowtype;
  other_reserved numeric(14,2);
begin
  if p_user_id is null or p_reservation_id is null
    or p_payment_reference is null
    or length(trim(p_payment_reference)) < 3
    or length(p_payment_reference) > 160 then
    raise exception 'Invalid wallet checkout settlement request';
  end if;

  select * into profile_row
  from public.profiles
  where id = p_user_id
  for update;
  if not found then
    raise exception 'Profile not found';
  end if;

  select * into reservation_row
  from public.wallet_checkout_credits
  where id = p_reservation_id and user_id = p_user_id
  for update;
  if not found then
    raise exception 'Wallet checkout reservation not found';
  end if;
  if reservation_row.status = 'redeemed' then
    return true;
  end if;
  if reservation_row.status not in ('reserved', 'expired') then
    raise exception 'Wallet checkout reservation is not available';
  end if;
  if exists (
    select 1 from public.wallet_checkout_credits
    where payment_reference = p_payment_reference and id <> p_reservation_id
  ) then
    raise exception 'Payment reference was already used';
  end if;

  select coalesce(sum(amount), 0) into other_reserved
  from public.wallet_checkout_credits
  where user_id = p_user_id
    and status = 'reserved'
    and id <> p_reservation_id;
  if profile_row.wallet_balance - other_reserved < reservation_row.amount then
    raise exception 'Reserved wallet credit is no longer available';
  end if;

  update public.wallet_checkout_credits
  set status = 'redeemed',
      payment_reference = p_payment_reference,
      settled_at = now()
  where id = p_reservation_id;

  update public.profiles
  set wallet_balance = wallet_balance - reservation_row.amount
  where id = p_user_id;

  insert into public.wallet_transactions
    (user_id, amount, type, description, payment_reference)
  values
    (p_user_id, -reservation_row.amount, 'subscription_discount',
     'Qabdh Rewards Credit applied to a Pro checkout', p_payment_reference);

  return true;
end;
$$;

revoke all on function public.reserve_wallet_credit_for_checkout(uuid, text, numeric) from public, anon, authenticated;
revoke all on function public.release_wallet_credit_checkout(uuid, uuid) from public, anon, authenticated;
revoke all on function public.settle_wallet_credit_checkout(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.preserve_reserved_wallet_credit() from public, anon, authenticated;
grant execute on function public.reserve_wallet_credit_for_checkout(uuid, text, numeric) to service_role;
grant execute on function public.release_wallet_credit_checkout(uuid, uuid) to service_role;
grant execute on function public.settle_wallet_credit_checkout(uuid, uuid, text) to service_role;
