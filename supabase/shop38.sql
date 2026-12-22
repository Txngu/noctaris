-- ════════════════════════════════════════════════════════════════
-- shop38 – Name and addresses in the customer account (owner, 22 Dec 2026)
-- Sign-up now asks for first/last name, phone (optional), shipping address and – if different – billing address.
-- They are saved in the profile and fill the checkout form. Non-destructive and safe to run twice.
-- ════════════════════════════════════════════════════════════════

alter table public.profiles add column if not exists first_name text;
alter table public.profiles add column if not exists last_name text;
alter table public.profiles add column if not exists phone text;
alter table public.profiles add column if not exists shipping_address jsonb;
alter table public.profiles add column if not exists billing_address jsonb; -- null = same as the shipping address

-- Keep only the known address fields, trimmed and with sane lengths (input comes from the browser).
create or replace function public.clean_address(a jsonb) returns jsonb
language sql immutable set search_path = public as $$
  select case when a is null or jsonb_typeof(a) <> 'object' then null else nullif(jsonb_strip_nulls(jsonb_build_object(
    'first_name', nullif(left(btrim(a->>'first_name'), 80), ''),
    'last_name',  nullif(left(btrim(a->>'last_name'), 80), ''),
    'company',    nullif(left(btrim(a->>'company'), 120), ''),
    'vat_id',     nullif(left(btrim(a->>'vat_id'), 30), ''),
    'street',     nullif(left(btrim(a->>'street'), 120), ''),
    'extra',      nullif(left(btrim(a->>'extra'), 120), ''),
    'zip',        nullif(left(btrim(a->>'zip'), 12), ''),
    'city',       nullif(left(btrim(a->>'city'), 80), ''),
    'country',    nullif(upper(left(btrim(a->>'country'), 2)), ''),
    'phone',      nullif(left(btrim(a->>'phone'), 40), '')
  )), '{}'::jsonb) end;
$$;
revoke all on function public.clean_address(jsonb) from public;
grant execute on function public.clean_address(jsonb) to authenticated, service_role;

-- New accounts: copy what the sign-up form sent (user metadata) into the profile.
-- With e-mail confirmation on, the browser has no session yet at sign-up, so this trigger is the only safe place.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  fn text := nullif(left(btrim(m->>'first_name'), 80), '');
  ln text := nullif(left(btrim(m->>'last_name'), 80), '');
begin
  insert into profiles (id, full_name, first_name, last_name, phone, shipping_address, billing_address)
  values (
    new.id,
    coalesce(nullif(btrim(m->>'full_name'), ''), nullif(btrim(concat_ws(' ', fn, ln)), '')),
    fn, ln,
    nullif(left(btrim(m->>'phone'), 40), ''),
    public.clean_address(m->'shipping_address'),
    public.clean_address(m->'billing_address')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- Customers may change their own name / phone / addresses (policy "edit profile" already limits rows to their own
-- and keeps is_admin unchanged). Clean every address that is written.
create or replace function public.profiles_clean_addresses() returns trigger
language plpgsql set search_path = public as $$
begin
  new.shipping_address := public.clean_address(new.shipping_address);
  new.billing_address := public.clean_address(new.billing_address);
  new.first_name := nullif(left(btrim(new.first_name), 80), '');
  new.last_name := nullif(left(btrim(new.last_name), 80), '');
  new.phone := nullif(left(btrim(new.phone), 40), '');
  return new;
end;
$$;
drop trigger if exists profiles_clean_addresses on public.profiles;
create trigger profiles_clean_addresses before insert or update of shipping_address, billing_address, first_name, last_name, phone
  on public.profiles for each row execute function public.profiles_clean_addresses();
