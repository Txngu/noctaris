-- shop36.sql – cart: bought items leave the account cart as soon as Stripe confirms the payment
-- (run after shop35.sql; safe to run twice). Changes no prices, no stock rules, no orders.
--
-- Before: the cart was only emptied on the thank-you page. If that page was not reached, or it ran before the
-- account cart had loaded, the bought cards came back into the cart (cards with more than one copy in stock
-- stayed buyable, so nothing removed them).

-- Removes the bought quantity of each product from the buyer's account cart (line deleted when nothing is left).
create or replace function public.cart_remove_bought(p_order uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_user uuid;
begin
  select user_id into v_user from orders where id = p_order;
  if v_user is null then return; end if; -- guest order: the guest cart lives in the browser only
  update cart_items c set qty = c.qty - i.qty, updated_at = now()
    from (select product_id, sum(qty)::int qty from order_items where order_id = p_order group by product_id) i
   where c.user_id = v_user and c.product_id = i.product_id and c.qty > i.qty;
  delete from cart_items c using (select distinct product_id from order_items where order_id = p_order) i
   where c.user_id = v_user and c.product_id = i.product_id
     and c.qty <= coalesce((select sum(qty) from order_items x where x.order_id = p_order and x.product_id = c.product_id), 0);
end $$;
revoke all on function public.cart_remove_bought(uuid) from public, anon, authenticated;
grant execute on function public.cart_remove_bought(uuid) to service_role;

-- Same as shop35.sql, plus the cart clean-up (still: stock reduced exactly once, storage places allocated once).
create or replace function public.order_paid(p_order uuid, p_session text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update orders set status = 'paid' where id = p_order and status = 'pending' and stripe_session_id = p_session;
  if not found then return; end if; -- already handled or unknown → never reduce stock twice
  perform set_config('noctaris.reason', 'order', true);
  perform set_config('noctaris.order', p_order::text, true);
  update products p set stock = greatest(0, p.stock - i.qty), updated_at = now()
  from (select product_id, sum(qty)::int qty from order_items where order_id = p_order group by product_id) i
  where i.product_id = p.id;
  perform allocate_order(p_order);
  perform cart_remove_bought(p_order);
end $$;
revoke all on function public.order_paid(uuid, text) from public, anon, authenticated;
grant execute on function public.order_paid(uuid, text) to service_role;

-- Paying again after going back from the payment page: the customer's own earlier, unpaid payment page still
-- held the pieces for 31 minutes, so the second try said "only 0 left". The customer's OWN pending holds
-- (same e-mail) no longer count against them; for every other customer they still count.
-- Same function as shop9.sql otherwise.
create or replace function public.hold_stock(p_order uuid, p_lines jsonb, p_minutes int default 30)
returns table (product_id uuid, available int, ok boolean)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare l jsonb; free int; bad boolean := false; v_email text;
begin
  select lower(email) into v_email from orders where id = p_order;
  -- one checkout at a time per product: lock the product rows in a fixed order
  perform 1 from products p where p.id in (select (x->>'product_id')::uuid from jsonb_array_elements(p_lines) x) order by p.id for update;
  delete from stock_holds where expires_at <= now();
  for l in select * from jsonb_array_elements(p_lines) loop
    select p.stock - coalesce((select sum(h.qty) from stock_holds h join orders o on o.id = h.order_id
                                where h.product_id = p.id and h.order_id <> p_order
                                  and not (o.status = 'pending' and v_email is not null and lower(o.email) = v_email)), 0)
      into free from products p where p.id = (l->>'product_id')::uuid;
    product_id := (l->>'product_id')::uuid; available := greatest(0, coalesce(free, 0)); ok := coalesce(free, 0) >= (l->>'qty')::int;
    if not ok then bad := true; end if;
    return next;
  end loop;
  if not bad then
    insert into stock_holds (order_id, product_id, qty, expires_at)
    select p_order, (x->>'product_id')::uuid, (x->>'qty')::int, now() + make_interval(mins => p_minutes)
    from jsonb_array_elements(p_lines) x
    on conflict (order_id, product_id) do update set qty = excluded.qty, expires_at = excluded.expires_at;
  end if;
end $$;
revoke all on function public.hold_stock(uuid, jsonb, int) from public, anon, authenticated;
grant execute on function public.hold_stock(uuid, jsonb, int) to service_role;
