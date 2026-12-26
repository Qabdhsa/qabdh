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

revoke all on function public.get_auth_email_status(text) from public, anon, authenticated;
grant execute on function public.get_auth_email_status(text) to service_role;
