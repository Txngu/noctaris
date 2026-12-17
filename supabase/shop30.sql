-- shop30.sql – faster product lists (Einzelkarten, search, home) (run after shop29.sql; safe to run twice).
-- The list view counted reviews and sales once PER PRODUCT (2,000+ small queries per page load).
-- Now both are counted once for all products. Same columns, same numbers – only faster. No data is changed.

create index if not exists order_items_product on public.order_items (product_id);
create index if not exists reviews_product_approved on public.reviews (product_id) where approved;

-- sold pieces per product (paid or shipped orders), all at once; security definer like product_sold()
create or replace function public.product_sales()
returns table (product_id uuid, sold int) language sql stable security definer set search_path = public as $$
  select i.product_id, sum(i.qty)::int from order_items i join orders o on o.id = i.order_id
   where o.status in ('paid', 'shipped') group by i.product_id
$$;
grant execute on function public.product_sales() to anon, authenticated, service_role;

create or replace view public.product_cards with (security_invoker = true) as
select p.*,
  rv.avg_rating as rating_avg,
  coalesce(rv.n, 0)::int as rating_count,
  coalesce(ps.sold, 0)::int as sold_count,
  coalesce(c.image_small, c.image_large, rc.image_small, rc.image_large) as card_image,
  coalesce(c.image_large, c.image_small, rc.image_large, rc.image_small) as card_image_large,
  case
    when c.image_small is not null or c.image_large is not null then
      case when c.image_note like 'lang:%' then substr(c.image_note, 6) when s.region = 'as' then s.lang else 'en' end
    when rc.id is not null then case when rs.region = 'as' then rs.lang else 'en' end
  end as card_image_lang
from products p
left join (select r.product_id, round(avg(r.rating)::numeric, 1) as avg_rating, count(*) as n from reviews r where r.approved group by r.product_id) rv on rv.product_id = p.id
left join public.product_sales() ps on ps.product_id = p.id
left join tcg_cards c on c.id = p.card_id
left join tcg_sets s on s.id = c.set_id
left join tcg_cards rc on rc.id = p.ref_card_id
left join tcg_sets rs on rs.id = rc.set_id;
grant select on public.product_cards to anon, authenticated;
