-- shop19.sql – PokéWallet as main external data source (free plan only).
-- One shared request budget for every job (checked atomically in the database), a request log without keys,
-- a priority queue for the hourly sync, a master set list (all 7 games) with aliases, and PokéWallet card ids.
-- Nothing existing is deleted. Prices are never requested or stored.

-- ── Settings (one row) ─────────────────────────────────────────────────────
create table if not exists public.pw_settings (
  id int primary key default 1 check (id = 1),
  auto_sync boolean not null default true,
  paused boolean not null default false,
  interval_min int not null default 60 check (interval_min in (60, 120, 180, 360, 720, 1440)),
  bg_hour int not null default 80 check (bg_hour between 0 and 100),
  bg_day int not null default 800 check (bg_day between 0 and 1000),
  admin_hour int not null default 20 check (admin_hour between 0 and 100),
  admin_day int not null default 200 check (admin_day between 0 and 1000),
  meta_days int not null default 30 check (meta_days between 1 and 365),
  retry_hours int not null default 6 check (retry_hours between 1 and 168),
  max_attempts int not null default 5 check (max_attempts between 1 and 20),
  games text[] not null default '{pokemon,onepiece,yugioh,magic,lorcana,digimon,riftbound}',
  langs text[] not null default '{en,ja,de,fr,it,es,pt,ko,zh-tw,zh-cn,th,id}',
  sync_new_sets boolean not null default true,
  sync_images boolean not null default true,
  sync_sealed boolean not null default true,
  market_prices boolean not null default false check (market_prices = false),   -- never: Noctaris uses its own prices
  legacy_sources boolean not null default true,  -- TCGdex, CardCorpus, pokemontcg.io data, PokéAPI, Scryfall … (switch off after checking coverage)
  priorities jsonb not null default '{"stock_unlinked":1,"stock_no_image":1,"set_logos":2,"sets":2,"sealed":2,"set_cards":3,"catalogue":4}',
  updated_at timestamptz not null default now(),
  -- the free plan allows 100/hour and 1,000/day in total
  constraint pw_hour_total check (bg_hour + admin_hour <= 100),
  constraint pw_day_total check (bg_day + admin_day <= 1000),
  constraint pw_bg_day_fits check (bg_day >= 0)
);
insert into public.pw_settings (id) values (1) on conflict do nothing;
alter table public.pw_settings enable row level security;
drop policy if exists "pw settings admin" on public.pw_settings;
create policy "pw settings admin" on public.pw_settings for all using (is_admin()) with check (is_admin());
grant select, update on public.pw_settings to authenticated;

-- ── Request log (no keys, no query strings with secrets) ───────────────────
create table if not exists public.pw_requests (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  purpose text not null check (purpose in ('sync', 'admin', 'customer')),
  game text,
  endpoint text not null check (char_length(endpoint) <= 120),
  kind text not null default 'json' check (kind in ('json', 'image')),
  status int,                 -- null = reserved, not finished yet
  ms int,
  rate_limited boolean not null default false,
  hour_left int,
  day_left int,
  error text check (char_length(error) <= 300)
);
create index if not exists pw_requests_at on public.pw_requests (at desc);
alter table public.pw_requests enable row level security;
drop policy if exists "pw requests admin" on public.pw_requests;
create policy "pw requests admin" on public.pw_requests for select using (is_admin());
grant select on public.pw_requests to authenticated;

-- Last quota the API itself reported (headers X-RateLimit-Remaining-Hour/Day) and a pause after a 429.
create table if not exists public.pw_state (
  id int primary key default 1 check (id = 1),
  hour_left int, day_left int, reported_at timestamptz,
  blocked_until timestamptz,
  last_ok_at timestamptz, last_run_at timestamptz, last_run_note text,
  key_status text            -- 'ok' | 'missing' | 'invalid' (never the key itself)
);
insert into public.pw_state (id) values (1) on conflict do nothing;
alter table public.pw_state enable row level security;
drop policy if exists "pw state admin" on public.pw_state;
create policy "pw state admin" on public.pw_state for select using (is_admin());
grant select on public.pw_state to authenticated;

/**
 * Reserve one request. Counts every request of the last 60 minutes / 24 hours (all purposes together) under a
 * lock, so parallel jobs can never go over the free plan. Returns the new log id, or null when the budget is used.
 */
