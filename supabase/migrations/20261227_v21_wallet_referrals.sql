-- Qabdh v2.1 wallet, referral, promo redemption, and draft release schema.
alter table public.profiles
  add column if not exists referral_code text,
  add column if not exists referred_by uuid references public.profiles(id) on delete set null,
  add column if not exists wallet_balance numeric(14,2) not null default 0;
alter table public.profiles drop constraint if exists profiles_wallet_balance_check;
alter table public.profiles
  add constraint profiles_wallet_balance_check check (wallet_balance >= 0);

alter table public.profiles
  alter column referral_code set default upper(encode(gen_random_bytes(6), 'hex'));
update public.profiles
set referral_code = upper(encode(gen_random_bytes(6), 'hex'))
where referral_code is null or btrim(referral_code) = '';
alter table public.profiles alter column referral_code set not null;
create unique index if not exists profiles_referral_code_uidx on public.profiles(referral_code);
create index if not exists profiles_referred_by_idx on public.profiles(referred_by);

alter table public.promo_codes
  add column if not exists promo_type text not null default 'discount',
  add column if not exists trial_days integer,
  add column if not exists max_uses integer check (max_uses is null or max_uses > 0);
update public.promo_codes
set max_uses = usage_limit
where max_uses is null and usage_limit is not null;
alter table public.promo_codes alter column discount_percent drop not null;
alter table public.promo_codes drop constraint if exists promo_codes_discount_percent_check;
alter table public.promo_codes drop constraint if exists promo_codes_promo_type_check;
alter table public.promo_codes drop constraint if exists promo_codes_type_payload_check;
alter table public.promo_codes
  add constraint promo_codes_promo_type_check check (promo_type in ('discount', 'trial'));
alter table public.promo_codes
  add constraint promo_codes_type_payload_check check (
    (promo_type = 'discount' and discount_percent between 1 and 100 and trial_days is null)
    or
    (promo_type = 'trial' and discount_percent is null and trial_days between 1 and 3650 and provider_discount_id is null)
  );

create table if not exists public.referrals (
  id uuid primary key default gen_random_uuid(),
  referrer_id uuid not null references public.profiles(id) on delete cascade,
  referred_user_id uuid not null unique references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'rewarded')),
  reward_amount numeric(14,2) not null default 0 check (reward_amount >= 0),
  created_at timestamptz not null default now(),
  rewarded_at timestamptz,
  unique (referrer_id, referred_user_id),
  check (referrer_id <> referred_user_id)
);

create table if not exists public.wallet_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount numeric(14,2) not null check (amount <> 0),
  type text not null check (type in ('referral_reward', 'admin_credit', 'subscription_redemption')),
  description text not null,
  referral_id uuid unique references public.referrals(id) on delete restrict,
  payment_reference text unique,
  idempotency_key uuid,
  created_at timestamptz not null default now(),
  unique (user_id, idempotency_key),
  check (
    (type = 'referral_reward' and amount > 0 and referral_id is not null)
    or (type = 'subscription_redemption' and amount < 0 and referral_id is null)
    or (type = 'admin_credit' and referral_id is null)
  )
);

