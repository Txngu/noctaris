-- shop32.sql – "You might also like", automatic featured cards, sold items for packing
-- (run after shop31.sql; safe to run twice). No stock, price or order data is changed by this file.

-- ─── 1) You might also like ─────────────────────────────────────────────────────────────────────
-- Not random any more. Only products in stock, same game and same kind (single / graded / sealed).
--  • Everyone: same set first, then the same era (series, or released within a year), then a similar price.
--  • Logged-in buyers with paid orders: also their own taste – the price range they usually buy
--    (cheap or expensive cards) and the rarities they buy most (e.g. full arts).
-- Returns product ids, best first. A little variety so the list is not always identical.
create or replace function public.recommend_products(p_product uuid, p_limit int default 10)
returns table (product_id uuid) language sql stable security definer set search_path = public as $$
  with base as (
    select p.id, p.game, p.kind, p.set_name, p.price_cents, p.rarity, s.series, s.release_date
      from products p left join tcg_cards c on c.id = p.card_id left join tcg_sets s on s.id = c.set_id
     where p.id = p_product
  ),
  bought as (                    -- this customer's own paid purchases (none for guests)
    select i.unit_cents, pr.rarity
      from orders o join order_items i on i.order_id = o.id left join products pr on pr.id = i.product_id
     where auth.uid() is not null and o.user_id = auth.uid() and o.status in ('paid', 'shipped')
  ),
  taste as (
    select percentile_cont(0.5) within group (order by unit_cents) as median_cents,
           (select rarity from bought where rarity is not null group by rarity order by count(*) desc limit 1) as top_rarity,
           count(*) as n
      from bought
  ),
  cand as (
    select p.id, p.set_name, p.price_cents, p.rarity, s.series, s.release_date
      from products p
      join base b on p.game = b.game
       and (case when p.kind in ('single', 'graded') then p.kind else 'sealed' end) = (case when b.kind in ('single', 'graded') then b.kind else 'sealed' end)
      left join tcg_cards c on c.id = p.card_id left join tcg_sets s on s.id = c.set_id
     where p.id <> b.id and p.stock > 0 and p.status in ('active', 'preorder')
       and p.sku not like '%~dup-%'
  )
  select c.id
    from cand c cross join base b cross join taste t
   order by
     (case when c.set_name is not null and c.set_name = b.set_name then 3 else 0 end)
   + (case when c.series is not null and c.series = b.series then 2
           when c.release_date is not null and b.release_date is not null and abs(c.release_date - b.release_date) <= 365 then 1.5 else 0 end)
   -- price: the customer's usual price if known, otherwise close to this product's price
   + 3 * greatest(0, 1 - abs(ln(greatest(c.price_cents, 1)::numeric / greatest(coalesce(t.median_cents, b.price_cents), 1))) / ln(4))
   + (case when t.n > 0 and c.rarity is not null and c.rarity = t.top_rarity then 2
           when c.rarity is not null and c.rarity = b.rarity then 1 else 0 end)
   + random() * 0.6
     desc
   limit greatest(1, least(coalesce(p_limit, 10), 24));
$$;
grant execute on function public.recommend_products(uuid, int) to anon, authenticated;

-- ─── 2) Card Sets page: One Piece showed "0 cards" ──────────────────────────────────────────────
-- Its source gives no official card count per set, so the total now also uses the cards we really have.
create or replace view public.tcg_game_stats with (security_invoker = true) as
select g.*,
  (select count(*) from tcg_sets s where s.game = g.id)::int as set_count,
  (select coalesce(sum(greatest(coalesce(s.cards_available, 0), coalesce(s.card_count_total, 0))), 0) from tcg_sets s where s.game = g.id)::int as card_count,
  (select max(finished_at) from tcg_sync_runs r where r.source = g.id and r.ok) as last_sync
from tcg_games g;

-- ─── 3) Home banner: automatic featured cards ───────────────────────────────────────────────────
-- The most expensive Pokémon single we have in stock from each of the newest sets (one card per set,
-- newest set first) – e.g. Mega Rayquaza (Delta Reign), Lugia (30th Celebration), Mega Darkrai (Pitch Black).
-- No gold (Hyper Rare) cards, no bulk. Cards the admin hid (featured_cards.visible = false) are skipped.
create or replace function public.featured_auto(p_limit int default 3)
returns table (product_id uuid, slug text, card_id bigint, name text, image text, set_id bigint, set_name text, release_date date, price_cents int)
language sql stable security definer set search_path = public as $$
  with best as (
    select distinct on (s.id)
           p.id as product_id, p.slug, c.id as card_id, coalesce(p.name_en, p.name_de) as name,
           coalesce(c.image_large, c.image_small, p.images[1]) as image, s.id as set_id,
           coalesce(s.names->>'en', s.name_noctaris, s.name) as set_name, s.release_date, p.price_cents
      from products p
      join tcg_cards c on c.id = p.card_id
      join tcg_sets s on s.id = c.set_id
     where p.game = 'pokemon' and p.kind = 'single' and p.status = 'active' and p.stock > 0
       and coalesce(p.sku, '') not like 'BULK:%' and coalesce(p.sku, '') not like '%~dup-%'
       and coalesce(p.rarity, c.rarity, '') !~* '(hyper|gold)'
       and coalesce(c.image_large, c.image_small, p.images[1]) is not null
       and s.release_date is not null
       and not exists (select 1 from featured_cards f where f.card_id = c.id and not f.visible)
     order by s.id, p.price_cents desc
  )
  select * from best order by release_date desc, price_cents desc limit greatest(1, least(coalesce(p_limit, 3), 12));
$$;
grant execute on function public.featured_auto(int) to anon, authenticated;
