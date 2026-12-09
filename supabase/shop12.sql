-- Noctaris shop12. Run after shop11.sql. Safe to run more than once.
--  1. Pokémon names in EN / DE / FR / JA (search "Glurak" or "Dracaufeu" → Charizard cards)

-- ─── 1. Pokédex names ────────────────────────────────────────────
-- Filled by the card update (sync step "pokedex", PokéAPI data). English stays the master name of every card/product;
-- this table only maps the official names of other languages to the same Pokédex number.
create table if not exists public.pokemon_names (
  dex int primary key,
  en text not null,
  de text,
  fr text,
  ja text,
  updated_at timestamptz not null default now()
);
alter table public.pokemon_names enable row level security;
drop policy if exists "pokemon names are public" on public.pokemon_names;
create policy "pokemon names are public" on public.pokemon_names for select using (true);
grant select on public.pokemon_names to anon, authenticated;
-- Only the card update (service key) writes here.
grant all on public.pokemon_names to service_role;

-- ─── 2. Binder value: match our shop prices correctly ──────────────────────
-- Before: products store the card language as "EN"/"JP", binders as "en"/"ja" → nothing matched (value €0).
-- Also "Full Art"/"Holo"/"Normal" in the shop are all the card's main printing; only Reverse Holo,
-- 1st Edition and stamped/W promos are separate printings with their own price.
create or replace function public.noc_lang(v text) returns text language sql immutable as $$
  select case lower(trim(coalesce(v, '')))
    when 'jp' then 'ja' when 'jpn' then 'ja' when 'kr' then 'ko' when 'tw' then 'zh-tw' when 'cn' then 'zh-cn'
    else lower(trim(coalesce(v, ''))) end
$$;
create or replace function public.noc_printing(v text) returns text language sql immutable as $$
  select case noc_variant(v) when 'reverse' then 'reverse' when 'firstEdition' then 'firstEdition' when 'wPromo' then 'wPromo' else 'main' end
$$;

drop function if exists public.binder_prices(jsonb);
create or replace function public.binder_prices(p_items jsonb)
returns table (card_id bigint, lang text, variant text, price_cents int, condition text, updated_at timestamptz)
language sql stable security invoker set search_path = public as $$
  with i as (
    select distinct (e ->> 'card_id')::bigint card_id, coalesce(e ->> 'lang', '') lang, coalesce(nullif(e ->> 'variant', ''), 'normal') variant
    from jsonb_array_elements(p_items) e limit 2000
  ), k as (
    -- language of the slot; empty = the card's own printing language (European sets: English)
    select i.*, coalesce(nullif(noc_lang(i.lang), ''), case when s.region = 'as' then s.lang else 'en' end) want_lang
    from i join tcg_cards c on c.id = i.card_id left join tcg_sets s on s.id = c.set_id
  )
  select distinct on (k.card_id, k.lang, k.variant) k.card_id, k.lang, k.variant, p.price_cents, p.condition, p.updated_at
  from k
  join products p on p.card_id = k.card_id and p.kind = 'single' and p.status = 'active' and p.stock > 0
    and noc_lang(p.card_language) = k.want_lang
    and noc_printing(p.variant) = noc_printing(k.variant)
  order by k.card_id, k.lang, k.variant, (p.condition = 'NM') desc, p.price_cents asc
$$;
grant execute on function public.binder_prices(jsonb) to anon, authenticated;

-- ─── 3. Binder "Add cards": filter "Available at Noctaris", in-stock mark, search by German/French names ───
drop function if exists public.binder_card_search(jsonb);
create or replace function public.binder_card_search(p jsonb)
returns table (id bigint, name text, number text, rarity text, image_small text, image_large text, details jsonb, category text,
  set_id bigint, set_name text, set_code text, series text, release_date date, set_total int, lang text, total bigint, in_stock boolean)
language plpgsql stable security invoker set search_path = public as $$
declare v_lang text := coalesce(p ->> 'lang', 'en'); v_stock boolean := coalesce(p ->> 'stock', '') in ('1', 'true'); v_q text := nullif(trim(coalesce(p ->> 'q', '')), ''); v_sub text := nullif(p ->> 'subtype', '');
  v_per int := least(greatest(coalesce((p ->> 'per')::int, 24), 1), 60); v_page int := greatest(coalesce((p ->> 'page')::int, 0), 0); v_sort text := coalesce(p ->> 'sort', 'release_desc');
