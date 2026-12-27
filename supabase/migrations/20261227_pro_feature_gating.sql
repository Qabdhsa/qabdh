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
