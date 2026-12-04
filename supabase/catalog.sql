-- ════════════════════════════════════════════════════════════════
-- Noctaris Kartendatenbank – card catalog, prices and collections
-- Run AFTER schema.sql in Supabase → SQL Editor. Safe to re-run.
-- Catalog tables are written only by the sync job (secret key, GitHub Actions).
-- ════════════════════════════════════════════════════════════════

-- ─── Games ───────────────────────────────────────────────────────
create table if not exists public.tcg_games (
  id text primary key,                 -- pokemon, yugioh, onepiece, magic, lorcana, digimon, riftbound
  name text not null,
  sort int not null,
  source text not null,                -- tcgdex, ygoprodeck, optcgapi, scryfall, lorcast, digimoncard, riftcodex
  source_url text not null,
  price_note text                      -- shown on the site, e.g. "USD, converted to EUR"
);

insert into public.tcg_games (id, name, sort, source, source_url, price_note) values
  ('pokemon',   'Pokémon',               1, 'TCGdex',          'https://tcgdex.dev',        'Cardmarket (EUR)'),
  ('yugioh',    'Yu-Gi-Oh!',             2, 'YGOPRODeck',      'https://ygoprodeck.com',    'Cardmarket (EUR), one price per card name'),
  ('onepiece',  'One Piece',             3, 'OPTCG API',       'https://optcgapi.com',      'TCGplayer (USD), converted to EUR'),
  ('magic',     'Magic: The Gathering',  4, 'Scryfall',        'https://scryfall.com',      'Cardmarket (EUR) via Scryfall'),
  ('lorcana',   'Disney Lorcana',        5, 'Lorcast',         'https://lorcast.com',       'USD, converted to EUR'),
  ('digimon',   'Digimon',               6, 'digimoncard.io',  'https://digimoncard.io',    null),
  ('riftbound', 'Riftbound',             7, 'Riftcodex',       'https://riftcodex.com',     null)
on conflict (id) do update set name = excluded.name, sort = excluded.sort, source = excluded.source,
  source_url = excluded.source_url, price_note = excluded.price_note;

-- ─── Sets ────────────────────────────────────────────────────────
-- region: 'eu' / 'as' for Pokémon, 'global' for all other games.
-- lang:   card language of this release (en, ja, zh-tw, zh-cn, ko, id, th …).
-- A set is unique per game + region + lang + external id → EU and AS never merge.
create table if not exists public.tcg_sets (
  id bigint generated always as identity primary key,
  game text not null references public.tcg_games,
  region text not null default 'global' check (region in ('global','eu','as')),
  lang text not null default 'en',
  external_id text not null,
  code text,                           -- printed set code (MEW, OP-01, LOB …)
  name text not null,
  names jsonb not null default '{}',   -- localized names {de: "...", fr: "..."} (Pokémon EU)
  series text,
  release_date date,
  card_count_official int,             -- as stated by the source
  card_count_total int,                -- incl. secret rares, as stated by the source
  cards_available int not null default 0, -- cards actually present in our database
  logo_url text,
  symbol_url text,
  source_updated_at timestamptz,
  synced_at timestamptz not null default now(),
  unique (game, region, lang, external_id)
);
create index if not exists tcg_sets_browse on public.tcg_sets (game, region, lang, release_date desc);

-- ─── Cards (one row per printing in a set) ─────────────────────
create table if not exists public.tcg_cards (
  id bigint generated always as identity primary key,
  set_id bigint not null references public.tcg_sets on delete cascade,
  game text not null,
  external_id text not null,           -- source id, e.g. sv03.5-199, OP01-001, scryfall uuid
  number text,                         -- printed number as text (001, 199, OP01-001, LOB-EN001)
  number_sort int,                     -- numeric part for sorting
  name text not null,
  names jsonb not null default '{}',   -- localized names (Pokémon EU)
  rarity text,
  category text,                       -- type / category (Pokémon, Trainer, Spell, Leader …)
  image_small text,
  image_large text,
  details jsonb not null default '{}', -- extra source fields shown on the card page
  synced_at timestamptz not null default now(),
  unique (set_id, external_id)
);
create index if not exists tcg_cards_set on public.tcg_cards (set_id, number_sort, number);
create index if not exists tcg_cards_name on public.tcg_cards using gin (to_tsvector('simple', name));
create index if not exists tcg_cards_name_trgm on public.tcg_cards (game, lower(name));

