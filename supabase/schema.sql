create extension if not exists "pgcrypto";

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  preferred_locale text not null default 'ar' check (preferred_locale in ('ar', 'en')),
  business_name text not null default '',
  logo_url text,
  iban text,
  plan_tier text not null default 'free' check (plan_tier in ('free', 'pro')),
  role text not null default 'user' check (role in ('user', 'marketer', 'support', 'developer', 'owner')),
  subscription_end_date timestamptz,
  monthly_docs_count integer not null default 0 check (monthly_docs_count >= 0),
  usage_month text not null default to_char(now(), 'YYYY-MM'),
  last_seen_announcement_id uuid,
  created_at timestamptz not null default now()
);

alter table public.profiles
  add column if not exists role text not null default 'user';
alter table public.profiles
  add column if not exists preferred_locale text not null default 'ar';
alter table public.profiles drop constraint if exists profiles_preferred_locale_check;
alter table public.profiles
  add constraint profiles_preferred_locale_check
  check (preferred_locale in ('ar', 'en'));
alter table public.profiles
  add column if not exists usage_month text not null default to_char(now(), 'YYYY-MM');
alter table public.profiles
  add column if not exists last_seen_announcement_id uuid;
alter table public.profiles drop constraint if exists profiles_role_check;
update public.profiles
set role = case when role = 'super_admin' then 'owner' else 'user' end
where role not in ('user', 'marketer', 'support', 'developer', 'owner');
alter table public.profiles
  add constraint profiles_role_check
  check (role in ('user', 'marketer', 'support', 'developer', 'owner'));
update public.profiles set role = 'owner' where lower(email) = 'qabdh.app@gmail.com';

create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  phone text not null default '',
  email text not null default '',
  company text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  doc_type text not null check (doc_type in ('quotation', 'receipt', 'invoice')),
  doc_number text not null,
  client_data jsonb not null default '{}'::jsonb,
  items jsonb not null default '[]'::jsonb,
  subtotal numeric(14,2) not null default 0,
  vat_amount numeric(14,2) not null default 0,
  total numeric(14,2) not null default 0,
  currency text not null default 'SAR',
  status text not null default 'draft' check (status in ('draft', 'sent', 'paid')),
  source_document_id uuid references public.documents(id),
  conversion_type text check (conversion_type in ('deposit_receipt', 'final_invoice')),
  created_at timestamptz not null default now()
);
alter table public.documents
  add column if not exists source_document_id uuid references public.documents(id);
alter table public.documents
  add column if not exists conversion_type text;
alter table public.documents drop constraint if exists documents_conversion_type_check;
alter table public.documents
  add constraint documents_conversion_type_check
  check (conversion_type is null or conversion_type in ('deposit_receipt', 'final_invoice'));

