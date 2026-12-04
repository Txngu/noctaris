-- ════════════════════════════════════════════════════════════════
-- Noctaris – inventory, Excel import, binders (run after shop2.sql)
-- Safe to re-run.
-- ════════════════════════════════════════════════════════════════

-- ─── 1. All 7 games in the shop ─────────────────────────────────
alter table public.products drop constraint if exists products_game_check;
alter table public.products add constraint products_game_check
  check (game in ('pokemon','onepiece','magic','yugioh','lorcana','digimon','riftbound','accessories'));
alter table public.events drop constraint if exists events_game_check;
alter table public.events add constraint events_game_check
  check (game is null or game in ('pokemon','onepiece','magic','yugioh','lorcana','digimon','riftbound'));

-- Grading companies come from the inventory file (PSA, BGS, CGC, PCA, ACE, Collect Aura …).
alter table public.products drop constraint if exists products_grader_check;

-- ─── 2. Product fields used by the import ───────────────────────
alter table public.products add column if not exists sku text;           -- stable id from the Excel file
alter table public.products add column if not exists set_code text;      -- printed set code (SSP, M2a, OP-14 …)
alter table public.products add column if not exists variant text;       -- Normal, Holo, Reverse Holo, Full Art …
alter table public.products add column if not exists brand text;         -- accessories (only if known)
alter table public.products add column if not exists grade_label text;   -- "Gem Mint", "Pristine" …
alter table public.products add column if not exists cert_number text;   -- grading certificate
create unique index if not exists products_sku_key on public.products (sku);

-- Internal data – admins only, never visible in the shop.
create table if not exists public.product_private (
  product_id uuid primary key references public.products on delete cascade,
  cost_cents int,          -- EK / purchase price
  location text,           -- Lagerplatz
  owner text,              -- Eigentümer
  notes text,              -- Notizen
  source_sheet text,       -- sheet the row came from
  updated_at timestamptz not null default now()
);

-- Product view: also the card image for single cards without own photos.
drop view if exists public.product_cards;
create view public.product_cards with (security_invoker = true) as
select p.*,
  (select round(avg(r.rating)::numeric, 1) from reviews r where r.product_id = p.id and r.approved) as rating_avg,
  (select count(*) from reviews r where r.product_id = p.id and r.approved)::int as rating_count,
  public.product_sold(p.id) as sold_count,
  (select coalesce(c.image_small, c.image_large) from tcg_cards c where c.id = p.card_id) as card_image
from products p;

-- ─── 3. Imports and stock history ───────────────────────────────
create table if not exists public.inventory_imports (
  id uuid primary key default gen_random_uuid(),
  file_name text not null,
  mode text not null check (mode in ('add','update','stock','sync')),
  stock_mode text not null check (stock_mode in ('set','add')),
  created_by uuid references auth.users on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  summary jsonb not null default '{}'
);

