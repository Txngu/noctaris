-- ════════════════════════════════════════════════════════════════
-- shop39 – Production-readiness audit fixes (28 Dec 2026). Non-destructive, safe to run twice.
--  1. Paid orders without enough stock are flagged for review (no silent overselling) – audit R-1.
--  2. Market prices (old data from earlier card sources) are no longer readable by the public – audit S-2.
--     Nothing is deleted; customers never saw them (only Noctaris selling prices are shown).
--  3. Flood protection for the public forms (contact, event sign-up) – audit S-4.
--  4. Size and type limits on the picture storage buckets – audit S-5.
-- ════════════════════════════════════════════════════════════════

-- ── 1. Paid but not enough stock → "needs review" instead of silently clamping stock at 0 ──────────────
alter table public.orders add column if not exists needs_review boolean not null default false;
create index if not exists orders_needs_review_idx on public.orders (created_at desc) where needs_review;

create or replace function public.order_paid(p_order uuid, p_session text)
returns void language plpgsql security definer set search_path = public as $$
declare v_short text;
begin
  update orders set status = 'paid' where id = p_order and status = 'pending' and stripe_session_id = p_session;
  if not found then return; end if; -- already handled or unknown → never reduce stock twice
  -- Lock the products of this order, then check: can every line still be served from stock?
  perform 1 from products p where p.id in (select product_id from order_items where order_id = p_order) order by p.id for update;
  select string_agg(format('%s: ordered %s, in stock %s', coalesce(p.sku, p.slug), i.qty, p.stock), '; ')
    into v_short
  from (select product_id, sum(qty)::int qty from order_items where order_id = p_order group by product_id) i
  join products p on p.id = i.product_id
  where p.stock < i.qty;
  if v_short is not null then
    -- The money is taken, so the order stays "paid" – but it must be checked (refund or partial delivery) by the admin.
    update orders set needs_review = true,
      payment_note = left(concat_ws(' | ', payment_note, 'Paid, but not enough stock – check and refund if needed: ' || v_short), 1000)
    where id = p_order;
  end if;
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

-- ── 2. Market prices: admin only (the public card views join them and simply get no price) ───────────────
drop policy if exists "read prices" on public.tcg_prices;
drop policy if exists "admin read prices" on public.tcg_prices;
create policy "admin read prices" on public.tcg_prices for select using (public.is_admin());
drop policy if exists "read history" on public.tcg_price_history;
drop policy if exists "admin read history" on public.tcg_price_history;
create policy "admin read history" on public.tcg_price_history for select using (public.is_admin());
-- Keep the SELECT right: the public card view (tcg_card_list) joins this table – the policy above returns no rows,
-- so visitors get the cards without prices (revoking the right would break the whole card database page).
grant select on public.tcg_prices, public.tcg_price_history to anon, authenticated;

-- ── 3. Flood protection for public forms (same rule as support tickets: max 5 per e-mail per hour) ──────
create or replace function public.form_flood_check() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  execute format('select count(*) from %I.%I where lower(email) = lower($1) and created_at > now() - interval ''1 hour''', TG_TABLE_SCHEMA, TG_TABLE_NAME)
    into n using new.email;
  if n >= 5 then raise exception 'too many requests' using errcode = 'P0001'; end if;
  -- and at most 200 per hour in total, so one script with many addresses cannot fill the table
  execute format('select count(*) from %I.%I where created_at > now() - interval ''1 hour''', TG_TABLE_SCHEMA, TG_TABLE_NAME) into n;
  if n >= 200 then raise exception 'too many requests' using errcode = 'P0001'; end if;
  return new;
end $$;
revoke all on function public.form_flood_check() from public, anon, authenticated;
drop trigger if exists contact_flood on public.contact_messages;
create trigger contact_flood before insert on public.contact_messages for each row execute function public.form_flood_check();
drop trigger if exists signup_flood on public.event_signups;
create trigger signup_flood before insert on public.event_signups for each row execute function public.form_flood_check();
create index if not exists contact_messages_email_time_idx on public.contact_messages (lower(email), created_at desc);
create index if not exists event_signups_email_time_idx on public.event_signups (lower(email), created_at desc);

-- ── 4. Picture buckets: max 10 MB, pictures only (no SVG – it can carry scripts) ──────────────────────────
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'storage' and table_name = 'buckets' and column_name = 'file_size_limit') then
    update storage.buckets set file_size_limit = 10485760,
      allowed_mime_types = array['image/webp', 'image/jpeg', 'image/png', 'image/avif']
    where id in ('product-images', 'card-images');
  end if;
end $$;