create table if not exists public.popular_templates (
  id uuid primary key default gen_random_uuid(),
  category_key text not null unique,
  label_ar text not null,
  label_en text not null,
  prompt_ar text not null,
  prompt_en text not null,
  usage_count integer not null default 0 check (usage_count >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.device_limits (
  id uuid primary key default gen_random_uuid(),
  device_hash text not null,
  ip_hash text not null,
  usage_month text not null,
  export_count integer not null default 0 check (export_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (device_hash, ip_hash, usage_month)
);
alter table public.device_limits
  add column if not exists account_id uuid references auth.users(id) on delete cascade;

create table if not exists public.auth_handoffs (
  request_hash text primary key check (request_hash ~ '^[0-9a-f]{64}$'),
  expected_email_hash text not null check (expected_email_hash ~ '^[0-9a-f]{64}$'),
  ip_hash text not null check (ip_hash ~ '^[0-9a-f]{64}$'),
  encrypted_session text,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists public.auth_email_rate_limits (
  scope text not null check (scope in ('email', 'ip')),
  key_hash text not null check (key_hash ~ '^[0-9a-f]{64}$'),
  window_started_at timestamptz not null default now(),
  request_count integer not null default 0 check (request_count >= 0),
  last_sent_at timestamptz,
  primary key (scope, key_hash)
);

create table if not exists public.auth_link_generations (
  id uuid primary key,
  email_hash text not null check (email_hash ~ '^[0-9a-f]{64}$'),
  active boolean not null default true,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists auth_link_generations_email_idx
  on public.auth_link_generations(email_hash, created_at desc);

create table if not exists public.transactional_email_events (
  event_key text primary key,
  event_type text not null check (event_type in ('welcome', 'pro_upgrade')),
  user_id uuid not null references auth.users(id) on delete cascade,
  recipient text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed')),
  locked_until timestamptz,
  sent_at timestamptz,
  last_error text,
  created_at timestamptz not null default now()
);

alter table public.documents
  add column if not exists document_data jsonb;
alter table public.documents
  add column if not exists guest_draft_key text;
create unique index if not exists documents_user_guest_draft_idx
  on public.documents(user_id, guest_draft_key);

create table if not exists public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references auth.users(id) on delete cascade,
  actor_email text not null,
  actor_role text not null,
  action text not null,
  target_info jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.site_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.promo_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  discount_percent integer not null check (discount_percent between 1 and 100),
  expires_at timestamptz,
  usage_limit integer check (usage_limit is null or usage_limit > 0),
  usage_count integer not null default 0 check (usage_count >= 0),
  provider_discount_id text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  description text not null,
  amount numeric(14,2) not null check (amount > 0),
  currency text not null default 'SAR' check (currency in ('SAR', 'AED', 'KWD', 'QAR', 'BHD', 'OMR', 'USD')),
  category text not null default 'other',
  expense_date date not null default current_date,
  created_at timestamptz not null default now()
);
alter table public.expenses
  add column if not exists currency text not null default 'SAR'
  check (currency in ('SAR', 'AED', 'KWD', 'QAR', 'BHD', 'OMR', 'USD'));

create table if not exists public.document_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  document_id uuid not null references public.documents(id) on delete cascade,
  payment_kind text not null check (payment_kind in ('deposit', 'final')),
  amount numeric(14,2) not null check (amount > 0),
  currency text not null check (currency in ('SAR', 'AED', 'KWD', 'QAR', 'BHD', 'OMR', 'USD')),
  status text not null default 'pending' check (status in ('pending', 'paid')),
  due_date date,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  unique (document_id, payment_kind)
);

create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  version text not null unique check (version ~ '^v[0-9]+(\.[0-9]+){1,2}$'),
  title_ar text not null,
  title_en text not null,
  body_ar text not null,
  body_en text not null,
  status text not null default 'draft' check (status in ('draft', 'published')),
  show_modal boolean not null default false,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.feedbacks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  user_email text not null,
  category text not null check (category in ('idea', 'bug', 'other')),
  message text not null check (char_length(message) between 5 and 3000),
  status text not null default 'new' check (status in ('new', 'in_progress', 'resolved')),
  created_at timestamptz not null default now()
);

create index if not exists documents_user_created_idx on public.documents(user_id, created_at desc);
create index if not exists clients_user_created_idx on public.clients(user_id, created_at desc);
create index if not exists popular_templates_usage_idx on public.popular_templates(usage_count desc);
create index if not exists admin_audit_logs_created_idx on public.admin_audit_logs(created_at desc);
create index if not exists expenses_user_month_idx on public.expenses(user_id, expense_date desc);
create index if not exists document_payments_user_created_idx on public.document_payments(user_id, created_at desc);
create index if not exists document_payments_document_idx on public.document_payments(document_id, payment_kind);
create unique index if not exists documents_user_conversion_idx
  on public.documents(user_id, source_document_id, conversion_type)
  where source_document_id is not null and conversion_type is not null;
create index if not exists announcements_published_idx
  on public.announcements(status, published_at desc);
create index if not exists feedbacks_user_created_idx on public.feedbacks(user_id, created_at desc);
create index if not exists feedbacks_status_created_idx on public.feedbacks(status, created_at desc);
create index if not exists auth_handoffs_ip_expiration_idx on public.auth_handoffs(ip_hash, expires_at);
create index if not exists auth_handoffs_expiration_idx on public.auth_handoffs(expires_at);

alter table public.profiles enable row level security;
alter table public.clients enable row level security;
alter table public.documents enable row level security;
alter table public.popular_templates enable row level security;
alter table public.device_limits enable row level security;
alter table public.admin_audit_logs enable row level security;
alter table public.site_settings enable row level security;
alter table public.promo_codes enable row level security;
alter table public.expenses enable row level security;
alter table public.document_payments enable row level security;
alter table public.announcements enable row level security;
alter table public.feedbacks enable row level security;
alter table public.auth_handoffs enable row level security;
alter table public.auth_email_rate_limits enable row level security;
alter table public.auth_link_generations enable row level security;
alter table public.transactional_email_events enable row level security;

grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update, delete on public.profiles to authenticated;
grant select, update on public.profiles to service_role;
grant select, insert, update, delete on public.clients to authenticated;
grant select, insert, update, delete on public.documents to authenticated;
grant select on public.documents to service_role;
grant select on public.popular_templates to anon, authenticated;
grant select, insert, update, delete on public.popular_templates to service_role;
grant select, insert, update, delete on public.device_limits to service_role;
grant select, insert, update, delete on public.admin_audit_logs to service_role;
grant select, insert, update, delete on public.site_settings to service_role;
grant select on public.site_settings to anon, authenticated;
grant select, insert, update, delete on public.promo_codes to service_role;
grant select, insert, update, delete on public.expenses to authenticated, service_role;
grant select on public.document_payments to authenticated;
grant update (status, paid_at) on public.document_payments to authenticated;
grant select, insert, update, delete on public.document_payments to service_role;
grant select on public.announcements to anon, authenticated;
grant select, insert, update, delete on public.announcements to service_role;
grant select, insert on public.feedbacks to authenticated;
grant select, insert, update, delete on public.feedbacks to service_role;
revoke all on table public.auth_handoffs from anon, authenticated;
grant select, insert, update, delete on public.auth_handoffs to service_role;
revoke all on table public.auth_email_rate_limits from anon, authenticated;
grant select, insert, update, delete on public.auth_email_rate_limits to service_role;
revoke all on table public.auth_link_generations from anon, authenticated;
grant select, insert, update, delete on public.auth_link_generations to service_role;
revoke all on table public.transactional_email_events from anon, authenticated;
grant select, insert, update, delete on public.transactional_email_events to service_role;

drop policy if exists "Users can read own profile" on public.profiles;
create policy "Users can read own profile"
on public.profiles for select
to authenticated
using ((select auth.uid()) = id);

drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile"
on public.profiles for update
to authenticated
using ((select auth.uid()) = id)
with check ((select auth.uid()) = id);

drop policy if exists "Users can insert own profile" on public.profiles;
create policy "Users can insert own profile"
on public.profiles for insert
to authenticated
with check ((select auth.uid()) = id);

drop policy if exists "Users can read own clients" on public.clients;
create policy "Users can read own clients"
on public.clients for select
to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists "Users can manage own clients" on public.clients;
create policy "Users can manage own clients"
on public.clients for all
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

drop policy if exists "Users can read own documents" on public.documents;
create policy "Users can read own documents"
on public.documents for select
to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists "Users can manage own documents" on public.documents;
create policy "Users can manage own documents"
on public.documents for all
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

drop policy if exists "Popular templates are publicly readable" on public.popular_templates;
create policy "Popular templates are publicly readable"
on public.popular_templates for select
to anon, authenticated
using (true);

drop policy if exists "Published site content is publicly readable" on public.site_settings;
create policy "Published site content is publicly readable"
on public.site_settings for select
to anon, authenticated
using (key in ('content', 'pricing', 'promo_banner'));

drop policy if exists "Users can read own expenses" on public.expenses;
create policy "Users can read own expenses"
on public.expenses for select
to authenticated
using (
  (select auth.uid()) = user_id
  and exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and plan_tier = 'pro'
      and (subscription_end_date is null or subscription_end_date > now())
  )
);

drop policy if exists "Pro users can manage own expenses" on public.expenses;
create policy "Pro users can manage own expenses"
on public.expenses for all
to authenticated
using (
  (select auth.uid()) = user_id
  and exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and plan_tier = 'pro'
      and (subscription_end_date is null or subscription_end_date > now())
  )
)
with check (
  (select auth.uid()) = user_id
  and exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and plan_tier = 'pro'
      and (subscription_end_date is null or subscription_end_date > now())
  )
);

