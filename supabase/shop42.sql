-- ════════════════════════════════════════════════════════════════
-- shop42 – Customer data retention (owner, 29 Dec 2026, rules from the lawyer's table)
--   • Customers can delete their own account (edge function delete-account). Deleting the login removes
--     profile, binders, collection, wanted cards, wishlist, cart, restock alerts and reviews (existing
--     "on delete cascade"). Orders and invoices stay 10 years (Code de commerce art. 16) – only the link
--     to the account is removed (existing "on delete set null"); support tickets likewise.
--   • Nightly cleanup (edge function retention + GitHub Action retention.yml), OFF until an admin switches
--     it on in Admin → Data cleanup:
--       carts without order ........ 90 days after the last change (owner: 3 months)
--       wishlist / wanted cards .... 12 months after the last activity (change or sign-in)
--       unconfirmed sign-ups ....... 30 days after sign-up
--       inactive accounts .......... 2 years after the last sign-in: warning e-mail first, deleted 30 days
--                                    later if the customer still did not sign in (no e-mail = no deletion)
--     Admin accounts are never cleaned up automatically. Orders are never deleted.
--   Non-destructive itself (deletes nothing when run), can be run twice.
-- ════════════════════════════════════════════════════════════════

alter table public.shop_settings add column if not exists retention_enabled boolean not null default false;
alter table public.profiles add column if not exists inactive_warned_at timestamptz;

-- What the cleanup did (counts only – no names or e-mails)
create table if not exists public.retention_log (
  id bigint generated always as identity primary key,
  ran_at timestamptz not null default now(),
  kind text not null,               -- 'cleanup' | 'account_deleted' | 'preview'
  counts jsonb not null default '{}'
);
alter table public.retention_log enable row level security;
revoke all on public.retention_log from anon, authenticated;
grant select on public.retention_log to authenticated;
drop policy if exists "admin retention log" on public.retention_log;
create policy "admin retention log" on public.retention_log for select using ((select public.is_admin()));
create index if not exists retention_log_ran_at on public.retention_log (ran_at desc);

-- The rules in one place: which rows / accounts are due (used by the preview and by the cleanup)
create or replace function public.retention_due() returns json
language sql stable security definer set search_path = public, auth as $$
  with admins as (select id from profiles where is_admin),
  carts as (
    select user_id from cart_items group by user_id having max(updated_at) < now() - interval '90 days'),
  activity as (   -- last wishlist activity per account: newest wish or the last sign-in, whichever is later
    select u.id, greatest(coalesce(u.last_sign_in_at, u.created_at),
      (select max(created_at) from wishlist w where w.user_id = u.id),
      (select max(created_at) from collection_wants c where c.user_id = u.id)) as at
    from auth.users u
    where exists (select 1 from wishlist w where w.user_id = u.id) or exists (select 1 from collection_wants c where c.user_id = u.id)),
  wishes as (select id from activity where at < now() - interval '12 months'),
  unconfirmed as (
    select id from auth.users where email_confirmed_at is null and created_at < now() - interval '30 days'
      and id not in (select id from admins)),
  last_seen as (
    select u.id, u.email, coalesce(u.last_sign_in_at, u.created_at) as seen, p.inactive_warned_at as warned, coalesce(p.lang, 'de') as lang
    from auth.users u left join profiles p on p.id = u.id
    where u.email_confirmed_at is not null and u.id not in (select id from admins)),
  -- warn after 23 months without sign-in (once); delete 30 days after the warning if still no sign-in
  to_warn as (select id, email, lang from last_seen where seen < now() - interval '23 months' and (warned is null or warned < seen)),
  to_delete as (select id from last_seen where seen < now() - interval '2 years' and warned is not null and warned > seen
                and warned < now() - interval '30 days')
  select json_build_object(
    'carts', (select count(*) from carts),
    'cart_rows', (select count(*) from cart_items where user_id in (select user_id from carts)),
    'wishlists', (select count(*) from wishes),
    'unconfirmed', coalesce((select json_agg(id) from unconfirmed), '[]'),
    'warn', coalesce((select json_agg(json_build_object('id', id, 'email', email, 'lang', lang)) from to_warn), '[]'),
    'inactive', coalesce((select json_agg(id) from to_delete), '[]'));
$$;
revoke all on function public.retention_due() from public, anon, authenticated;
grant execute on function public.retention_due() to service_role;

-- Admin → Data cleanup: how many would be cleaned up now (no e-mails, no ids)
create or replace function public.retention_preview() returns json
language plpgsql stable security definer set search_path = public as $$
declare d json;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  d := public.retention_due();
  return json_build_object(
    'enabled', (select retention_enabled from shop_settings where id = 1),
    'carts', d->'carts', 'wishlists', d->'wishlists',
    'unconfirmed', json_array_length(d->'unconfirmed'), 'warn', json_array_length(d->'warn'), 'inactive', json_array_length(d->'inactive'));
end $$;
revoke all on function public.retention_preview() from public, anon;
grant execute on function public.retention_preview() to authenticated;

-- The nightly job (service role only): deletes carts and wishlists in the database and returns the accounts
-- the edge function must warn or delete (accounts are deleted through Supabase Auth, not here).
create or replace function public.retention_cleanup() returns json
language plpgsql security definer set search_path = public as $$
declare d json; nc int := 0; nw int := 0; nwc int := 0;
begin
  if not coalesce((select retention_enabled from shop_settings where id = 1), false) then
    return json_build_object('enabled', false);
  end if;
  d := public.retention_due();
  delete from cart_items where user_id in (select user_id from cart_items group by user_id having max(updated_at) < now() - interval '90 days');
  get diagnostics nc = row_count;
  -- same rule as retention_due(): newest wish / wanted card / sign-in older than 12 months
  create temp table if not exists _wish_due (id uuid) on commit drop;
  delete from _wish_due;
  insert into _wish_due
    select u.id from auth.users u
    where (exists (select 1 from wishlist w where w.user_id = u.id) or exists (select 1 from collection_wants c where c.user_id = u.id))
      and greatest(coalesce(u.last_sign_in_at, u.created_at),
        (select max(created_at) from wishlist w where w.user_id = u.id),
        (select max(created_at) from collection_wants c where c.user_id = u.id)) < now() - interval '12 months';
  delete from wishlist where user_id in (select id from _wish_due);
  get diagnostics nw = row_count;
  delete from collection_wants where user_id in (select id from _wish_due);
  get diagnostics nwc = row_count;
  return json_build_object('enabled', true, 'cart_rows', nc, 'wish_rows', nw, 'want_rows', nwc,
    'unconfirmed', d->'unconfirmed', 'warn', d->'warn', 'inactive', d->'inactive');
end $$;
revoke all on function public.retention_cleanup() from public, anon, authenticated;
grant execute on function public.retention_cleanup() to service_role;

-- The warning e-mail went out (only then can the account be deleted 30 days later)
create or replace function public.retention_mark_warned(p_ids uuid[]) returns void
language sql security definer set search_path = public as $$
  update profiles set inactive_warned_at = now() where id = any(p_ids);
$$;
revoke all on function public.retention_mark_warned(uuid[]) from public, anon, authenticated;
grant execute on function public.retention_mark_warned(uuid[]) to service_role;

-- Only an admin with a code-confirmed session may switch the cleanup ON (same guard idea as shop40)
create or replace function public.retention_switch_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.retention_enabled and not old.retention_enabled and current_user not in ('postgres', 'service_role', 'supabase_admin')
     and not public.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists retention_switch_guard on public.shop_settings;
create trigger retention_switch_guard before update of retention_enabled on public.shop_settings
  for each row execute function public.retention_switch_guard();
