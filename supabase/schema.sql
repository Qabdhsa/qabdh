create extension if not exists "pgcrypto";

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  business_name text not null default '',
  logo_url text,
  iban text,
  plan_tier text not null default 'free' check (plan_tier in ('free', 'pro')),
  role text not null default 'user' check (role in ('user', 'marketer', 'support', 'super_admin')),
  subscription_end_date timestamptz,
  monthly_docs_count integer not null default 0 check (monthly_docs_count >= 0),
  usage_month text not null default to_char(now(), 'YYYY-MM'),
  created_at timestamptz not null default now()
);

alter table public.profiles
  add column if not exists role text not null default 'user'
  check (role in ('user', 'marketer', 'support', 'super_admin'));
alter table public.profiles
  add column if not exists usage_month text not null default to_char(now(), 'YYYY-MM');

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
  created_at timestamptz not null default now()
);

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

create table if not exists public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references auth.users(id) on delete cascade,
  actor_email text not null,
  actor_role text not null,
  action text not null,
  target_info jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists documents_user_created_idx on public.documents(user_id, created_at desc);
create index if not exists clients_user_created_idx on public.clients(user_id, created_at desc);
create index if not exists popular_templates_usage_idx on public.popular_templates(usage_count desc);
create index if not exists admin_audit_logs_created_idx on public.admin_audit_logs(created_at desc);

alter table public.profiles enable row level security;
alter table public.clients enable row level security;
alter table public.documents enable row level security;
alter table public.popular_templates enable row level security;
alter table public.device_limits enable row level security;
alter table public.admin_audit_logs enable row level security;

grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, update, delete on public.clients to authenticated;
grant select, insert, update, delete on public.documents to authenticated;
grant select on public.popular_templates to anon, authenticated;
grant select, insert, update, delete on public.popular_templates to service_role;
grant select, insert, update, delete on public.device_limits to service_role;
grant select, insert, update, delete on public.admin_audit_logs to service_role;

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

create or replace function public.reserve_device_export_limit(
  p_device_hash text,
  p_ip_hash text,
  p_usage_month text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  current_count integer;
begin
  insert into public.device_limits (device_hash, ip_hash, usage_month, export_count)
  values (p_device_hash, p_ip_hash, p_usage_month, 0)
  on conflict (device_hash, ip_hash, usage_month) do nothing;

  select export_count into current_count
  from public.device_limits
  where device_hash = p_device_hash
    and ip_hash = p_ip_hash
    and usage_month = p_usage_month
  for update;

  if current_count >= 1 then
    return false;
  end if;

  update public.device_limits
  set export_count = current_count + 1, updated_at = now()
  where device_hash = p_device_hash
    and ip_hash = p_ip_hash
    and usage_month = p_usage_month;
  return true;
end;
$$;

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