drop policy if exists "Users can read own document payments" on public.document_payments;
create policy "Users can read own document payments"
on public.document_payments for select
to authenticated
using (
  (select auth.uid()) = user_id
  and exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and plan_tier = 'pro'
      and (subscription_end_date is null or subscription_end_date > now())
  )
  and exists (
    select 1 from public.documents
    where id = document_id and user_id = (select auth.uid())
  )
);

drop policy if exists "Users can update own document payment status" on public.document_payments;
create policy "Users can update own document payment status"
on public.document_payments for update
to authenticated
using (
  (select auth.uid()) = user_id
  and exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and plan_tier = 'pro'
      and (subscription_end_date is null or subscription_end_date > now())
  )
  and exists (
    select 1 from public.documents
    where id = document_id and user_id = (select auth.uid())
  )
)
with check (
  (select auth.uid()) = user_id
  and exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and plan_tier = 'pro'
      and (subscription_end_date is null or subscription_end_date > now())
  )
  and exists (
    select 1 from public.documents
    where id = document_id and user_id = (select auth.uid())
  )
);

drop policy if exists "Published announcements are readable" on public.announcements;
create policy "Published announcements are readable"
on public.announcements for select
to anon, authenticated
using (status = 'published');

drop policy if exists "Users can read own feedback" on public.feedbacks;
create policy "Users can read own feedback"
on public.feedbacks for select
to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists "Users can submit own feedback" on public.feedbacks;
create policy "Users can submit own feedback"
on public.feedbacks for insert
to authenticated
with check (
  (select auth.uid()) = user_id
  and lower(user_email) = lower(coalesce((select auth.jwt() ->> 'email'), ''))
);

