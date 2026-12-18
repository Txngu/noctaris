-- shop37.sql – parcel tracking (run after shop36.sql; safe to run twice). No prices, stock or order lines change.
-- The admin adds the tracking number when marking an order as shipped. Customers see it in their account
-- ("My orders") and guests on the "Track my order" page with order number + e-mail.

alter table public.orders add column if not exists tracking_number text;
alter table public.orders add column if not exists tracking_carrier text;
alter table public.orders add column if not exists tracking_url text;   -- only if one parcel needs its own link
alter table public.orders add column if not exists shipped_at timestamptz;

-- Link for every tracking number, e.g. https://<post tracking page>?code={code} – set in Admin → Shop settings
-- once the carrier is chosen. Empty = the number is shown without a link.
alter table public.shop_settings add column if not exists tracking_url_template text;
alter table public.shop_settings add column if not exists tracking_carrier text;

create or replace function public.order_shipped_at() returns trigger language plpgsql as $$
begin
  if new.status = 'shipped' and old.status is distinct from 'shipped' and new.shipped_at is null then new.shipped_at := now(); end if;
  new.tracking_number := nullif(btrim(new.tracking_number), '');
  return new;
end $$;
drop trigger if exists orders_shipped_at on public.orders;
create trigger orders_shipped_at before update on public.orders for each row execute function public.order_shipped_at();

-- Guests: order number + the e-mail used at checkout → status and tracking (nothing else: no address, no items).
create or replace function public.order_tracking(p_number bigint, p_email text)
returns table (number bigint, status text, created_at timestamptz, shipped_at timestamptz,
               tracking_number text, tracking_carrier text, tracking_link text)
language sql stable security definer set search_path = public as $$
  select o.number, o.status, o.created_at, o.shipped_at, o.tracking_number,
    coalesce(o.tracking_carrier, s.tracking_carrier),
    case when o.tracking_number is null then null
         else coalesce(o.tracking_url, replace(nullif(s.tracking_url_template, ''), '{code}', o.tracking_number)) end
  from orders o left join shop_settings s on s.id = 1
  where o.number = p_number and lower(o.email) = lower(btrim(p_email)) and length(btrim(p_email)) > 3
    and o.status <> 'pending'
  limit 1
$$;
revoke all on function public.order_tracking(bigint, text) from public;
grant execute on function public.order_tracking(bigint, text) to anon, authenticated;
