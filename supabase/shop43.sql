-- ════════════════════════════════════════════════════════════════
-- shop43 – Wishlist demand for admins (owner, 30 Dec 2026)
--   "This card is wishlisted x times" – counts only. No names, e-mails or user IDs ever leave the database:
--   the function adds up the wishlists itself and returns numbers per card / product.
--   Two sources: the shop wishlist (products, heart button) and wanted cards in the collection
--   (card database). Copies of the same card are counted together; a person counts once per card.
--   Admins only (is_admin() inside – with 2-step login required, only code-confirmed sessions).
--   Read only, creates nothing else, can be run twice.
-- ════════════════════════════════════════════════════════════════

create or replace function public.admin_wishlist_demand()
returns table (
  key text, card_id bigint, product_id uuid, slug text, name text, set_name text, card_number text, game text, kind text,
  image text, langs text[], wished int, wanted int, wanted_qty int, stock int, min_price_cents int, last_at timestamptz
)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return query
  with w as (                       -- shop wishlist: one row per person + product
    select wl.user_id, wl.created_at, p.id as pid, p.card_id as cid, p.card_language
    from wishlist wl join products p on p.id = wl.product_id
  ),
  wish_card as (                    -- per card: how many different people wished any copy of it
    select cid, count(distinct user_id)::int as n, max(created_at) as last_at, array_agg(distinct card_language) filter (where card_language is not null) as langs
    from w where cid is not null group by cid
  ),
  wish_prod as (                    -- products without a card (sealed, accessories …)
    select pid, count(distinct user_id)::int as n, max(created_at) as last_at
    from w where cid is null group by pid
  ),
  want_card as (                    -- wanted cards in the collection
    select cw.card_id as cid, count(distinct cw.user_id)::int as n, coalesce(sum(greatest(cw.quantity, 1)), 0)::int as qty, max(cw.created_at) as last_at
    from collection_wants cw group by cw.card_id
  ),
  cards as (select cid from wish_card union select cid from want_card),
  ours as (                         -- what we have of each card right now
    select p.card_id as cid, sum(greatest(p.stock, 0))::int as stock,
           min(p.price_cents) filter (where p.stock > 0 and p.status <> 'draft')::int as min_price,
           (array_agg(p.slug order by (p.stock > 0) desc, p.price_cents))[1] as slug
    from products p where p.card_id in (select cid from cards) and p.status <> 'draft' group by p.card_id
  )
  select 'c' || c.cid, c.cid, null::uuid, o.slug, coalesce(tc.name, '?'), ts.name, tc.number, tc.game, 'single',
         tc.image_small, coalesce(wc.langs, '{}'), coalesce(wc.n, 0), coalesce(wa.n, 0), coalesce(wa.qty, 0),
         coalesce(o.stock, 0), o.min_price, greatest(wc.last_at, wa.last_at)
  from cards c
  left join wish_card wc on wc.cid = c.cid
  left join want_card wa on wa.cid = c.cid
  left join tcg_cards tc on tc.id = c.cid
  left join tcg_sets ts on ts.id = tc.set_id
  left join ours o on o.cid = c.cid
  union all
  select 'p' || p.id, null, p.id, p.slug, coalesce(p.name_en, p.name_de), p.set_name, p.card_number, p.game, p.kind,
         (p.images)[1], case when coalesce(p.card_language, p.product_language) is null then '{}'::text[] else array[coalesce(p.card_language, p.product_language)] end,
         wp.n, 0, 0, greatest(p.stock, 0), case when p.stock > 0 then p.price_cents end, wp.last_at
  from wish_prod wp join products p on p.id = wp.pid;
end $$;
revoke all on function public.admin_wishlist_demand() from public, anon;
grant execute on function public.admin_wishlist_demand() to authenticated;