create or replace function public.create_document_payment_schedule(p_document_id uuid)
returns setof public.document_payments
language plpgsql
security definer
set search_path = public
as $$
declare
  document_row public.documents%rowtype;
  deposit_amount numeric(14,2);
begin
  if not exists (
    select 1 from public.profiles
    where id = auth.uid()
      and plan_tier = 'pro'
      and (subscription_end_date is null or subscription_end_date > now())
  ) then
    raise exception 'An active Pro subscription is required';
  end if;

  select * into document_row
  from public.documents
  where id = p_document_id and user_id = auth.uid()
  for update;

  if not found then
    raise exception 'Document not found';
  end if;
  if document_row.doc_type not in ('quotation', 'invoice') or document_row.source_document_id is not null then
    raise exception 'Only original quotations and invoices can be split';
  end if;
  if document_row.status = 'paid' then
    raise exception 'Paid documents cannot be split';
  end if;
  if document_row.total < 0.02 then
    raise exception 'Document total must be at least two currency minor units';
  end if;

  deposit_amount := round(document_row.total * 0.5, 2);

  insert into public.document_payments (user_id, document_id, payment_kind, amount, currency)
  values
    (auth.uid(), p_document_id, 'deposit', deposit_amount, document_row.currency),
    (auth.uid(), p_document_id, 'final', document_row.total - deposit_amount, document_row.currency)
  on conflict (document_id, payment_kind) do nothing;

  return query
  select * from public.document_payments
  where document_id = p_document_id and user_id = auth.uid()
  order by case payment_kind when 'deposit' then 0 else 1 end;