create or replace function public.pw_reserve(p_purpose text, p_endpoint text, p_game text default null, p_kind text default 'json')
returns bigint language plpgsql security definer set search_path = public as $$
declare s pw_settings; st pw_state; v_h int; v_d int; v_hp int; v_dp int; v_id bigint;
begin
  if p_purpose not in ('sync', 'admin', 'customer') then raise exception 'bad purpose'; end if;
  perform pg_advisory_xact_lock(424242);
  select * into s from pw_settings where id = 1;
  select * into st from pw_state where id = 1;
  if st.blocked_until is not null and st.blocked_until > now() then return null; end if;
  -- what the API told us last (within the same hour / day)
  if st.reported_at > now() - interval '1 hour' and st.hour_left is not null and st.hour_left <= 1 then return null; end if;
  if st.reported_at > now() - interval '1 day' and st.day_left is not null and st.day_left <= 2 then return null; end if;
  select count(*) filter (where at > now() - interval '1 hour'), count(*) into v_h, v_d from pw_requests where at > now() - interval '1 day';
  select count(*) filter (where at > now() - interval '1 hour'), count(*) into v_hp, v_dp from pw_requests where at > now() - interval '1 day' and purpose = p_purpose;
  if v_h >= 100 or v_d >= 1000 then return null; end if;                        -- free plan, all purposes
  if p_purpose = 'sync' and (v_hp >= s.bg_hour or v_dp >= s.bg_day) then return null; end if;
  if p_purpose <> 'sync' and (v_hp >= s.admin_hour or v_dp >= s.admin_day) then return null; end if;
  insert into pw_requests (purpose, endpoint, game, kind) values (p_purpose, left(p_endpoint, 120), p_game, p_kind) returning id into v_id;
  return v_id;
end $$;

