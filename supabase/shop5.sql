-- Noctaris shop – update 5. Run once in Supabase → SQL Editor (after shop4.sql). Safe to run again.
--   1. English names from Noctaris for Asian sets (shown with the label "Name von Noctaris").
--   2. Second image source: where a card image came from (shown on the card page).

-- Stops with a clear message if shop4.sql has not been run yet.
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'tcg_cards' and column_name = 'image_admin') then
    raise exception 'Please run shop3.sql and shop4.sql first, then shop5.sql again.';
  end if;
end $$;

-- ─── 1. Asian set names from Noctaris ──────────────────────────
alter table public.tcg_sets add column if not exists name_noctaris text;

-- Admins save the English set names from the import (only for Asian sets; the sync never touches this column).
create or replace function public.admin_set_noctaris_names(p jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not is_admin() then raise exception 'admin only'; end if;
  update tcg_sets s set name_noctaris = nullif(trim(x->>'name'), '')
  from jsonb_array_elements(p) x
  where s.id = (x->>'set_id')::bigint and s.region = 'as'
    and s.name_noctaris is distinct from nullif(trim(x->>'name'), '');
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.admin_set_noctaris_names(jsonb) from public, anon;
grant execute on function public.admin_set_noctaris_names(jsonb) to authenticated;

-- ─── 2. Where a card image comes from ──────────────────────────
-- null           = the card database's own image of exactly this printing
-- 'admin'        = set by an admin (upload or link)
-- 'pokemontcg'   = Pokémon TCG API (same English printing, second source)
-- 'lang:ja' etc. = same set and number in another Asian language (TCGdex) – labelled on the card page
alter table public.tcg_cards add column if not exists image_note text;
update public.tcg_cards set image_note = 'admin' where image_admin and image_note is null;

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
    -- Admin images always win. Otherwise the source's own image replaces a second-source image as soon as it exists.
    image_small = case when t.image_admin then t.image_small else coalesce(excluded.image_small, t.image_small) end,
    image_large = case when t.image_admin then t.image_large else coalesce(excluded.image_large, t.image_large) end,
    image_note = case when t.image_admin then t.image_note when excluded.image_small is not null or excluded.image_large is not null then null else t.image_note end,
    details = t.details || excluded.details,
    synced_at = now()
  returning t.external_id, t.id;
end $$;
revoke all on function public.tcg_upsert_cards(bigint, jsonb) from public, anon, authenticated;
grant execute on function public.tcg_upsert_cards(bigint, jsonb) to service_role;

grant update (image_small, image_large, image_admin, image_note) on public.tcg_cards to authenticated;

-- The card list view must include the new column (views keep the column list they were created with).
drop view if exists public.tcg_card_list;
create view public.tcg_card_list with (security_invoker = true) as
select c.*, p.eur_market, p.eur_low, p.eur_avg, p.eur_foil, p.converted, p.scope as price_scope,
       p.original_currency, p.source as price_source, p.source_updated_at as price_updated_at
from tcg_cards c left join tcg_prices p on p.card_id = c.id;
grant select on public.tcg_card_list to anon, authenticated;