end;
$$;

revoke all on function public.create_document_payment_schedule(uuid) from public, anon;
grant execute on function public.create_document_payment_schedule(uuid) to authenticated;

drop policy if exists "Users can read own profile" on public.profiles;
drop policy if exists "Users can update own profile" on public.profiles;
drop policy if exists "Users can insert own profile" on public.profiles;
create policy "Users can read own profile"
on public.profiles for select
to authenticated
using ((select auth.uid()) = id);

create policy "Users can update own profile"
on public.profiles for update
to authenticated
using ((select auth.uid()) = id)
with check ((select auth.uid()) = id);

create policy "Users can insert own profile"
on public.profiles for insert
to authenticated
with check ((select auth.uid()) = id);

create or replace function public.protect_profile_privileges()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    if tg_op = 'INSERT' then
      if new.role <> 'user' or new.plan_tier <> 'free' or new.subscription_end_date is not null
        or new.monthly_docs_count <> 0 then
        raise exception 'Privileged profile fields can only be assigned by an administrator';
      end if;
    elsif new.role is distinct from old.role or new.plan_tier is distinct from old.plan_tier
      or new.subscription_end_date is distinct from old.subscription_end_date
      or new.monthly_docs_count is distinct from old.monthly_docs_count
      or new.usage_month is distinct from old.usage_month then
      raise exception 'Privileged profile fields can only be changed by an administrator';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_profile_privileges on public.profiles;
create trigger protect_profile_privileges
before insert or update on public.profiles
for each row execute procedure public.protect_profile_privileges();

insert into public.site_settings (key, value)
values
  ('content', '{"ar":{"heroTitle":"سعّر شغلك وأرسل فاتورتك للعميل في 15 ثانية","heroSubtitle":"بدلاً من إرسال الأسعار برسالة نصية عادية؛ صمّم عرض سعر رسمي أو فاتورة بشعارك ورقم الآيبان وأرسلها واتساب بضغطة زر من جوالك.","ctaText":"ابدأ مجاناً"},"en":{"heroTitle":"Price your work and send an invoice in 15 seconds","heroSubtitle":"Create a professional quote or invoice with your branding and payment details, then share it on WhatsApp in one tap.","ctaText":"Start for free"}}'::jsonb),
  ('pricing', '{"monthly":29,"yearly":199,"freeMonthlyExports":3}'::jsonb),
  ('promo_banner', '{"enabled":false,"textAr":"","textEn":""}'::jsonb),
  ('integrations', '{"googleAnalyticsId":"","tiktokPixelId":"","adsenseId":"","headScripts":"","customCss":"","webhookEndpoints":""}'::jsonb),
  ('feature_flags', '{"aiSmartFill":true,"maintenanceMode":false}'::jsonb)
on conflict (key) do nothing;

insert into public.promo_codes (code, discount_percent, is_active)
values ('QABDH30', 30, false)
on conflict (code) do nothing;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email)
  values (new.id, coalesce(new.email, ''))
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$$;