create table if not exists public.inventory_movements (
  id bigint generated always as identity primary key,
  product_id uuid references public.products on delete set null,
  product_name text,
  sku text,
  qty_before int not null,
  qty_after int not null,
  diff int generated always as (qty_after - qty_before) stored,
  reason text not null,    -- import, manual, order, cancel, refund
  import_id uuid references public.inventory_imports on delete set null,
  order_id uuid references public.orders on delete set null,
  admin_id uuid references auth.users on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists inventory_movements_product on public.inventory_movements (product_id, created_at desc);
create index if not exists inventory_movements_time on public.inventory_movements (created_at desc);

-- Every stock change is written down – whoever or whatever made it.
-- The reason comes from the calling function (set_config), otherwise it was a manual edit.
create or replace function public.log_stock_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_before int;
begin
  if tg_op = 'INSERT' then
    if new.stock = 0 then return new; end if;
    v_before := 0;
  else
    if new.stock = old.stock then return new; end if;
    v_before := old.stock;
  end if;
  insert into inventory_movements (product_id, product_name, sku, qty_before, qty_after, reason, import_id, order_id, admin_id)
  values (new.id, new.name_de, new.sku, v_before, new.stock,
    coalesce(nullif(current_setting('noctaris.reason', true), ''), 'manual'),
    nullif(current_setting('noctaris.import', true), '')::uuid,
    nullif(current_setting('noctaris.order', true), '')::uuid,
    auth.uid());
  return new;
end $$;
drop trigger if exists products_stock_log on public.products;
create trigger products_stock_log after insert or update of stock on public.products
  for each row execute function public.log_stock_change();

-- Payment: reduce stock once, never below 0, and record it as an online sale.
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
end $$;
revoke all on function public.order_paid(uuid, text) from public, anon, authenticated;
grant execute on function public.order_paid(uuid, text) to service_role;

-- Cancelled or refunded after payment → stock comes back, exactly once.
alter table public.orders add column if not exists stock_restored boolean not null default false;
create or replace function public.restore_stock_on_cancel() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.status in ('paid','shipped') and new.status in ('cancelled','refunded') and not old.stock_restored then
    perform set_config('noctaris.reason', case new.status when 'refunded' then 'refund' else 'cancel' end, true);
    perform set_config('noctaris.order', new.id::text, true);
    update products p set stock = p.stock + i.qty, updated_at = now()
    from (select product_id, sum(qty)::int qty from order_items where order_id = new.id group by product_id) i
    where i.product_id = p.id;
    new.stock_restored := true;
  end if;
  return new;
end $$;
drop trigger if exists orders_restore_stock on public.orders;
create trigger orders_restore_stock before update of status on public.orders
  for each row execute function public.restore_stock_on_cancel();

-- ─── 4. Excel import (one transaction per call, admins only) ────
-- p_rows: [{ action: create|update|stock|zero, product_id, product: {...}, private: {...}, qty }]
-- Only keys present in "product"/"private" are written – empty Excel cells are simply left out
-- by the website unless the owner chose "empty cells clear fields".
create or replace function public.admin_import(p_import uuid, p_rows jsonb, p_stock_mode text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  x jsonb;
  f jsonb;
  pr jsonb;
  r products;
  v_id uuid;
  v_new int;
  v_created int := 0; v_updated int := 0; v_stock int := 0; v_skipped int := 0;
begin
  if not is_admin() then raise exception 'not allowed'; end if;
  if p_stock_mode not in ('set','add') then raise exception 'bad stock mode'; end if;
  perform set_config('noctaris.reason', 'import', true);
  perform set_config('noctaris.import', p_import::text, true);

  for x in select * from jsonb_array_elements(p_rows) loop
    f := coalesce(x->'product', '{}'::jsonb);
    pr := x->'private';
    v_id := nullif(x->>'product_id', '')::uuid;

    -- A "new" product whose SKU already exists is updated instead → never a duplicate.
    if v_id is null and f ? 'sku' then
      select id into v_id from products where sku = f->>'sku';
    end if;

    if v_id is null then
      if x->>'action' <> 'create' then v_skipped := v_skipped + 1; continue; end if;
      r := jsonb_populate_record(null::products, f);
      insert into products (slug, sku, game, kind, status, name_de, name_fr, name_en, description_de, set_name, set_code,
        product_language, card_language, price_cents, images, card_id, card_number, rarity, condition, variant,
        grader, grade, grade_label, cert_number, brand, stock)
      values (
        trim(both '-' from lower(regexp_replace(coalesce(r.name_de, 'produkt'), '[^a-zA-Z0-9]+', '-', 'g'))) || '-' || substr(md5(random()::text || clock_timestamp()::text), 1, 6),
        r.sku, r.game, coalesce(r.kind, 'other'), coalesce(r.status, 'active'), r.name_de, r.name_fr, r.name_en, r.description_de,
        r.set_name, r.set_code, r.product_language, r.card_language, coalesce(r.price_cents, 0), coalesce(r.images, '{}'),
        r.card_id, r.card_number, r.rarity, r.condition, r.variant, r.grader, r.grade, r.grade_label, r.cert_number, r.brand,
        greatest(0, coalesce((x->>'qty')::int, 0)))
      returning id into v_id;
      v_created := v_created + 1;
    else
      select * into r from products where id = v_id for update;
      if not found then v_skipped := v_skipped + 1; continue; end if;

      if x->>'action' in ('create', 'update') and f <> '{}'::jsonb then
        r := jsonb_populate_record(r, f);
        update products set sku = r.sku, game = r.game, kind = r.kind, status = r.status, name_de = r.name_de,
          name_fr = r.name_fr, name_en = r.name_en, description_de = r.description_de, set_name = r.set_name,
          set_code = r.set_code, product_language = r.product_language, card_language = r.card_language,
          price_cents = r.price_cents, images = r.images, card_id = r.card_id, card_number = r.card_number,
          rarity = r.rarity, condition = r.condition, variant = r.variant, grader = r.grader, grade = r.grade,
          grade_label = r.grade_label, cert_number = r.cert_number, brand = r.brand, updated_at = now()
        where id = v_id;
        v_updated := v_updated + 1;
      end if;

      if x->>'action' = 'zero' then
        v_new := 0;
      elsif x ? 'qty' and x->>'qty' is not null then
        v_new := greatest(0, case p_stock_mode when 'add' then r.stock + (x->>'qty')::int else (x->>'qty')::int end);
      else
        v_new := r.stock;
      end if;
      if v_new <> r.stock then
        update products set stock = v_new, updated_at = now() where id = v_id;
        v_stock := v_stock + 1;
      end if;
    end if;

    if pr is not null then
      insert into product_private as pp (product_id, cost_cents, location, owner, notes, source_sheet, updated_at)
      values (v_id, (pr->>'cost_cents')::int, pr->>'location', pr->>'owner', pr->>'notes', pr->>'source_sheet', now())
      on conflict (product_id) do update set
        cost_cents = case when pr ? 'cost_cents' then (pr->>'cost_cents')::int else pp.cost_cents end,
        location = case when pr ? 'location' then pr->>'location' else pp.location end,
        owner = case when pr ? 'owner' then pr->>'owner' else pp.owner end,
        notes = case when pr ? 'notes' then pr->>'notes' else pp.notes end,
        source_sheet = coalesce(pr->>'source_sheet', pp.source_sheet),
        updated_at = now();
    end if;
  end loop;

  update inventory_imports set summary = jsonb_build_object(
    'created', coalesce((summary->>'created')::int, 0) + v_created,
    'updated', coalesce((summary->>'updated')::int, 0) + v_updated,
    'stock_changes', coalesce((summary->>'stock_changes')::int, 0) + v_stock,
    'skipped', coalesce((summary->>'skipped')::int, 0) + v_skipped)
  where id = p_import;

  return jsonb_build_object('created', v_created, 'updated', v_updated, 'stock_changes', v_stock, 'skipped', v_skipped);
end $$;
revoke all on function public.admin_import(uuid, jsonb, text) from public, anon;
grant execute on function public.admin_import(uuid, jsonb, text) to authenticated;

-- Bulk prices (per rarity or variant) and bulk condition, set in admin.
create table if not exists public.bulk_rules (
  key text primary key,       -- "rarity:Common", "variant:Holo", "condition"
  value text not null,        -- price in cents, or the condition code
  updated_at timestamptz not null default now()
);

-- ─── 5. Customer binders ────────────────────────────────────────
create table if not exists public.binders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),
  kind text not null default 'custom' check (kind in ('custom','set')),
  set_id bigint references public.tcg_sets on delete set null,
  category text check (category is null or length(category) <= 40),
  slots int not null default 9 check (slots in (4,9,12)),
  created_at timestamptz not null default now()
);
create index if not exists binders_user on public.binders (user_id);

