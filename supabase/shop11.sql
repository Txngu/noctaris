-- Noctaris shop11: faster admin pages. Run after shop10.sql. Safe to run more than once.
-- "Missing images" timed out (statement timeout): it counted every card of every set on each load.
-- Now only the cards without a picture are counted, using a small index that contains just those cards.

create index if not exists tcg_cards_no_image on public.tcg_cards (set_id)
  where image_small is null and image_large is null;

drop view if exists public.tcg_missing_images;
create view public.tcg_missing_images with (security_invoker = true) as
select s.id as set_id, s.game, s.region, s.lang, s.external_id, s.code, s.name, s.names,
       m.missing,
       greatest(coalesce(s.cards_available, 0), m.missing)::int as total
from (
  select c.set_id, count(*)::int as missing
  from public.tcg_cards c
  where c.image_small is null and c.image_large is null
  group by c.set_id
) m
join public.tcg_sets s on s.id = m.set_id;
grant select on public.tcg_missing_images to authenticated;

-- Admin product list: quick filters and sorting
create index if not exists products_updated on public.products (updated_at desc);
create index if not exists products_stock on public.products (stock);
create index if not exists products_set_name on public.products (set_name);
