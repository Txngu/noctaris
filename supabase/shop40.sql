-- ════════════════════════════════════════════════════════════════
-- shop40 – 2-step login (MFA) for admins, using Supabase Auth's own built-in MFA (TOTP authenticator app, free).
-- Audit S-8, 29 Dec 2026. Non-destructive, safe to run twice.
--
-- How it works
--  • Admins set up an authenticator app in Admin (QR code) – Supabase stores the factor.
--  • While "admin_mfa_required" is OFF (default) nothing changes for anyone.
--  • When it is ON, is_admin() is only true for a session that was confirmed with the 6-digit code (aal2).
--    Every admin policy and admin function uses is_admin(), so the database itself refuses admin actions without
--    the code – opening /admin or calling the API directly does not help.
--  • It can only be switched ON from a session that already used the code (no lock-out by mistake).
--  • Emergency (lost phone, all admins): Supabase dashboard → SQL editor:
--        update public.shop_settings set admin_mfa_required = false;
--    then remove the old factor in Authentication → Users → (user) → MFA factors and set up a new one.
-- ════════════════════════════════════════════════════════════════

alter table public.shop_settings add column if not exists admin_mfa_required boolean not null default false;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from profiles where id = auth.uid()), false)
     and (
       not coalesce((select admin_mfa_required from shop_settings limit 1), false)
       or coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
     );
$$;

-- Switching the requirement ON needs a code-confirmed session (aal2) – otherwise the admin would lock themself out.
create or replace function public.mfa_switch_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.admin_mfa_required and not coalesce(old.admin_mfa_required, false)
     and auth.role() = 'authenticated' and coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' then
    raise exception 'mfa_first' using errcode = 'P0001',
      hint = 'Set up 2-step login and sign in with the 6-digit code first, then switch it on.';
  end if;
  return new;
end $$;
drop trigger if exists mfa_switch_guard on public.shop_settings;
create trigger mfa_switch_guard before update of admin_mfa_required on public.shop_settings
  for each row execute function public.mfa_switch_guard();