create or replace function public.increment_template_usage(target_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.popular_templates
  set usage_count = usage_count + 1, updated_at = now()
  where id = target_id;
$$;

drop function if exists public.reserve_device_export_limit(text, text, text);
create or replace function public.reserve_device_export_limit(
  p_device_hash text,
  p_ip_hash text,
  p_usage_month text,
  p_user_id uuid default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  current_count integer;
  current_account_id uuid;
begin
  insert into public.device_limits (device_hash, ip_hash, usage_month, export_count)
  values (p_device_hash, p_ip_hash, p_usage_month, 0)
  on conflict (device_hash, ip_hash, usage_month) do nothing;

  select export_count, account_id into current_count, current_account_id
  from public.device_limits
  where device_hash = p_device_hash
    and ip_hash = p_ip_hash
    and usage_month = p_usage_month
  for update;

  if p_user_id is null then
    if current_count >= 1 or current_account_id is not null then
      return false;
    end if;
    update public.device_limits
    set export_count = current_count + 1, updated_at = now()
    where device_hash = p_device_hash and ip_hash = p_ip_hash and usage_month = p_usage_month;
    return true;
  end if;

  if current_account_id is not null and current_account_id <> p_user_id then
    return false;
  end if;

  update public.device_limits
  set account_id = p_user_id, updated_at = now()
  where device_hash = p_device_hash and ip_hash = p_ip_hash and usage_month = p_usage_month;
  return true;
end;
$$;

create or replace function public.reserve_profile_export_slot(
  p_user_id uuid,
  p_usage_month text,
  p_monthly_limit integer
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  updated_count integer;
begin
  update public.profiles
  set monthly_docs_count = case when usage_month = p_usage_month then monthly_docs_count + 1 else 1 end,
      usage_month = p_usage_month
  where id = p_user_id
    and plan_tier = 'free'
    and (subscription_end_date is null or subscription_end_date <= now())
    and (case when usage_month = p_usage_month then monthly_docs_count else 0 end) < p_monthly_limit
  returning monthly_docs_count into updated_count;
  return found;
end;
$$;

create or replace function public.reserve_auth_email_send(
  p_email_hash text,
  p_ip_hash text,
  p_generation_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_email_sent_at timestamptz;
  current_ip_window timestamptz;
  current_ip_count integer;
begin
  if p_email_hash is null or p_email_hash !~ '^[0-9a-f]{64}$'
    or p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{64}$'
    or p_generation_id is null then
    raise exception 'Invalid rate-limit key';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_email_hash), 1);
  perform pg_advisory_xact_lock(hashtext(p_ip_hash), 2);

  select last_sent_at
    into current_email_sent_at
    from public.auth_email_rate_limits
    where scope = 'email' and key_hash = p_email_hash
    for update;

  if current_email_sent_at is not null and current_email_sent_at > now() - interval '60 seconds' then
    return false;
  end if;

  select window_started_at, request_count
    into current_ip_window, current_ip_count
    from public.auth_email_rate_limits
    where scope = 'ip' and key_hash = p_ip_hash
    for update;

  if current_ip_window > now() - interval '1 hour' and current_ip_count >= 30 then
    return false;
  end if;

  insert into public.auth_email_rate_limits as existing_limit (scope, key_hash, window_started_at, request_count, last_sent_at)
  values ('email', p_email_hash, now(), 1, now())
  on conflict (scope, key_hash) do update
    set window_started_at = case
          when existing_limit.window_started_at <= now() - interval '1 hour' then now()
          else existing_limit.window_started_at
        end,
        request_count = case
          when existing_limit.window_started_at <= now() - interval '1 hour' then 1
          else existing_limit.request_count + 1
        end,
        last_sent_at = now();

  insert into public.auth_email_rate_limits as existing_limit (scope, key_hash, window_started_at, request_count, last_sent_at)
  values ('ip', p_ip_hash, now(), 1, now())
  on conflict (scope, key_hash) do update
    set window_started_at = case
          when existing_limit.window_started_at <= now() - interval '1 hour' then now()
          else existing_limit.window_started_at
        end,
        request_count = case
          when existing_limit.window_started_at <= now() - interval '1 hour' then 1
          else existing_limit.request_count + 1
        end,
        last_sent_at = now();

  update public.auth_link_generations
    set active = false
    where email_hash = p_email_hash and active;
  insert into public.auth_link_generations (id, email_hash, active, expires_at)
    values (p_generation_id, p_email_hash, true, now() + interval '5 minutes');

  delete from public.auth_link_generations where expires_at < now() - interval '1 day';
  delete from public.auth_email_rate_limits where last_sent_at < now() - interval '1 day';
  return true;
end;
$$;

create or replace function public.is_auth_link_current(p_generation_id uuid)
returns boolean
language sql
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.auth_link_generations
    where id = p_generation_id and active and expires_at > now()
  );
$$;

create or replace function public.get_auth_email_status(p_email text)
returns text
language sql
stable
security definer
set search_path = pg_temp
as $$
  select case
    when email_confirmed_at is null then 'unconfirmed'
    else 'confirmed'
  end
  from auth.users
  where lower(email) = lower(p_email)
  limit 1;
$$;

create or replace function public.claim_transactional_email_event(
  p_event_key text,
  p_event_type text,
  p_user_id uuid,
  p_recipient text,
  p_payload jsonb default '{}'::jsonb
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  existing_status text;
  existing_lock timestamptz;
begin
  if p_event_key is null or p_event_key = '' or length(p_event_key) > 250
    or p_event_type is null or p_event_type not in ('welcome', 'pro_upgrade')
    or p_user_id is null
    or p_recipient is null or p_recipient = '' then
    raise exception 'Invalid transactional email event';
  end if;

  insert into public.transactional_email_events (
    event_key, event_type, user_id, recipient, payload, status, locked_until
  )
  values (p_event_key, p_event_type, p_user_id, p_recipient, coalesce(p_payload, '{}'::jsonb), 'sending', now() + interval '2 minutes')
  on conflict (event_key) do nothing;
  if found then return true; end if;

  select status, locked_until
    into existing_status, existing_lock
    from public.transactional_email_events
    where event_key = p_event_key
    for update;
  if existing_status = 'sent' or (existing_status = 'sending' and existing_lock > now()) then
    return false;
  end if;

  update public.transactional_email_events
    set status = 'sending',
        locked_until = now() + interval '2 minutes',
        last_error = null
    where event_key = p_event_key;
  return true;
end;
$$;

revoke all on function public.increment_template_usage(uuid) from public, anon, authenticated;
grant execute on function public.increment_template_usage(uuid) to service_role;
revoke all on function public.reserve_device_export_limit(text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.reserve_device_export_limit(text, text, text, uuid) to service_role;
revoke all on function public.reserve_profile_export_slot(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.reserve_profile_export_slot(uuid, text, integer) to service_role;
revoke all on function public.reserve_auth_email_send(text, text, uuid) from public, anon, authenticated;
grant execute on function public.reserve_auth_email_send(text, text, uuid) to service_role;
revoke all on function public.is_auth_link_current(uuid) from public, anon, authenticated;
grant execute on function public.is_auth_link_current(uuid) to service_role;
revoke all on function public.get_auth_email_status(text) from public, anon, authenticated;
grant execute on function public.get_auth_email_status(text) to service_role;
revoke all on function public.claim_transactional_email_event(text, text, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.claim_transactional_email_event(text, text, uuid, text, jsonb) to service_role;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

insert into public.popular_templates (category_key, label_ar, label_en, prompt_ar, prompt_en)
values
  (
    'brand_design',
    'تصميم هوية بصرية',
    'Brand identity design',
    'عرض سعر لمتجر محمد لتصميم هوية بصرية بـ 1500 ريال وتعديلين مجانيين',
    'Quotation for Mohammed Store for a visual identity design at 1500 SAR with two free revisions'
  ),
  (
    'web_dev',
    'تطوير موقع إلكتروني',
    'Website development',
    'عرض سعر لمشروع متجر إلكتروني بتطوير موقع متجاوب بـ 4500 ريال والدفع على مرحلتين',
    'Quotation for an ecommerce website development at 4500 SAR with two-stage payment'
  ),
  (
    'photography',
    'تصوير منتج',
    'Product photography',
    'عرض سعر لتصوير 20 منتجاً بمبلغ 1800 ريال وتسليم الصور خلال 5 أيام',
    'Quotation for product photography of 20 items at 1800 SAR with delivery in 5 days'
  )
on conflict (category_key) do update set
  label_ar = excluded.label_ar,
  label_en = excluded.label_en,
  prompt_ar = excluded.prompt_ar,
  prompt_en = excluded.prompt_en,
  updated_at = now();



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
