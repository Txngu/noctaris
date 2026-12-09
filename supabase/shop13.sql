-- Noctaris shop13. Run after shop12.sql. Safe to run more than once.
-- Image providers (PokéWallet, APITCG, TCGAPI.dev): card pictures, set logos and localized card pictures ONLY.
-- Nothing here stores or uses any external price. Our own products table stays the only source of prices/stock.
--  1. image_providers – on/off, priority, licence status, last run / quota (no keys: keys live in GitHub Secrets)
--  2. card_image_map / set_image_map – which external picture belongs to which of our cards / sets
--  3. product_cards view – shows the picture in the card's own language (e.g. German) when we have it

-- ─── 1. Providers ──────────────────────────────────────────────────
create table if not exists public.image_providers (
  id text primary key,
  name text not null,
  enabled boolean not null default false,
  priority int not null default 100,
  -- Set only by us in SQL after checking the provider's terms. Admins cannot switch this on.
  commercial_ok boolean not null default false,
  games text[] not null default '{}',
  resolutions text[] not null default '{}',
  languages text[] not null default '{}',
  set_logos boolean not null default false,
  attribution text,
  licence_note text,
  limits_note text,
  last_run_at timestamptz,
  last_status text,
  last_error text,
  quota jsonb not null default '{}',
  updated_at timestamptz not null default now(),
  -- a provider without a commercial licence can never be switched on (this is a shop)
  constraint image_providers_licence check (not enabled or commercial_ok)
);

insert into public.image_providers (id, name, enabled, priority, commercial_ok, games, resolutions, languages, set_logos, attribution, licence_note, limits_note)
values
  ('pokewallet', 'PokéWallet', true, 10, true, '{pokemon}', '{low,high}', '{en,ja,de,fr,it,es,pt}', true,
   'Data by PokéWallet', 'Terms 4.1: personal or commercial use allowed on every plan; 4.4: visible credit "Data by PokéWallet" linking to pokewallet.io when shown publicly. Checked 9 Dec 2026.',
   'Free: 100 requests/hour, 1,000/day. Key in GitHub Secret POKEWALLET_API_KEY.'),
  ('apitcg', 'APITCG', false, 50, false, '{pokemon,yugioh,onepiece,magic,lorcana,digimon,riftbound}', '{low,high}', '{en}', false,
   null, 'Docs give no commercial-use or image-rights terms; pictures come from TCGplayer''s CDN. Off until confirmed in writing.',
   'Free: 1,000 requests/month, 300/minute. Key would go in GitHub Secret APITCG_API_KEY.'),
  ('tcgapi', 'TCGAPI.dev', false, 60, false, '{pokemon,yugioh,onepiece,magic,lorcana,digimon,riftbound}', '{low}', '{en}', false,
   null, 'Free, Hobby and Starter plans are non-commercial only; commercial use needs Pro ($49.99/month) or Business. Off.',
   'Free: 100 requests/day (non-commercial).')
on conflict (id) do update set
  name = excluded.name, games = excluded.games, resolutions = excluded.resolutions, languages = excluded.languages,
  set_logos = excluded.set_logos, attribution = excluded.attribution, licence_note = excluded.licence_note,
  limits_note = excluded.limits_note, commercial_ok = excluded.commercial_ok,
  enabled = public.image_providers.enabled and excluded.commercial_ok;

alter table public.image_providers enable row level security;
drop policy if exists "providers readable by admins" on public.image_providers;
create policy "providers readable by admins" on public.image_providers for select using (public.is_admin());
drop policy if exists "providers switchable by admins" on public.image_providers;
create policy "providers switchable by admins" on public.image_providers for update using (public.is_admin()) with check (public.is_admin());
revoke all on public.image_providers from anon, authenticated;
grant select on public.image_providers to authenticated;
-- admins may only switch on/off and change the order – never the licence status
grant update (enabled, priority) on public.image_providers to authenticated;
grant all on public.image_providers to service_role;

-- Public: only which providers are active + their credit line (for the footer).
create or replace function public.image_credits()
returns table (id text, name text, attribution text)
language sql stable security definer set search_path = public as $$
  select id, name, attribution from image_providers where enabled and attribution is not null order by priority
$$;
grant execute on function public.image_credits() to anon, authenticated;

-- ─── 2. Picture mappings ───────────────────────────────────────────
-- One row per (our card, provider, picture language). image_lang '' = the card's own default picture.
create table if not exists public.card_image_map (
  id bigint generated always as identity primary key,
  card_id bigint not null references public.tcg_cards on delete cascade,
  provider text not null references public.image_providers on update cascade,
  image_lang text not null default '',
  external_id text,
  external_set_id text,
  match_status text not null default 'matched' check (match_status in ('matched', 'manual', 'ambiguous', 'not_found', 'no_localized', 'error')),
  candidates jsonb,          -- ambiguous matches: [{id, name, number}] for the admin to pick from (no prices)
  locked boolean not null default false,
  low_url text,
  high_url text,
  bytes int not null default 0,
  error text,
  checked_at timestamptz not null default now(),
  unique (card_id, provider, image_lang)
);
create index if not exists card_image_map_status on public.card_image_map (provider, match_status);
create index if not exists card_image_map_card on public.card_image_map (card_id);

