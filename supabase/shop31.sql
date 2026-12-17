-- shop31.sql – Riftbound import from the admin page + removal of Lorcana and Digimon
-- (run after shop30.sql; safe to run twice). Products, stock, prices and orders are not touched.

-- 1) Riftbound: the weekly GitHub job is blocked by the Riftcodex server (HTTP 403 for GitHub's computers),
--    so the admin page loads it from the browser and saves it with this function (admins only).
create or replace function public.catalog_import_set(p_game text, p_set jsonb, p_cards jsonb)
returns bigint language plpgsql security definer set search_path = public as $$
declare sid bigint;
begin
  if not (is_admin() or coalesce(auth.role(), '') = 'service_role') then raise exception 'admins only'; end if;
  if p_game not in ('riftbound') then raise exception 'game % is not imported this way', p_game; end if;
  insert into tcg_sets (game, region, lang, external_id, code, name, release_date, card_count_official, card_count_total)
  values (p_game, coalesce(p_set->>'region', 'global'), coalesce(p_set->>'lang', 'en'), p_set->>'external_id', p_set->>'code', p_set->>'name',
          nullif(p_set->>'release_date', '')::date, nullif(p_set->>'card_count', '')::int, nullif(p_set->>'card_count', '')::int)
  on conflict (game, region, lang, external_id) do update
     set name = excluded.name, code = excluded.code, release_date = coalesce(excluded.release_date, tcg_sets.release_date),
         card_count_official = coalesce(excluded.card_count_official, tcg_sets.card_count_official),
         card_count_total = coalesce(excluded.card_count_total, tcg_sets.card_count_total)
  returning id into sid;
  insert into tcg_cards (set_id, game, external_id, number, number_sort, name, rarity, category, image_small, image_large, details)
  select sid, p_game, c->>'external_id', c->>'number', nullif(c->>'number_sort', '')::int, c->>'name', c->>'rarity', c->>'category',
         c->>'image_small', c->>'image_large', coalesce(c->'details', '{}'::jsonb)
    from jsonb_array_elements(coalesce(p_cards, '[]'::jsonb)) c
   where c->>'external_id' is not null
  on conflict (set_id, external_id) do update
     set number = excluded.number, number_sort = excluded.number_sort, name = excluded.name, rarity = excluded.rarity,
         category = excluded.category, details = excluded.details,
         image_small = coalesce(tcg_cards.image_small, excluded.image_small),   -- a picture we already have stays
         image_large = coalesce(tcg_cards.image_large, excluded.image_large);
  update tcg_sets set cards_available = (select count(*) from tcg_cards where set_id = sid) where id = sid;
  return sid;
end $$;
revoke all on function public.catalog_import_set(text, jsonb, jsonb) from public, anon;
grant execute on function public.catalog_import_set(text, jsonb, jsonb) to authenticated, service_role;

-- 2) Lorcana and Digimon are not sold: remove their card database (12,000+ cards) to keep the free database small.
--    Only cards nobody uses (no product, binder, collection, wishlist, featured card or restock e-mail).
--    They can be loaded again any time by the card sync if ever needed.
delete from public.tcg_cards c
 where c.game in ('lorcana', 'digimon')
   and not exists (select 1 from public.products p where p.card_id = c.id or p.ref_card_id = c.id)
   and not exists (select 1 from public.collection_items x where x.card_id = c.id)
   and not exists (select 1 from public.collection_wants x where x.card_id = c.id)
   and not exists (select 1 from public.binder_slots x where x.card_id = c.id)
   and not exists (select 1 from public.binder_cards x where x.card_id = c.id)
   and not exists (select 1 from public.featured_cards x where x.card_id = c.id)
   and not exists (select 1 from public.restock_notifications x where x.card_id = c.id);
delete from public.tcg_sets s where s.game in ('lorcana', 'digimon') and not exists (select 1 from public.tcg_cards c where c.set_id = s.id);