-- ─── Prices (latest) ────────────────────────────────────────────
-- eur_* values are always EUR. When the source is not EUR, converted = true
-- and the original currency/value + rate are kept so the site can say so.
create table if not exists public.tcg_prices (
  card_id bigint primary key references public.tcg_cards on delete cascade,
  source text not null,                -- cardmarket, tcgplayer, lorcast …
  eur_market numeric(12,2),            -- current / trend price
  eur_low numeric(12,2),
  eur_avg numeric(12,2),
  eur_foil numeric(12,2),
  original_currency text not null default 'EUR',
  original_market numeric(12,2),
  fx_rate numeric(12,6),               -- 1 original unit = x EUR
  converted boolean not null default false,
  scope text not null default 'printing' check (scope in ('printing','card_name')),
  source_updated_at timestamptz,       -- when the SOURCE last updated this price
  fetched_at timestamptz not null default now()
);

-- Weekly history – kept for 1 year, only for cards that are in someone's
-- collection or wanted list (keeps the free 500 MB database within limits).
create table if not exists public.tcg_price_history (
  card_id bigint not null references public.tcg_cards on delete cascade,
  week date not null,                  -- Monday of the week
  eur_market numeric(12,2),
  converted boolean not null default false,
  primary key (card_id, week)
);

-- ─── Collections ────────────────────────────────────────────────
create table if not exists public.collection_items (
  user_id uuid not null references auth.users on delete cascade,
  card_id bigint not null references public.tcg_cards on delete cascade,
  condition text not null default 'NM' check (condition in ('NM','LP','MP','HP','DMG')),
  foil boolean not null default false,
  quantity int not null check (quantity > 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, card_id, condition, foil)
);

create table if not exists public.collection_wants (
  user_id uuid not null references auth.users on delete cascade,
  card_id bigint not null references public.tcg_cards on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, card_id)
);

-- Sync bookkeeping (last run per source, shown on the site)
create table if not exists public.tcg_sync_runs (
  id bigint generated always as identity primary key,
  source text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  ok boolean,
  message text
);

-- ─── Views & helpers ────────────────────────────────────────────
-- Card list with latest price (what set pages read).
create or replace view public.tcg_card_list with (security_invoker = true) as
select c.*, p.eur_market, p.eur_low, p.eur_avg, p.eur_foil, p.converted, p.scope as price_scope,
       p.original_currency, p.source as price_source, p.source_updated_at as price_updated_at
from tcg_cards c left join tcg_prices p on p.card_id = c.id;

-- Game overview numbers come from the real tables, never typed in.
create or replace view public.tcg_game_stats with (security_invoker = true) as
select g.*,
  (select count(*) from tcg_sets s where s.game = g.id)::int as set_count,
  (select count(*) from tcg_cards c where c.game = g.id)::int as card_count,
  (select max(finished_at) from tcg_sync_runs r where r.source = g.id and r.ok) as last_sync
from tcg_games g;

-- Per-set completion for the signed-in user.
create or replace function public.my_set_progress(p_game text default null)
returns table (set_id bigint, owned int, total int)
language sql stable security invoker set search_path = public as $$
  select c.set_id, count(distinct ci.card_id)::int, s.cards_available
  from collection_items ci
  join tcg_cards c on c.id = ci.card_id
  join tcg_sets s on s.id = c.set_id
  where ci.user_id = auth.uid() and (p_game is null or c.game = p_game)
  group by c.set_id, s.cards_available;
$$;