create table if not exists public.set_image_map (
  id bigint generated always as identity primary key,
  set_id bigint not null references public.tcg_sets on delete cascade,
  provider text not null references public.image_providers on update cascade,
  external_set_id text,
  match_status text not null default 'matched' check (match_status in ('matched', 'manual', 'ambiguous', 'not_found', 'error')),
  candidates jsonb,
  locked boolean not null default false,
  logo_url text,
  bytes int not null default 0,
  error text,
  checked_at timestamptz not null default now(),
  unique (set_id, provider)
);

alter table public.card_image_map enable row level security;
alter table public.set_image_map enable row level security;
-- Public may read card mappings (only picture links – no prices exist here); needed for localized product pictures.
drop policy if exists "card image map readable" on public.card_image_map;
create policy "card image map readable" on public.card_image_map for select using (true);
drop policy if exists "card image map admin" on public.card_image_map;
create policy "card image map admin" on public.card_image_map for update using (public.is_admin()) with check (public.is_admin());
drop policy if exists "set image map readable" on public.set_image_map;
create policy "set image map readable" on public.set_image_map for select using (public.is_admin());
drop policy if exists "set image map admin" on public.set_image_map;
create policy "set image map admin" on public.set_image_map for update using (public.is_admin()) with check (public.is_admin());
grant select on public.card_image_map to anon, authenticated;
grant select on public.set_image_map to authenticated;
-- Admin corrections: pick another candidate, lock / unlock, mark for a new check.
grant update (external_id, match_status, locked, checked_at, error) on public.card_image_map to authenticated;
grant update (external_set_id, match_status, locked, checked_at, error) on public.set_image_map to authenticated;
grant all on public.card_image_map, public.set_image_map to service_role;
grant usage, select on all sequences in schema public to service_role;

-- ─── 3. Product pictures in the card's own language ────────────────
-- card_image      small picture: localized (e.g. German product → German picture) if we have it, else the card's picture
-- card_image_large large picture, same rule
-- card_image_lang language actually shown – the shop says "picture shows the English print" when it differs
drop view if exists public.product_cards;
create view public.product_cards with (security_invoker = true) as
select p.*,
  (select round(avg(r.rating)::numeric, 1) from reviews r where r.product_id = p.id and r.approved) as rating_avg,
  (select count(*) from reviews r where r.product_id = p.id and r.approved)::int as rating_count,
  public.product_sold(p.id) as sold_count,
  coalesce(loc.low_url, c.image_small, c.image_large) as card_image,
  coalesce(loc.high_url, loc.low_url, c.image_large, c.image_small) as card_image_large,
  case
    when c.id is null then null
    when loc.low_url is not null then loc.image_lang
    when c.image_note like 'lang:%' then substr(c.image_note, 6)
    when s.region = 'as' then s.lang
    else 'en'
  end as card_image_lang
from products p
left join tcg_cards c on c.id = p.card_id
left join tcg_sets s on s.id = c.set_id
left join lateral (
  select m.low_url, m.high_url, m.image_lang from card_image_map m
  where m.card_id = p.card_id and m.image_lang <> '' and m.image_lang = noc_lang(p.card_language)
    and m.match_status in ('matched', 'manual') and m.low_url is not null
  order by m.locked desc, m.checked_at desc limit 1
) loc on true;
grant select on public.product_cards to anon, authenticated;

-- ─── 4. Admin overview numbers ─────────────────────────────────────
create or replace function public.image_review_counts()
returns table (provider text, matched bigint, manual bigint, ambiguous bigint, not_found bigint, errors bigint, localized bigint, set_logos bigint, sets_ambiguous bigint, storage_mb numeric)
language sql stable security definer set search_path = public as $$
  select p.id,
    (select count(*) from card_image_map m where m.provider = p.id and m.match_status = 'matched'),
    (select count(*) from card_image_map m where m.provider = p.id and m.match_status = 'manual'),
    (select count(*) from card_image_map m where m.provider = p.id and m.match_status = 'ambiguous'),
    (select count(*) from card_image_map m where m.provider = p.id and m.match_status = 'not_found'),
    (select count(*) from card_image_map m where m.provider = p.id and m.match_status = 'error'),
    (select count(*) from card_image_map m where m.provider = p.id and m.image_lang <> '' and m.low_url is not null),
    (select count(*) from set_image_map m where m.provider = p.id and m.logo_url is not null),
    (select count(*) from set_image_map m where m.provider = p.id and m.match_status = 'ambiguous'),
    round(((select coalesce(sum(bytes), 0) from card_image_map m where m.provider = p.id)
         + (select coalesce(sum(bytes), 0) from set_image_map m where m.provider = p.id)) / 1048576.0, 1)
  from image_providers p
  where public.is_admin()
  order by p.priority
$$;
grant execute on function public.image_review_counts() to authenticated;