create table if not exists public.binder_cards (
  binder_id uuid not null references public.binders on delete cascade,
  card_id bigint not null references public.tcg_cards on delete cascade,
  position int not null default 0,
  added_at timestamptz not null default now(),
  primary key (binder_id, card_id)
);

-- Wanted quantity on the card wishlist.
alter table public.collection_wants add column if not exists quantity int not null default 1;
alter table public.collection_wants drop constraint if exists collection_wants_quantity_check;
alter table public.collection_wants add constraint collection_wants_quantity_check check (quantity > 0);

-- ─── 6. Security ────────────────────────────────────────────────
alter table public.product_private     enable row level security;
alter table public.inventory_imports   enable row level security;
alter table public.inventory_movements enable row level security;
alter table public.bulk_rules          enable row level security;
alter table public.binders             enable row level security;
alter table public.binder_cards        enable row level security;

drop policy if exists "admin private"   on public.product_private;
drop policy if exists "admin imports"   on public.inventory_imports;
drop policy if exists "admin movements" on public.inventory_movements;
drop policy if exists "admin bulk"      on public.bulk_rules;
drop policy if exists "own binders"     on public.binders;
drop policy if exists "own binder cards" on public.binder_cards;

create policy "admin private"   on public.product_private     for all using (is_admin()) with check (is_admin());
create policy "admin imports"   on public.inventory_imports   for all using (is_admin()) with check (is_admin());
create policy "admin movements" on public.inventory_movements for select using (is_admin());
create policy "admin bulk"      on public.bulk_rules          for all using (is_admin()) with check (is_admin());
-- Each customer only sees and edits their own binders – admins included (customer data stays private).
create policy "own binders"     on public.binders for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own binder cards" on public.binder_cards for all
  using (exists (select 1 from binders b where b.id = binder_id and b.user_id = auth.uid()))
  with check (exists (select 1 from binders b where b.id = binder_id and b.user_id = auth.uid()));

revoke all on public.product_private, public.inventory_imports, public.inventory_movements, public.bulk_rules from anon;
grant select, insert, update, delete on public.product_private, public.inventory_imports, public.bulk_rules to authenticated;
grant select on public.inventory_movements to authenticated;
grant select, insert, update, delete on public.binders, public.binder_cards to authenticated;
grant select on public.product_cards to anon, authenticated;
grant all on public.product_private, public.inventory_imports, public.inventory_movements, public.bulk_rules,
  public.binders, public.binder_cards to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
