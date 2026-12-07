-- Noctaris shop – update 9. Run once in Supabase → SQL Editor (after shop8.sql). Safe to run again.
--   1. Support tickets
--   2. Shop settings: minimum price for the normal Single Cards list
--   3. Stock reserved for 30 minutes while a customer is paying
--   4. Admin inventory per set (helper view)

do $$ begin
  if not exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'cart_items') then
    raise exception 'Please run shop8.sql first, then shop9.sql again.';
  end if;
end $$;

-- ─── 1. Support tickets ───────────────────────────────────────
create table if not exists public.support_tickets (
  id bigint generated always as identity primary key,
  number text unique,
  client_key uuid not null unique,                  -- same form sent twice = same ticket
  user_id uuid references auth.users on delete set null,
  name text not null check (length(name) between 2 and 80),
  email text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  topic text not null check (topic in ('order','payment','shipping','product','account','other')),
  order_ref text check (order_ref is null or length(order_ref) <= 40),
  message text not null check (length(message) between 5 and 4000),
  status text not null default 'open' check (status in ('open','answered','closed')),
  email_status text not null default 'not_configured' check (email_status in ('not_configured','pending','sent','failed')),
  email_error text,
  admin_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.support_tickets enable row level security;
drop policy if exists "own tickets" on public.support_tickets;
drop policy if exists "admin tickets" on public.support_tickets;
create policy "own tickets" on public.support_tickets for select using (user_id = auth.uid());
create policy "admin tickets" on public.support_tickets for all using (is_admin()) with check (is_admin());
grant select on public.support_tickets to authenticated;
grant update (status, admin_note, updated_at) on public.support_tickets to authenticated;

-- Customers (and guests) create tickets only through this function: it sets the account, the ticket
-- number and ignores a second submit of the same form.
create or replace function public.create_support_ticket(p_key uuid, p_name text, p_email text, p_topic text, p_order text, p_message text)
returns table (number text, created boolean)
language plpgsql security definer set search_path = public as $$
declare t support_tickets%rowtype;
begin
  select * into t from support_tickets s where s.client_key = p_key;
  if found then return query select t.number, false; return; end if;
  -- simple flood protection: max 5 tickets per e-mail address per hour
  if (select count(*) from support_tickets s where lower(s.email) = lower(trim(p_email)) and s.created_at > now() - interval '1 hour') >= 5 then
    raise exception 'too many tickets';
  end if;
  insert into support_tickets (client_key, user_id, name, email, topic, order_ref, message)
  values (p_key, auth.uid(), trim(p_name), lower(trim(p_email)), p_topic, nullif(trim(coalesce(p_order, '')), ''), trim(p_message))
  returning * into t;
  update support_tickets s set number = 'NOC-' || to_char(now(), 'YYMM') || '-' || lpad(t.id::text, 5, '0') where s.id = t.id
  returning s.number into t.number;
  return query select t.number, true;
end $$;
revoke all on function public.create_support_ticket(uuid, text, text, text, text, text) from public;
grant execute on function public.create_support_ticket(uuid, text, text, text, text, text) to anon, authenticated;

-- ─── 2. Shop settings ─────────────────────────────────────────
-- Single cards cheaper than this (in cents) are not shown in the normal Single Cards list (they stay for sale).
alter table public.shop_settings add column if not exists singles_min_cents int not null default 100 check (singles_min_cents >= 0);

-- ─── 3. Stock held while paying (30 min = lifetime of the Stripe payment page) ─────
create table if not exists public.stock_holds (
  order_id uuid not null references public.orders on delete cascade,
  product_id uuid not null references public.products on delete cascade,
  qty int not null check (qty > 0),
  expires_at timestamptz not null,
  primary key (order_id, product_id)
);
alter table public.stock_holds enable row level security; -- only the server (service role) touches holds
create index if not exists stock_holds_product on public.stock_holds (product_id, expires_at);

-- Stock free for a new checkout = stock minus active holds of other orders.
create or replace function public.available_stock(p_product uuid, p_order uuid default null)
returns int language sql stable security definer set search_path = public as $$
  select greatest(0, p.stock - coalesce((
    select sum(h.qty) from stock_holds h
    where h.product_id = p.id and h.expires_at > now() and h.order_id is distinct from p_order), 0))::int
  from products p where p.id = p_product;
$$;

-- Called by the checkout function: checks every line against free stock and holds it. All or nothing.
create or replace function public.hold_stock(p_order uuid, p_lines jsonb, p_minutes int default 30)
returns table (product_id uuid, available int, ok boolean)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare l jsonb; free int; bad boolean := false;
begin
  -- one checkout at a time per product: lock the product rows in a fixed order
  perform 1 from products p where p.id in (select (x->>'product_id')::uuid from jsonb_array_elements(p_lines) x) order by p.id for update;
  delete from stock_holds where expires_at <= now();
  for l in select * from jsonb_array_elements(p_lines) loop
    select p.stock - coalesce((select sum(h.qty) from stock_holds h where h.product_id = p.id and h.order_id <> p_order), 0)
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
revoke all on function public.available_stock(uuid, uuid) from public;
grant execute on function public.available_stock(uuid, uuid) to anon, authenticated, service_role;

-- Release a hold (payment page expired or cancelled).
create or replace function public.release_stock(p_order uuid) returns void
language sql security definer set search_path = public as $$ delete from stock_holds where order_id = p_order; $$;
revoke all on function public.release_stock(uuid) from public, anon, authenticated;
grant execute on function public.release_stock(uuid) to service_role;

-- When an order is paid, its hold is no longer needed (order_paid deducts the stock once, as before).
create or replace function public.clear_hold_on_paid() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('paid','cancelled','refunded') and old.status is distinct from new.status then delete from stock_holds where order_id = new.id; end if;
  return new;
end $$;
drop trigger if exists clear_hold_on_paid on public.orders;
create trigger clear_hold_on_paid after update of status on public.orders for each row execute function public.clear_hold_on_paid();

-- ═══ 4. Admin inventory per TCG → set → card ═══════════════════════════════
-- Sets of one game with how many of their cards we have in stock.
create or replace function public.admin_inventory_sets(p_game text)
returns table (set_id bigint, name text, name_noctaris text, code text, region text, lang text, release_date date,
               logo_url text, cards int, cards_listed int, cards_in_stock int, units int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not allowed'; end if;
  return query
  select s.id, s.name, s.name_noctaris, s.code, s.region, s.lang, s.release_date, s.logo_url,
    (select count(*)::int from tcg_cards c where c.set_id = s.id),
    coalesce(x.listed, 0), coalesce(x.instock, 0), coalesce(x.units, 0)
  from tcg_sets s
  left join lateral (
    select count(distinct p.card_id)::int listed,
           count(distinct p.card_id) filter (where p.stock > 0)::int instock,
           coalesce(sum(p.stock), 0)::int units
    from products p join tcg_cards c on c.id = p.card_id where c.set_id = s.id
  ) x on true
  where s.game = p_game
  order by s.release_date desc nulls last, s.name;
end $$;

-- All cards of one set, each with the shop products linked to it (empty list = not in the shop yet).
create or replace function public.admin_inventory_cards(p_set bigint)
returns table (card_id bigint, number text, number_sort int, name text, rarity text, image_small text, products jsonb)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not allowed'; end if;
  return query
  select c.id, c.number, c.number_sort, c.name, c.rarity, c.image_small,
    coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'sku', p.sku, 'kind', p.kind, 'language', p.card_language,
        'condition', p.condition, 'variant', p.variant, 'grader', p.grader, 'grade', p.grade, 'stock', p.stock,
        'status', p.status, 'price_cents', p.price_cents) order by p.card_language, p.condition)
      from products p where p.card_id = c.id), '[]'::jsonb)
  from tcg_cards c where c.set_id = p_set
  order by c.number_sort nulls last, c.number, c.name;