create table if not exists public.promo_redemptions (
  id uuid primary key default gen_random_uuid(),
  promo_code_id uuid not null references public.promo_codes(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null check (status in ('reserved', 'redeemed', 'released')),
  reserved_until timestamptz,
  created_at timestamptz not null default now(),
  redeemed_at timestamptz,
  unique (promo_code_id, user_id)
);
create index if not exists referrals_referrer_created_idx
  on public.referrals(referrer_id, created_at desc);
create index if not exists wallet_transactions_user_created_idx
  on public.wallet_transactions(user_id, created_at desc);
create index if not exists promo_redemptions_active_idx
  on public.promo_redemptions(promo_code_id, status, reserved_until);

alter table public.referrals enable row level security;
alter table public.wallet_transactions enable row level security;
alter table public.promo_redemptions enable row level security;

drop policy if exists "Users can read own referrals" on public.referrals;
create policy "Users can read own referrals"
on public.referrals for select to authenticated
using ((select auth.uid()) = referrer_id or (select auth.uid()) = referred_user_id);

drop policy if exists "Users can read own wallet transactions" on public.wallet_transactions;
create policy "Users can read own wallet transactions"
on public.wallet_transactions for select to authenticated
using ((select auth.uid()) = user_id);

revoke all on public.referrals, public.wallet_transactions, public.promo_redemptions from anon, authenticated, service_role;
grant select on public.referrals, public.wallet_transactions to authenticated;
grant select on public.referrals, public.wallet_transactions, public.promo_redemptions to service_role;

drop policy if exists "Users can update own profile" on public.profiles;
drop policy if exists "Users can insert own profile" on public.profiles;
drop policy if exists "Users can update own announcement state" on public.profiles;
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (last_seen_announcement_id) on public.profiles to authenticated;
create policy "Users can update own announcement state"
on public.profiles for update to authenticated
using ((select auth.uid()) = id)
with check ((select auth.uid()) = id);

create or replace function public.register_referral(p_user_id uuid, p_code text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  referrer uuid;
  referral_id uuid;
begin
  if p_user_id is null or p_code is null or length(trim(p_code)) > 32 then
    return false;
  end if;

  select id into referrer
  from public.profiles
  where referral_code = upper(trim(p_code));
  if not found or referrer = p_user_id then
    return false;
  end if;

  insert into public.referrals (referrer_id, referred_user_id)
  values (referrer, p_user_id)
  on conflict (referred_user_id) do nothing
  returning id into referral_id;

  if referral_id is null then
    return false;
  end if;

  update public.profiles
  set referred_by = referrer
  where id = p_user_id and referred_by is null;
  return true;
end;
$$;

create or replace function public.reward_referral_on_paid_activation(
  p_referred_user_id uuid,
  p_payment_reference text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  referral_row public.referrals%rowtype;
  reward numeric(14,2);
  configured_reward text;
begin
  if p_referred_user_id is null or p_payment_reference is null
    or length(trim(p_payment_reference)) < 3 or length(p_payment_reference) > 160 then
    raise exception 'Invalid paid activation reference';
  end if;

  select value ->> 'rewardSar' into configured_reward
  from public.site_settings where key = 'referral_settings';
  if configured_reward ~ '^[0-9]+([.][0-9]{1,2})?$' then
    reward := configured_reward::numeric;
  else
    reward := 10;
  end if;
  if reward <= 0 or reward > 10000 then
    raise exception 'Configured referral reward is outside the allowed range';
  end if;

  select * into referral_row
  from public.referrals
  where referred_user_id = p_referred_user_id and status = 'pending'
  for update;
  if not found then
    return false;
  end if;
  if exists (
    select 1 from public.wallet_transactions
    where referral_id = referral_row.id or payment_reference = p_payment_reference
  ) then
    return false;
  end if;

  update public.profiles
  set wallet_balance = wallet_balance + reward
  where id = referral_row.referrer_id;
  if not found then
    raise exception 'Referral owner profile is missing';
  end if;

  insert into public.wallet_transactions
    (user_id, amount, type, description, referral_id, payment_reference)
  values
    (referral_row.referrer_id, reward, 'referral_reward', 'Paid subscription referral reward', referral_row.id, p_payment_reference);

  update public.referrals
  set status = 'rewarded', reward_amount = reward, rewarded_at = now()
  where id = referral_row.id;
  return true;
end;
$$;

create or replace function public.redeem_wallet_for_pro(
  p_user_id uuid,
  p_idempotency_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  profile_row public.profiles%rowtype;
  monthly_price numeric(14,2);
  pricing_monthly text;
  new_end timestamptz;
  previous_transaction public.wallet_transactions%rowtype;
begin
  if p_user_id is null or p_idempotency_key is null then
    raise exception 'Invalid wallet redemption request';
  end if;

  select * into previous_transaction
  from public.wallet_transactions
  where user_id = p_user_id and idempotency_key = p_idempotency_key;
  if found then
    if previous_transaction.type <> 'subscription_redemption' then
      raise exception 'Idempotency key is already used for a different wallet action';
    end if;
    select * into profile_row from public.profiles where id = p_user_id;
    return jsonb_build_object(
      'success', true, 'alreadyProcessed', true,
      'walletBalance', profile_row.wallet_balance,
      'subscriptionEndDate', profile_row.subscription_end_date
    );
  end if;

  select * into profile_row from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'Profile not found';
  end if;
  if profile_row.plan_tier = 'pro' and profile_row.subscription_end_date is null then
    raise exception 'Lifetime Pro does not require renewal';
  end if;

  select value ->> 'monthly' into pricing_monthly
  from public.site_settings where key = 'pricing';
  if pricing_monthly ~ '^[0-9]+([.][0-9]{1,2})?$' then
    monthly_price := pricing_monthly::numeric;
  else
    monthly_price := 29;
  end if;
  if monthly_price <= 0 or monthly_price > 100000 then
    raise exception 'Monthly Pro price is invalid';
  end if;
  if profile_row.wallet_balance < monthly_price then
    raise exception 'Insufficient wallet balance';
  end if;

  new_end := greatest(now(), coalesce(profile_row.subscription_end_date, now())) + interval '1 month';
  update public.profiles
  set plan_tier = 'pro',
      subscription_end_date = new_end,
      wallet_balance = wallet_balance - monthly_price
  where id = p_user_id;

  insert into public.wallet_transactions
    (user_id, amount, type, description, idempotency_key)
  values
    (p_user_id, -monthly_price, 'subscription_redemption', 'Redeemed Qabdh Rewards Credit for one month of Pro', p_idempotency_key);

  return jsonb_build_object(
    'success', true, 'alreadyProcessed', false,
    'walletBalance', profile_row.wallet_balance - monthly_price,
    'subscriptionEndDate', new_end
  );
end;
$$;

create or replace function public.adjust_wallet_balance(
  p_user_id uuid,
  p_amount numeric,
  p_description text,
  p_idempotency_key uuid
)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  current_balance numeric(14,2);
  new_balance numeric(14,2);
  previous_transaction public.wallet_transactions%rowtype;
begin
  if p_user_id is null or p_idempotency_key is null
    or p_amount is null or p_amount = 0 or abs(p_amount) > 100000
    or p_description is null or length(trim(p_description)) < 3
    or length(p_description) > 240 then
    raise exception 'Invalid wallet adjustment';
  end if;

  select wallet_balance into current_balance
  from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'Profile not found';
  end if;

  select * into previous_transaction
  from public.wallet_transactions
  where user_id = p_user_id and idempotency_key = p_idempotency_key;
  if found then
    if previous_transaction.type <> 'admin_credit'
      or previous_transaction.amount <> p_amount
      or previous_transaction.description <> trim(p_description) then
      raise exception 'Idempotency key is already used for a different wallet action';
    end if;
    return current_balance;
  end if;

  new_balance := current_balance + p_amount;
  if new_balance < 0 then
    raise exception 'Wallet balance cannot be negative';
  end if;
  update public.profiles set wallet_balance = new_balance where id = p_user_id;
  insert into public.wallet_transactions
    (user_id, amount, type, description, idempotency_key)
  values
    (p_user_id, p_amount, 'admin_credit', trim(p_description), p_idempotency_key);
  return new_balance;
end;
$$;

create or replace function public.reserve_discount_promo(
  p_code text,
  p_user_id uuid
)
returns table(promo_id uuid, discount_percent integer, provider_discount_id text)
language plpgsql
security definer
set search_path = public
as $$
declare
  promo public.promo_codes%rowtype;
  redemption public.promo_redemptions%rowtype;
  active_reservations integer;
begin
  if p_user_id is null or p_code is null then
    raise exception 'Invalid promo reservation';
  end if;
  select * into promo from public.promo_codes
  where code = upper(trim(p_code)) for update;
  if not found or not promo.is_active or promo.promo_type <> 'discount'
    or (promo.expires_at is not null and promo.expires_at <= now())
    or promo.provider_discount_id is null then
    raise exception 'PROMO_INVALID';
  end if;

  select * into redemption from public.promo_redemptions
  where promo_code_id = promo.id and user_id = p_user_id for update;
  if found and redemption.status = 'redeemed' then
    raise exception 'PROMO_ALREADY_REDEEMED';
  end if;
  if found and redemption.status = 'reserved' and redemption.reserved_until > now() then
    return query select promo.id, promo.discount_percent, promo.provider_discount_id;
    return;
  end if;

  select count(*) into active_reservations
  from public.promo_redemptions
  where promo_code_id = promo.id and status = 'reserved'
    and reserved_until > now() and user_id <> p_user_id;
  if coalesce(promo.max_uses, promo.usage_limit) is not null
    and promo.usage_count + active_reservations >= coalesce(promo.max_uses, promo.usage_limit) then
    raise exception 'PROMO_EXHAUSTED';
  end if;

  insert into public.promo_redemptions (promo_code_id, user_id, status, reserved_until)
  values (promo.id, p_user_id, 'reserved', now() + interval '2 hours')
  on conflict (promo_code_id, user_id) do update
  set status = 'reserved', reserved_until = now() + interval '2 hours', redeemed_at = null;
  return query select promo.id, promo.discount_percent, promo.provider_discount_id;
end;
$$;

create or replace function public.release_discount_promo(
  p_promo_id uuid,
  p_user_id uuid
)
returns void
language sql
security definer
set search_path = public
as $$
  update public.promo_redemptions
  set status = 'released', reserved_until = null
  where promo_code_id = p_promo_id and user_id = p_user_id and status = 'reserved';
$$;

create or replace function public.complete_discount_promo(
  p_promo_id uuid,
  p_user_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  redeemed uuid;
begin
  update public.promo_redemptions
  set status = 'redeemed', redeemed_at = now(), reserved_until = null
  where promo_code_id = p_promo_id and user_id = p_user_id and status = 'reserved'
  returning id into redeemed;
  if redeemed is null then
    return false;
  end if;
  update public.promo_codes set usage_count = usage_count + 1 where id = p_promo_id;
  return true;
end;
$$;

create or replace function public.redeem_trial_promo(
  p_code text,
  p_user_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  promo public.promo_codes%rowtype;
  profile_row public.profiles%rowtype;
  new_end timestamptz;
  used_count integer;
  redeemed uuid;
begin
  if p_user_id is null or p_code is null then
    raise exception 'PROMO_INVALID';
  end if;
  select * into promo from public.promo_codes
  where code = upper(trim(p_code)) for update;
  if not found or not promo.is_active or promo.promo_type <> 'trial'
    or promo.trial_days is null
    or (promo.expires_at is not null and promo.expires_at <= now()) then
    raise exception 'PROMO_INVALID';
  end if;

  select * into profile_row from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'PROFILE_NOT_FOUND';
  end if;
  if profile_row.plan_tier = 'pro' and profile_row.subscription_end_date is null then
    raise exception 'LIFETIME_PRO_ACTIVE';
  end if;
  if exists (
    select 1 from public.promo_redemptions
    where promo_code_id = promo.id and user_id = p_user_id and status = 'redeemed'
  ) then
    raise exception 'PROMO_ALREADY_REDEEMED';
  end if;
  select count(*) into used_count
  from public.promo_redemptions
  where promo_code_id = promo.id and status = 'reserved'
    and reserved_until > now();
  if coalesce(promo.max_uses, promo.usage_limit) is not null
    and promo.usage_count + used_count >= coalesce(promo.max_uses, promo.usage_limit) then
    raise exception 'PROMO_EXHAUSTED';
  end if;

  insert into public.promo_redemptions
    (promo_code_id, user_id, status, reserved_until, redeemed_at)
  values (promo.id, p_user_id, 'redeemed', null, now())
  on conflict (promo_code_id, user_id) do update
  set status = 'redeemed', reserved_until = null, redeemed_at = now()
  returning id into redeemed;

  update public.promo_codes set usage_count = usage_count + 1 where id = promo.id;
  new_end := greatest(now(), coalesce(profile_row.subscription_end_date, now()))
    + make_interval(days => promo.trial_days);
  update public.profiles
  set plan_tier = 'pro', subscription_end_date = new_end
  where id = p_user_id;

  return jsonb_build_object(
    'success', true, 'trialDays', promo.trial_days,
    'subscriptionEndDate', new_end
  );
end;
$$;

revoke all on function public.register_referral(uuid, text) from public, anon, authenticated;
revoke all on function public.reward_referral_on_paid_activation(uuid, text) from public, anon, authenticated;
revoke all on function public.redeem_wallet_for_pro(uuid, uuid) from public, anon, authenticated;
revoke all on function public.adjust_wallet_balance(uuid, numeric, text, uuid) from public, anon, authenticated;
revoke all on function public.reserve_discount_promo(text, uuid) from public, anon, authenticated;
revoke all on function public.release_discount_promo(uuid, uuid) from public, anon, authenticated;
revoke all on function public.complete_discount_promo(uuid, uuid) from public, anon, authenticated;
revoke all on function public.redeem_trial_promo(text, uuid) from public, anon, authenticated;
grant execute on function public.register_referral(uuid, text) to service_role;
grant execute on function public.reward_referral_on_paid_activation(uuid, text) to service_role;
grant execute on function public.redeem_wallet_for_pro(uuid, uuid) to service_role;
grant execute on function public.adjust_wallet_balance(uuid, numeric, text, uuid) to service_role;
grant execute on function public.reserve_discount_promo(text, uuid) to service_role;
grant execute on function public.release_discount_promo(uuid, uuid) to service_role;
grant execute on function public.complete_discount_promo(uuid, uuid) to service_role;
grant execute on function public.redeem_trial_promo(text, uuid) to service_role;

insert into public.site_settings (key, value)
values ('referral_settings', '{"rewardSar":10}'::jsonb)
on conflict (key) do nothing;

insert into public.announcements
  (version, title_ar, title_en, body_ar, body_en, status, show_modal, published_at)
values
  (
    'v2.1',
    'مزايا Pro الجديدة: من التسعير إلى التحصيل',
    'New Pro tools: from pricing to payment',
    'مع Pro، يمكنك إدارة عملك من تقدير السعر حتى تحصيل آخر دفعة:

• تسعير أذكى: اقتراحات لثلاثة مستويات سعرية، مع تقدير ساعات العمل والتكاليف والتنبيه إلى المصاريف المحتملة. كما يساعدك الذكاء الاصطناعي على تحسين صياغة الشروط قبل إرسالها.
• رؤية أوضح: يحلل مستشار قَـبْـض الذكي ملخص الإيرادات المحصّلة والدفعات المستحقة ومصروفات الشهر، ثم يقدم ثلاث توصيات عملية. يعتمد التحليل على أرقام إجمالية دون أسماء العملاء.
• تحصيل أسهل: قسّم المستحقات إلى عربون ودفعة نهائية، وتابع حالة كل دفعة. حوّل عرض السعر إلى إيصال عربون أو فاتورة نهائية، وجهّز تذكيراً مهذباً للعميل عبر واتساب.
• مكافآت الإحالة: شارك رابطك، وعند إتمام صديقك أول اشتراك Pro مدفوع تحصل على رصيد مكافآت يُستخدم لتجديد Pro داخل قَـبْـض.
• تواصل مباشر: أرسل اقتراحاً أو بلّغ عن مشكلة من لوحة التحكم، وارجع إلى سجل «ما الجديد؟» لمراجعة التحديثات في أي وقت.',
    'With Pro, manage your work from the first estimate through final payment:

• Smarter pricing: get AI-assisted suggestions for three pricing tiers, estimated hours and costs, and reminders about potential hidden expenses. Use AI to refine your terms before sending.
• Clearer insights: the Qabdh Advisor reviews summarized collected revenue, pending payments, and this month’s expenses, then gives three practical recommendations. It uses totals, not client names.
• Easier collections: split an amount into a deposit and final payment, track each status, convert a quotation into a deposit receipt or final invoice, and prepare a polite WhatsApp reminder.
• Referral rewards: share your link; when a friend completes their first paid Pro subscription, earn rewards credit toward a Pro renewal on Qabdh.
• Your feedback matters: send an idea or report an issue from your dashboard, and revisit the update history whenever you like.',
    'draft',
    false,
    null
  )
on conflict (version) do nothing;