create or replace function public.pw_finish(p_id bigint, p_status int, p_ms int, p_hour_left int, p_day_left int, p_error text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  update pw_requests set status = p_status, ms = p_ms, rate_limited = (p_status = 429), hour_left = p_hour_left, day_left = p_day_left, error = left(p_error, 300) where id = p_id;
  if p_hour_left is not null or p_day_left is not null then
    update pw_state set hour_left = coalesce(p_hour_left, hour_left), day_left = coalesce(p_day_left, day_left), reported_at = now() where id = 1;
  end if;
  if p_status between 200 and 299 then update pw_state set last_ok_at = now(), key_status = 'ok' where id = 1; end if;
  if p_status in (401, 403) then update pw_state set key_status = 'invalid' where id = 1; end if;
  -- 429 has no Retry-After on PokéWallet: wait until the next full hour
  if p_status = 429 then update pw_state set blocked_until = date_trunc('hour', now()) + interval '1 hour' where id = 1; end if;
end $$;
revoke all on function public.pw_reserve(text, text, text, text) from public, anon;
revoke all on function public.pw_finish(bigint, int, int, int, int, text) from public, anon, authenticated;
revoke all on function public.pw_reserve(text, text, text, text) from authenticated;
grant execute on function public.pw_reserve(text, text, text, text) to service_role;   -- only the server-side sync job; the browser never calls PokéWallet
grant execute on function public.pw_finish(bigint, int, int, int, int, text) to service_role;

-- ── Sync queue ─────────────────────────────────────────────────────────────
create table if not exists public.pw_tasks (
  id bigint generated always as identity primary key,
  type text not null check (type in ('sets', 'set_cards', 'set_logo', 'card_images', 'sealed_image', 'new_releases')),
  game text not null,
  ref text not null default '',            -- PokéWallet set id/code, our card id, product id …
  label text,
  priority int not null default 3 check (priority between 1 and 4),
  status text not null default 'pending' check (status in ('pending', 'running', 'done', 'paused', 'failed', 'waiting_limit', 'review', 'cancelled')),
  progress int not null default 0 check (progress between 0 and 100),
  est_requests int,
  used_requests int not null default 0,
  cursor jsonb not null default '{}',
  attempts int not null default 0,
  error text check (char_length(error) <= 300),
  created_by text not null default 'sync',
  created_at timestamptz not null default now(),
  last_attempt timestamptz,
  next_retry timestamptz
);
create unique index if not exists pw_tasks_open on public.pw_tasks (type, game, ref) where status not in ('done', 'cancelled');
create index if not exists pw_tasks_queue on public.pw_tasks (status, priority, created_at);
alter table public.pw_tasks enable row level security;
drop policy if exists "pw tasks admin" on public.pw_tasks;
create policy "pw tasks admin" on public.pw_tasks for all using (is_admin()) with check (is_admin());
grant select, insert, update on public.pw_tasks to authenticated;

-- ── Master set list (from PokéWallet) + aliases ────────────────────────────
create table if not exists public.pw_sets (
  game text not null,
  pw_set_id text not null,
  set_code text,
  name text not null,
  language text,
  release_date date,
  card_count int, number_count int, sealed_count int,
  set_id bigint references public.tcg_sets on delete set null,   -- our catalogue set (null = not matched yet)
  match_status text not null default 'new' check (match_status in ('new', 'matched', 'manual', 'ambiguous', 'none')),
  cards_synced_at timestamptz,
  logo_url text,
  checked_at timestamptz not null default now(),
  primary key (game, pw_set_id)
);
create index if not exists pw_sets_code on public.pw_sets (game, lower(set_code));
create index if not exists pw_sets_set on public.pw_sets (set_id);
alter table public.pw_sets enable row level security;
drop policy if exists "pw sets admin" on public.pw_sets;
create policy "pw sets admin" on public.pw_sets for all using (is_admin()) with check (is_admin());
grant select, update on public.pw_sets to authenticated;

create table if not exists public.set_aliases (
  id bigint generated always as identity primary key,
  game text not null,
  alias text not null check (char_length(alias) between 1 and 80),   -- as typed in the Excel (e.g. "SV10")
  alias_norm text generated always as (regexp_replace(lower(alias), '[^a-z0-9]', '', 'g')) stored,
  lang text,                                                          -- product card language (EN, JP …) or null = all
  set_id bigint not null references public.tcg_sets on delete cascade,
  note text check (char_length(note) <= 200),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create unique index if not exists set_aliases_unique on public.set_aliases (game, alias_norm, coalesce(lang, ''));
alter table public.set_aliases enable row level security;
drop policy if exists "set aliases read" on public.set_aliases;
drop policy if exists "set aliases admin" on public.set_aliases;
create policy "set aliases read" on public.set_aliases for select using (is_admin());
create policy "set aliases admin" on public.set_aliases for all using (is_admin()) with check (is_admin());
grant select, insert, update, delete on public.set_aliases to authenticated;

-- ── PokéWallet cards (identification only, no prices) ──────────────────────
create table if not exists public.pw_cards (
  game text not null,
  pw_id text not null,
  pw_set_id text not null,
  number text,
  name text not null,
  rarity text,
  card_type text,
  product_type text not null default 'card',     -- 'card' or a sealed product type
  lang text,
  card_id bigint references public.tcg_cards on delete set null,
  product_id uuid references public.products on delete set null,  -- sealed: linked shop product (manual)
  image_status text not null default 'none' check (image_status in ('none', 'stored', 'missing', 'failed')),
  synced_at timestamptz not null default now(),
  primary key (game, pw_id)
);
create index if not exists pw_cards_set on public.pw_cards (game, pw_set_id, number);
create index if not exists pw_cards_card on public.pw_cards (card_id);
create index if not exists pw_cards_sealed on public.pw_cards (game, product_type) where product_type <> 'card';
alter table public.pw_cards enable row level security;
drop policy if exists "pw cards admin" on public.pw_cards;
create policy "pw cards admin" on public.pw_cards for all using (is_admin()) with check (is_admin());
grant select, update on public.pw_cards to authenticated;

-- ── Overview numbers for the admin page ────────────────────────────────────
create or replace function public.pw_overview()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  select jsonb_build_object(
    'hour_used', (select count(*) from pw_requests where at > now() - interval '1 hour'),
    'day_used', (select count(*) from pw_requests where at > now() - interval '1 day'),
    'hour_sync', (select count(*) from pw_requests where at > now() - interval '1 hour' and purpose = 'sync'),
    'day_sync', (select count(*) from pw_requests where at > now() - interval '1 day' and purpose = 'sync'),
    'avg_ms', (select round(avg(ms)) from pw_requests where at > now() - interval '1 day' and ms is not null),
    'oldest_in_hour', (select min(at) from pw_requests where at > now() - interval '1 hour'),
    'oldest_in_day', (select min(at) from pw_requests where at > now() - interval '1 day'),
    'state', (select to_jsonb(s) from pw_state s where id = 1),
    'tasks_pending', (select count(*) from pw_tasks where status in ('pending', 'running', 'waiting_limit')),
    'tasks_failed', (select count(*) from pw_tasks where status = 'failed'),
    'tasks_review', (select count(*) from pw_tasks where status = 'review'),
    'pw_sets', (select count(*) from pw_sets),
    'pw_sets_matched', (select count(*) from pw_sets where set_id is not null),
    'pw_cards', (select count(*) from pw_cards where product_type = 'card'),
    'pw_cards_linked', (select count(*) from pw_cards where card_id is not null),
    'pw_sealed', (select count(*) from pw_cards where product_type <> 'card'),
    'images_stored', (select count(*) from card_image_map where provider = 'pokewallet' and low_url is not null),
    'image_bytes', (select coalesce(sum(bytes), 0) from card_image_map where provider = 'pokewallet'),
    'cards', (select count(*) from tcg_cards),
    'cards_no_image', (select count(*) from tcg_cards where image_small is null),
    'sets', (select count(*) from tcg_sets),
    'sets_no_logo', (select count(*) from tcg_sets where logo_url is null),
    'unlinked', (select count(*) from products where kind = 'single' and status = 'active' and stock > 0 and card_id is null)
  ) into r;
  return r;
end $$;

-- Usage per day / game / endpoint / purpose / status for the last N days.
create or replace function public.pw_usage(p_days int default 30)
returns table (day date, purpose text, game text, endpoint text, kind text, ok int, failed int, limited int, avg_ms int)
language sql stable security definer set search_path = public as $$
  select (at at time zone 'Europe/Luxembourg')::date, purpose, coalesce(game, '–'),
         regexp_replace(endpoint, '/[^/]*[0-9][^/]*', '/:id', 'g'), kind,
         count(*) filter (where status between 200 and 299)::int,
         count(*) filter (where status is null or status >= 300)::int,
         count(*) filter (where rate_limited)::int,
         round(avg(ms))::int
  from pw_requests
  where is_admin() and at > now() - make_interval(days => least(greatest(p_days, 1), 90))
  group by 1, 2, 3, 4, 5 order by 1 desc;
$$;

-- Per game: what PokéWallet knows vs. what we have.
create or replace function public.pw_coverage()
returns table (game text, pw_sets int, pw_sets_matched int, pw_cards int, pw_card_total int, our_sets int, our_cards int, cards_with_image int, sets_with_logo int, last_sync timestamptz, langs text[])
language sql stable security definer set search_path = public as $$
  select g.game,
    (select count(*) from pw_sets s where s.game = g.game)::int,
    (select count(*) from pw_sets s where s.game = g.game and s.set_id is not null)::int,
    (select count(*) from pw_cards c where c.game = g.game and c.product_type = 'card')::int,
    (select sum(card_count) from pw_sets s where s.game = g.game)::int,
    (select count(*) from tcg_sets t where t.game = g.game)::int,
    (select count(*) from tcg_cards t where t.game = g.game)::int,
    (select count(*) from tcg_cards t where t.game = g.game and t.image_small is not null)::int,
    (select count(*) from tcg_sets t where t.game = g.game and t.logo_url is not null)::int,
    (select max(checked_at) from pw_sets s where s.game = g.game),
    (select array_agg(distinct coalesce(language, '?')) from pw_sets s where s.game = g.game)
  from unnest(array['pokemon','onepiece','yugioh','magic','lorcana','digimon','riftbound']) g(game)
  where is_admin();
$$;
revoke all on function public.pw_overview() from public, anon;
revoke all on function public.pw_usage(int) from public, anon;
revoke all on function public.pw_coverage() from public, anon;
grant execute on function public.pw_overview() to authenticated;
grant execute on function public.pw_usage(int) to authenticated;
grant execute on function public.pw_coverage() to authenticated;

-- Keep the log small: requests older than 90 days are summarised away by the sync job.
create or replace function public.pw_cleanup() returns int language sql security definer set search_path = public as $$
  with d as (delete from pw_requests where at < now() - interval '90 days' returning 1) select count(*)::int from d;
$$;
revoke all on function public.pw_cleanup() from public, anon, authenticated;
grant execute on function public.pw_cleanup() to service_role;
