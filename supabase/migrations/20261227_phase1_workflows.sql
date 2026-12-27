alter table public.profiles
  add column if not exists last_seen_announcement_id uuid;

alter table public.documents
  add column if not exists source_document_id uuid references public.documents(id);
alter table public.documents
  add column if not exists conversion_type text;
alter table public.documents drop constraint if exists documents_conversion_type_check;
alter table public.documents
  add constraint documents_conversion_type_check
  check (conversion_type is null or conversion_type in ('deposit_receipt', 'final_invoice'));

create unique index if not exists documents_user_conversion_idx
  on public.documents(user_id, source_document_id, conversion_type)
  where source_document_id is not null and conversion_type is not null;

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

create index if not exists document_payments_user_created_idx on public.document_payments(user_id, created_at desc);
create index if not exists document_payments_document_idx on public.document_payments(document_id, payment_kind);
create index if not exists announcements_published_idx on public.announcements(status, published_at desc);
create index if not exists feedbacks_user_created_idx on public.feedbacks(user_id, created_at desc);
create index if not exists feedbacks_status_created_idx on public.feedbacks(status, created_at desc);

alter table public.document_payments enable row level security;
alter table public.announcements enable row level security;
alter table public.feedbacks enable row level security;

grant select on public.document_payments to authenticated;
grant update (status, paid_at) on public.document_payments to authenticated;
grant select, insert, update, delete on public.document_payments to service_role;
grant select on public.announcements to anon, authenticated;
grant select, insert, update, delete on public.announcements to service_role;
grant select, insert on public.feedbacks to authenticated;
grant select, insert, update, delete on public.feedbacks to service_role;

drop policy if exists "Users can read own document payments" on public.document_payments;
create policy "Users can read own document payments"
on public.document_payments for select
to authenticated
using (
  (select auth.uid()) = user_id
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
    select 1 from public.documents
    where id = document_id and user_id = (select auth.uid())
  )
)
with check (
  (select auth.uid()) = user_id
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