begin
  return query
  select c.id, c.name, c.number, c.rarity, c.image_small, c.image_large, c.details, c.category,
    s.id, coalesce(s.name_noctaris, s.name), s.code, s.series, s.release_date, coalesce(s.card_count_official, s.card_count_total), s.lang,
    count(*) over (),
    exists (select 1 from products pr where pr.card_id = c.id and pr.kind = 'single' and pr.status = 'active' and pr.stock > 0 and noc_lang(pr.card_language) = v_lang)
  from tcg_cards c join tcg_sets s on s.id = c.set_id
  where c.game = 'pokemon'
    and (case when v_lang = 'ja' then s.region = 'as' and s.lang = 'ja' else s.region in ('eu', 'global') and s.lang = 'en' end)
    and (v_q is null or c.name ilike '%' || v_q || '%' or c.names::text ilike '%' || v_q || '%' or c.number = v_q or c.details ->> 'illustrator' ilike '%' || v_q || '%'
         -- official German / French / Japanese Pokémon names (pokemon_names) → same Pokédex number
         or (length(v_q) >= 3 and exists (select 1 from pokemon_names pn where (pn.de ilike v_q || '%' or pn.fr ilike v_q || '%' or pn.ja ilike v_q || '%')
                                                   and c.details -> 'dex_id' @> jsonb_build_array(pn.dex))))
    -- "Available at Noctaris": only cards we have in stock in this language
    and (not v_stock or exists (select 1 from products pr where pr.card_id = c.id and pr.kind = 'single' and pr.status = 'active' and pr.stock > 0 and noc_lang(pr.card_language) = v_lang))
    and (nullif(p ->> 'set_id', '') is null or s.id = (p ->> 'set_id')::bigint)
    and (nullif(p ->> 'rarity', '') is null or c.rarity = p ->> 'rarity')
    and (nullif(p ->> 'artist', '') is null or c.details ->> 'illustrator' ilike '%' || (p ->> 'artist') || '%')
    and (nullif(p ->> 'category', '') is null or c.category = p ->> 'category')
    and (v_sub is null or case v_sub
      when 'ex' then c.name ~ '(^|[^A-Za-z])ex$'
      when 'EX' then c.name ~ '(^|[^A-Za-z])EX$'
      when 'GX' then c.name ~ 'GX$'
      when 'V' then c.name ~ '(^|[^A-Za-z])V$'
      when 'VMAX' then c.name ~ 'VMAX$'
      when 'VSTAR' then c.name ~ 'VSTAR$'
      when 'Mega' then c.name ~ '^(M |Mega |メガ)'
      when 'LEGEND' then c.name ~ 'LEGEND'
      when 'BREAK' then c.name ~ 'BREAK$'
      when 'LvX' then c.name ~* 'LV\.? ?X$'
      else true end)
  order by
    case when v_sort = 'release_desc' then s.release_date end desc nulls last,
    case when v_sort = 'release_asc' then s.release_date end asc nulls last,
    case when v_sort = 'name_asc' then c.name end asc,
    case when v_sort = 'name_desc' then c.name end desc,
    case when v_sort = 'rarity_asc' then binder_rarity_rank(c.rarity) end asc,
    case when v_sort = 'rarity_desc' then binder_rarity_rank(c.rarity) end desc,
    case when v_sort = 'number_asc' then c.number_sort end asc nulls last,
    case when v_sort = 'dex_asc' then nullif(c.details -> 'dex_id' ->> 0, '')::int end asc nulls last,
    case when v_sort = 'dex_desc' then nullif(c.details -> 'dex_id' ->> 0, '')::int end desc nulls last,
    s.release_date desc nulls last, s.id, c.number_sort nulls last, c.number
  limit v_per offset v_page * v_per;
end $$;
grant execute on function public.binder_card_search(jsonb) to anon, authenticated;
create index if not exists products_card_stock on public.products (card_id) where kind = 'single' and status = 'active' and stock > 0;