-- Card ids the sync job should keep weekly history for.
create or replace view public.tcg_tracked_cards with (security_invoker = true) as
select distinct card_id from collection_items
union
select distinct card_id from collection_wants;

-- ─── Row Level Security ─────────────────────────────────────────
alter table public.tcg_games         enable row level security;
alter table public.tcg_sets          enable row level security;
alter table public.tcg_cards         enable row level security;
alter table public.tcg_prices        enable row level security;
alter table public.tcg_price_history enable row level security;
alter table public.tcg_sync_runs     enable row level security;
alter table public.collection_items  enable row level security;
alter table public.collection_wants  enable row level security;

drop policy if exists "read games"   on public.tcg_games;
drop policy if exists "read sets"    on public.tcg_sets;
drop policy if exists "read cards"   on public.tcg_cards;
drop policy if exists "read prices"  on public.tcg_prices;
drop policy if exists "read history" on public.tcg_price_history;
drop policy if exists "read syncs"   on public.tcg_sync_runs;
drop policy if exists "own items"    on public.collection_items;
drop policy if exists "own wants"    on public.collection_wants;

-- Everyone may read the catalog. Nobody may write it from the browser;
-- the sync job uses the secret key, which bypasses RLS.
create policy "read games"   on public.tcg_games         for select using (true);
create policy "read sets"    on public.tcg_sets          for select using (true);
create policy "read cards"   on public.tcg_cards         for select using (true);
create policy "read prices"  on public.tcg_prices        for select using (true);
create policy "read history" on public.tcg_price_history for select using (true);
create policy "read syncs"   on public.tcg_sync_runs     for select using (true);

-- Each user sees and edits only their own collection.
create policy "own items" on public.collection_items for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own wants" on public.collection_wants for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Storage for re-hosted Yu-Gi-Oh! images (YGOPRODeck forbids hotlinking).
insert into storage.buckets (id, name, public) values ('card-images', 'card-images', true)
on conflict do nothing;

-- ════════════════════════════════════════════════════════════════
-- Sync functions (called only by the sync job with the secret key)
-- Rule: a value missing in a new API response never overwrites a
-- value we already have (coalesce(new, old)).
-- ════════════════════════════════════════════════════════════════

