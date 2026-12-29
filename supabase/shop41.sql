-- ════════════════════════════════════════════════════════════════
-- shop41 – Launch countdown (owner, 29 Dec 2026)
--   Before the launch the whole shop shows a countdown page. When the countdown reaches zero the shop opens
--   by itself. Admins switch it on/off and set the date in Admin → Launch countdown; signed-in admins always
--   see the normal shop.
--   The checkout is also refused on the server while the shop is closed (edge function create-checkout).
--   Non-destructive, can be run twice.
-- ════════════════════════════════════════════════════════════════

alter table public.shop_settings add column if not exists launch_mode  boolean not null default false;
alter table public.shop_settings add column if not exists launch_at    timestamptz;
alter table public.shop_settings add column if not exists launch_title text;
alter table public.shop_settings add column if not exists launch_text  text;

-- keep the texts short (they are shown big on the countdown page)
alter table public.shop_settings drop constraint if exists launch_text_len;
alter table public.shop_settings add constraint launch_text_len
  check (coalesce(length(launch_title), 0) <= 120 and coalesce(length(launch_text), 0) <= 400);

-- Is the shop open for customers? (false = launch mode on and the countdown has not reached zero yet)
create or replace function public.shop_is_open() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select not launch_mode or (launch_at is not null and now() >= launch_at)
                   from shop_settings where id = 1), true);
$$;
revoke all on function public.shop_is_open() from public;
grant execute on function public.shop_is_open() to anon, authenticated, service_role;

-- Everything the countdown page needs in one call, plus the server's clock (a wrong clock on the visitor's
-- computer must not open the shop early or late).
create or replace function public.launch_info() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('mode', launch_mode, 'at', launch_at, 'title', launch_title, 'text', launch_text, 'now', now())
  from shop_settings where id = 1;
$$;
revoke all on function public.launch_info() from public;
grant execute on function public.launch_info() to anon, authenticated, service_role;

-- ─── Security recheck 29 Dec 2026: admin checks in row policies run once per query, not once per row ───
-- Live finding: an anonymous request on tcg_prices (187,513 rows, admin-only since shop39) ran is_admin() for
-- every row and hit the statement timeout (HTTP 500) – no data leaked, but anyone could make the database
-- work hard with one request. "(select is_admin())" gives exactly the same answer and is checked once.
-- Only the form of the check changes; no policy is added, removed or made weaker.
do $$
declare p record; q text; c text;
begin
  for p in select schemaname, tablename, policyname, qual, with_check from pg_policies where schemaname = 'public' loop
    q := p.qual; c := p.with_check;
    if q is not null and q like '%is_admin()%' and q not ilike '%select is_admin()%' and q not ilike '%select public.is_admin()%' then
      q := replace(replace(q, 'public.is_admin()', 'is_admin()'), 'is_admin()', '(select public.is_admin())');
      execute format('alter policy %I on %I.%I using (%s)', p.policyname, p.schemaname, p.tablename, q);
    end if;
    if c is not null and c like '%is_admin()%' and c not ilike '%select is_admin()%' and c not ilike '%select public.is_admin()%' then
      c := replace(replace(c, 'public.is_admin()', 'is_admin()'), 'is_admin()', '(select public.is_admin())');
      execute format('alter policy %I on %I.%I with check (%s)', p.policyname, p.schemaname, p.tablename, c);
    end if;
  end loop;
end $$;