end $$;

-- +/- stock. Never below 0; every change lands in the stock history (reason "manual", with the admin).
create or replace function public.admin_adjust_stock(p_product uuid, p_delta int) returns int
language plpgsql security definer set search_path = public as $$
declare v int;
begin
  if not is_admin() then raise exception 'not allowed'; end if;
  perform set_config('noctaris.reason', 'manual', true);
  update products set stock = stock + p_delta, updated_at = now() where id = p_product and stock + p_delta >= 0 returning stock into v;
  if v is null then
    if exists (select 1 from products where id = p_product) then raise exception 'stock below 0'; end if;
    raise exception 'product not found';
  end if;
  return v;
end $$;

-- Put a card from the database into stock. If the same card already exists in that language, condition and
-- variant, its stock goes up – never a second record.
create or replace function public.admin_add_card_stock(p_card bigint, p_lang text, p_condition text, p_variant text,
  p_price int, p_qty int) returns uuid
language plpgsql security definer set search_path = public as $$
declare c tcg_cards; s tcg_sets; v_id uuid;
begin
  if not is_admin() then raise exception 'not allowed'; end if;
  if coalesce(p_qty, 0) < 1 then raise exception 'qty must be at least 1'; end if;
  select * into c from tcg_cards where id = p_card;
  if not found then raise exception 'card not found'; end if;
  select * into s from tcg_sets where id = c.set_id;
  perform set_config('noctaris.reason', 'manual', true);
  select id into v_id from products
   where card_id = p_card and kind = 'single' and coalesce(card_language, '') = coalesce(p_lang, '')
     and coalesce(condition, '') = coalesce(p_condition, '') and coalesce(variant, '') = coalesce(nullif(trim(p_variant), ''), '')
   order by created_at limit 1 for update;
  if v_id is not null then
    update products set stock = stock + p_qty, price_cents = coalesce(p_price, price_cents), updated_at = now() where id = v_id;
    return v_id;
  end if;
  insert into products (slug, game, kind, status, name_de, set_name, set_code, card_language, price_cents, card_id,
                        card_number, rarity, condition, variant, stock)
  values (trim(both '-' from lower(regexp_replace(c.name, '[^a-zA-Z0-9]+', '-', 'g'))) || '-' || substr(md5(random()::text || clock_timestamp()::text), 1, 6),
          c.game, 'single', 'active', c.name, coalesce(s.name_noctaris, s.name), s.code, p_lang, coalesce(p_price, 0), c.id,
          c.number, c.rarity, p_condition, nullif(trim(p_variant), ''), p_qty)
  returning id into v_id;
  return v_id;
end $$;

revoke all on function public.admin_inventory_sets(text) from public, anon;
revoke all on function public.admin_inventory_cards(bigint) from public, anon;
revoke all on function public.admin_adjust_stock(uuid, int) from public, anon;
revoke all on function public.admin_add_card_stock(bigint, text, text, text, int, int) from public, anon;
grant execute on function public.admin_inventory_sets(text) to authenticated;
grant execute on function public.admin_inventory_cards(bigint) to authenticated;
grant execute on function public.admin_adjust_stock(uuid, int) to authenticated;
grant execute on function public.admin_add_card_stock(bigint, text, text, text, int, int) to authenticated;