create or replace function public.tcg_upsert_set(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  insert into tcg_sets as t (game, region, lang, external_id, code, name, names, series, release_date,
    card_count_official, card_count_total, logo_url, symbol_url, source_updated_at, synced_at)
  values (p->>'game', coalesce(p->>'region','global'), coalesce(p->>'lang','en'), p->>'external_id',
    p->>'code', p->>'name', coalesce(p->'names','{}'::jsonb), p->>'series', (p->>'release_date')::date,
    (p->>'card_count_official')::int, (p->>'card_count_total')::int, p->>'logo_url', p->>'symbol_url',
    (p->>'source_updated_at')::timestamptz, now())
  on conflict (game, region, lang, external_id) do update set
    code = coalesce(excluded.code, t.code),
    name = coalesce(excluded.name, t.name),
    names = t.names || excluded.names,
    series = coalesce(excluded.series, t.series),
    release_date = coalesce(excluded.release_date, t.release_date),
    card_count_official = coalesce(excluded.card_count_official, t.card_count_official),
    card_count_total = coalesce(excluded.card_count_total, t.card_count_total),
    logo_url = coalesce(excluded.logo_url, t.logo_url),
    symbol_url = coalesce(excluded.symbol_url, t.symbol_url),
    source_updated_at = coalesce(excluded.source_updated_at, t.source_updated_at),
    synced_at = now()
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.tcg_upsert_cards(p_set bigint, p jsonb)
returns table (external_id text, id bigint)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  return query
  insert into tcg_cards as t (set_id, game, external_id, number, number_sort, name, names, rarity, category,
    image_small, image_large, details, synced_at)
  select p_set, s.game, x->>'external_id', x->>'number', (x->>'number_sort')::int, x->>'name',
    coalesce(x->'names','{}'::jsonb), x->>'rarity', x->>'category', x->>'image_small', x->>'image_large',
    coalesce(x->'details','{}'::jsonb), now()
  from jsonb_array_elements(p) x, tcg_sets s where s.id = p_set
  on conflict (set_id, external_id) do update set
    number = coalesce(excluded.number, t.number),
    number_sort = coalesce(excluded.number_sort, t.number_sort),
    name = coalesce(excluded.name, t.name),
    names = t.names || excluded.names,
    rarity = coalesce(excluded.rarity, t.rarity),
    category = coalesce(excluded.category, t.category),
    image_small = coalesce(excluded.image_small, t.image_small),
    image_large = coalesce(excluded.image_large, t.image_large),
    details = t.details || excluded.details,
    synced_at = now()
  returning t.external_id, t.id;
end $$;

-- Prices: rows without any EUR value are ignored, so a missing price never
-- erases a known one. The site always shows the source date next to it.
create or replace function public.tcg_upsert_prices(p jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  insert into tcg_prices as t (card_id, source, eur_market, eur_low, eur_avg, eur_foil, original_currency,
    original_market, fx_rate, converted, scope, source_updated_at, fetched_at)
  select (x->>'card_id')::bigint, x->>'source', (x->>'eur_market')::numeric, (x->>'eur_low')::numeric,
    (x->>'eur_avg')::numeric, (x->>'eur_foil')::numeric, coalesce(x->>'original_currency','EUR'),
    (x->>'original_market')::numeric, (x->>'fx_rate')::numeric, coalesce((x->>'converted')::boolean,false),
    coalesce(x->>'scope','printing'), (x->>'source_updated_at')::timestamptz, now()
  from jsonb_array_elements(p) x
  where coalesce(x->>'eur_market', x->>'eur_low', x->>'eur_avg', x->>'eur_foil') is not null
  on conflict (card_id) do update set
    source = excluded.source, eur_market = excluded.eur_market, eur_low = excluded.eur_low,
    eur_avg = excluded.eur_avg, eur_foil = excluded.eur_foil, original_currency = excluded.original_currency,
    original_market = excluded.original_market, fx_rate = excluded.fx_rate, converted = excluded.converted,
    scope = excluded.scope, source_updated_at = excluded.source_updated_at, fetched_at = now();
  get diagnostics n = row_count;
  return n;
end $$;

-- After a sync: real card counts per set + weekly history for tracked cards.
create or replace function public.tcg_after_sync() returns void
language plpgsql security definer set search_path = public as $$
begin
  update tcg_sets s set cards_available = coalesce(c.n, 0)
  from (select set_id, count(*)::int n from tcg_cards group by set_id) c
  where c.set_id = s.id and s.cards_available is distinct from c.n;

  insert into tcg_price_history (card_id, week, eur_market, converted)
  select p.card_id, date_trunc('week', now())::date, p.eur_market, p.converted
  from tcg_prices p
  where p.eur_market is not null
    and p.card_id in (select card_id from collection_items union select card_id from collection_wants)
  on conflict (card_id, week) do update set eur_market = excluded.eur_market, converted = excluded.converted;

  delete from tcg_price_history where week < (now() - interval '1 year')::date;
end $$;

revoke all on function public.tcg_upsert_set(jsonb) from public, anon, authenticated;
revoke all on function public.tcg_upsert_cards(bigint, jsonb) from public, anon, authenticated;
revoke all on function public.tcg_upsert_prices(jsonb) from public, anon, authenticated;
revoke all on function public.tcg_after_sync() from public, anon, authenticated;

-- The sync job's secret key runs as service_role → it needs explicit execute rights.
grant execute on function public.tcg_upsert_set(jsonb) to service_role;
grant execute on function public.tcg_upsert_cards(bigint, jsonb) to service_role;
grant execute on function public.tcg_upsert_prices(jsonb) to service_role;
grant execute on function public.tcg_after_sync() to service_role;
