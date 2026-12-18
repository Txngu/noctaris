-- ═══ shop35.sql – search ("&" = "and"), storage places (Lagerplatz / Batch / Scan No) and picking lists ═══
-- Safe to run more than once. Changes no prices, no stock numbers, no products, no orders.
-- Storage places are admin-only (RLS): customers can never read them.

-- ─── 1. Search: one folding rule (same as src/shared/searchText.mjs) ───────────
create or replace function public.search_fold(t text) returns text
language sql immutable parallel safe as $$
  select btrim(regexp_replace(
    translate(
      replace(
        translate(
          replace(replace(replace(
            translate(lower(coalesce(t, '')),
              'àáâãäåāăąèéêëēėęěìíîïīįòóôõöøōőùúûüūůűųýÿçćčñńšśžźżđÀÁÂÃÄÅÈÉÊËÌÍÎÏÒÓÔÕÖØÙÚÛÜÝÇÑ',
              'aaaaaaaaaeeeeeeeeiiiiiioooooooouuuuuuuuyycccnnsszzzdaaaaaaeeeeiiiioooooouuuuycn'),
            'ß', 'ss'), 'œ', 'oe'), 'æ', 'ae'),
          '''’‘`´', ''),
        '&', ' and '),
      '-_.,:;!?/\()[]{}"“”„+*#~|<>=@^$%', '                                 '),
    '\s+', ' ', 'g'))
$$;
grant execute on function public.search_fold(text) to anon, authenticated, service_role;

alter table public.products add column if not exists search_text text
  generated always as (public.search_fold(coalesce(name_de, '') || ' ' || coalesce(name_en, '') || ' ' || coalesce(name_fr, '') || ' ' || coalesce(set_name, '') || ' ' || coalesce(set_code, '') || ' ' || coalesce(card_number, ''))) stored;
create extension if not exists pg_trgm;
create index if not exists products_search_text_trgm on public.products using gin (search_text gin_trgm_ops);

-- product_cards lists p.* – rebuilt so it shows the new column (same definition as shop30.sql).
-- A view's columns cannot be inserted in the middle, so it is dropped and created again (nothing else depends on it).
begin;
drop view if exists public.product_cards;
create view public.product_cards with (security_invoker = true) as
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
commit;


-- ─── 2. Physical stock: one row per storage place (admin only) ─────────────────
-- Bulk workbook (Collection Master): one row per scanned copy → key bulk|language|batch|scan no.
-- Main workbook (INVENTORY): one row per SKU and sheet → key main|sheet|sku.
-- Customer Digital Binders are a different thing (binder tables) and are not touched.
create table if not exists public.stock_locations (
  id bigint generated always as identity primary key,
  product_id uuid references public.products on delete set null,
  workbook text not null check (workbook in ('bulk','main')),
  source text not null check (source in ('bulk','single','sealed','graded')),
  source_key text not null unique,
  sheet text,
  sku text,                      -- SKU as written in the Excel row (e.g. PKM-M2A-83)
  lagerplatz text,
  batch text,                    -- bulk only
  scan_no int,                   -- bulk only
  batch_no int,                  -- bulk only
  card_key text, loc_key text, csv_file text,
  cert_number text,              -- graded only, kept as text (leading zeros stay)
  number_full text,              -- "Kartennummer komplett"
  qty int not null default 0 check (qty >= 0),
  active boolean not null default true,
  previous_lagerplatz text,
  lagerplatz_changed_at timestamptz,
  import_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists stock_locations_product on public.stock_locations (product_id) where active;
create index if not exists stock_locations_sheet on public.stock_locations (workbook, sheet);

-- What each paid order takes from where. The lagerplatz/batch/scan columns are a copy made when the order was
-- paid (history); the current place is read from stock_locations.
create table if not exists public.order_picks (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders on delete cascade,
  order_item_id bigint references public.order_items on delete cascade,
  product_id uuid references public.products on delete set null,
  location_id bigint references public.stock_locations on delete set null,
  qty int not null check (qty > 0),
  picked int not null default 0,
  source text, sku text, lagerplatz text, batch text, scan_no int, cert_number text,
  released boolean not null default false,
  allocated_at timestamptz not null default now(),
  picked_at timestamptz,
  constraint order_picks_picked check (picked between 0 and qty)
);
create index if not exists order_picks_order on public.order_picks (order_id);
create index if not exists order_picks_location on public.order_picks (location_id);

alter table public.stock_locations enable row level security;
alter table public.order_picks enable row level security;
drop policy if exists "admin stock locations" on public.stock_locations;
drop policy if exists "admin order picks" on public.order_picks;
create policy "admin stock locations" on public.stock_locations for all using (is_admin()) with check (is_admin());
create policy "admin order picks" on public.order_picks for all using (is_admin()) with check (is_admin());
revoke all on public.stock_locations, public.order_picks from anon;
grant select, insert, update, delete on public.stock_locations, public.order_picks to authenticated;
grant all on public.stock_locations, public.order_picks to service_role;

-- ─── 3. Allocation: oldest batch first (approved by Noctaris, 18 Dec 2026) ──────
-- Batch number, then batch name, then scan no – only places of the SAME product (same card, set, number,
-- language, condition, variant, grading/cert), never a different card. Pieces without a known place are written
-- as a pick without location ("Storage location missing"). Runs once per order.
create or replace function public.allocate_order(p_order uuid) returns int
language plpgsql security definer set search_path = public as $$
declare it record; loc record; need int; take int; n int := 0;
begin
  if exists (select 1 from order_picks where order_id = p_order) then return 0; end if;
  for it in select i.id, i.product_id, i.qty from order_items i where i.order_id = p_order and i.product_id is not null order by i.id loop
    need := it.qty;
    for loc in
      select l.* from stock_locations l
       where l.product_id = it.product_id and l.active and l.qty > 0
       order by l.batch_no nulls last, l.batch nulls last, l.scan_no nulls last, l.id
       for update
    loop
      exit when need <= 0;
      take := least(need, loc.qty);
      update stock_locations set qty = qty - take, updated_at = now() where id = loc.id;
      insert into order_picks (order_id, order_item_id, product_id, location_id, qty, source, sku, lagerplatz, batch, scan_no, cert_number)
      values (p_order, it.id, it.product_id, loc.id, take, loc.source, loc.sku, loc.lagerplatz, loc.batch, loc.scan_no, loc.cert_number);
      need := need - take; n := n + 1;
    end loop;
    if need > 0 then
      insert into order_picks (order_id, order_item_id, product_id, qty) values (p_order, it.id, it.product_id, need);
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke all on function public.allocate_order(uuid) from public, anon, authenticated;
grant execute on function public.allocate_order(uuid) to service_role;

-- Same body as shop3.sql, plus the allocation in the same transaction (stock is still reduced exactly once).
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
end $$;
revoke all on function public.order_paid(uuid, text) from public, anon, authenticated;
grant execute on function public.order_paid(uuid, text) to service_role;

-- Admin button for orders paid before this file ran (or after fixing missing places).
create or replace function public.admin_allocate_order(p_order uuid, p_retry_missing boolean default false) returns int
language plpgsql security definer set search_path = public as $$
declare it record; loc record; need int; take int; n int := 0;
begin
  if not is_admin() then raise exception 'not allowed'; end if;
  if not exists (select 1 from orders where id = p_order and status in ('paid','shipped')) then raise exception 'order is not paid'; end if;
  if not exists (select 1 from order_picks where order_id = p_order) then return allocate_order(p_order); end if;
  if not p_retry_missing then return 0; end if;
  -- try again for pieces that had no place
  for it in select * from order_picks where order_id = p_order and location_id is null and not released order by id for update loop
    need := it.qty;
    for loc in select l.* from stock_locations l where l.product_id = it.product_id and l.active and l.qty > 0
               order by l.batch_no nulls last, l.batch nulls last, l.scan_no nulls last, l.id for update loop
      exit when need <= 0;
      take := least(need, loc.qty);
      update stock_locations set qty = qty - take, updated_at = now() where id = loc.id;
      insert into order_picks (order_id, order_item_id, product_id, location_id, qty, source, sku, lagerplatz, batch, scan_no, cert_number)
      values (p_order, it.order_item_id, it.product_id, loc.id, take, loc.source, loc.sku, loc.lagerplatz, loc.batch, loc.scan_no, loc.cert_number);
      need := need - take; n := n + 1;
    end loop;
    if need = 0 then delete from order_picks where id = it.id;
    elsif need < it.qty then update order_picks set qty = need, picked = least(picked, need) where id = it.id; end if;
  end loop;
  return n;
end $$;
revoke all on function public.admin_allocate_order(uuid, boolean) from public, anon;
grant execute on function public.admin_allocate_order(uuid, boolean) to authenticated;

-- Cancelled / refunded after payment → the pieces go back to the place they were taken from (once),
-- like the stock (restore_stock_on_cancel in shop3.sql).
create or replace function public.release_picks_on_cancel() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.status in ('paid','shipped') and new.status in ('cancelled','refunded') then
    update stock_locations l set qty = l.qty + x.qty, updated_at = now()
      from (select location_id, sum(qty)::int qty from order_picks where order_id = new.id and not released and location_id is not null group by location_id) x
     where x.location_id = l.id;
    update order_picks set released = true where order_id = new.id and not released;
  end if;
  return new;
end $$;
drop trigger if exists orders_release_picks on public.orders;
create trigger orders_release_picks after update of status on public.orders
  for each row execute function public.release_picks_on_cancel();

-- ─── 4. Excel import of storage places ───────────────────────────────────────
-- Called by the Excel import after the products were saved. p_rows (max. ~1,000 per call):
-- [{ source_key, source, sheet, product_id (if known), product_sku, sku, lagerplatz, batch, scan_no, batch_no, card_key, loc_key, csv_file,
--    cert_number, number_full, qty }]
-- Only storage information and the place's own quantity are written – never prices, never product stock.
create or replace function public.admin_import_locations(p_import uuid, p_workbook text, p_rows jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare x jsonb; old stock_locations; v_pid uuid; v_lp text; v_batch text; v_scan int;
  c_new int := 0; c_upd int := 0; c_lp int := 0; c_batch int := 0; c_scan int := 0; c_noprod int := 0;
  noprod jsonb := '[]';
begin
  if not is_admin() then raise exception 'not allowed'; end if;
  if p_workbook not in ('bulk','main') then raise exception 'bad workbook'; end if;
  for x in select * from jsonb_array_elements(p_rows) loop
    v_pid := null;
    if nullif(x->>'product_id', '') is not null then select id into v_pid from products where id = (x->>'product_id')::uuid; end if;
    if v_pid is null then select id into v_pid from products where sku = x->>'product_sku' and sku not like '%~dup-%' limit 1; end if;
    if v_pid is null then
      c_noprod := c_noprod + 1;
      if jsonb_array_length(noprod) < 30 then noprod := noprod || jsonb_build_array(x->>'source_key'); end if;
    end if;
    v_lp := nullif(btrim(x->>'lagerplatz'), '');
    v_batch := nullif(btrim(x->>'batch'), '');
    v_scan := nullif(x->>'scan_no', '')::int;
    select * into old from stock_locations where source_key = x->>'source_key' for update;
    if not found then
      insert into stock_locations (product_id, workbook, source, source_key, sheet, sku, lagerplatz, batch, scan_no, batch_no,
        card_key, loc_key, csv_file, cert_number, number_full, qty, active, import_id)
      values (v_pid, p_workbook, x->>'source', x->>'source_key', x->>'sheet', x->>'sku', v_lp, v_batch, v_scan,
        nullif(x->>'batch_no', '')::int, x->>'card_key', x->>'loc_key', x->>'csv_file', x->>'cert_number', x->>'number_full',
        greatest(0, coalesce((x->>'qty')::int, 0)), true, p_import);
      c_new := c_new + 1;
    else
      if old.lagerplatz is distinct from v_lp then c_lp := c_lp + 1; end if;
      if old.batch is distinct from v_batch then c_batch := c_batch + 1; end if;
      if old.scan_no is distinct from v_scan then c_scan := c_scan + 1; end if;
      update stock_locations set
        product_id = coalesce(v_pid, product_id), source = x->>'source', sheet = x->>'sheet', sku = x->>'sku',
        previous_lagerplatz = case when lagerplatz is distinct from v_lp then lagerplatz else previous_lagerplatz end,
        lagerplatz_changed_at = case when lagerplatz is distinct from v_lp then now() else lagerplatz_changed_at end,
        lagerplatz = v_lp, batch = v_batch, scan_no = v_scan, batch_no = nullif(x->>'batch_no', '')::int,
        card_key = x->>'card_key', loc_key = x->>'loc_key', csv_file = x->>'csv_file',
        cert_number = x->>'cert_number', number_full = x->>'number_full',
        qty = greatest(0, coalesce((x->>'qty')::int, 0)), active = true, import_id = p_import, updated_at = now()
      where id = old.id;
      c_upd := c_upd + 1;
    end if;
  end loop;
  return jsonb_build_object('new', c_new, 'updated', c_upd, 'lagerplatz_changed', c_lp, 'batch_changed', c_batch,
    'scan_changed', c_scan, 'no_product', c_noprod, 'no_product_keys', noprod);
end $$;
revoke all on function public.admin_import_locations(uuid, text, jsonb) from public, anon;
grant execute on function public.admin_import_locations(uuid, text, jsonb) to authenticated;

-- After all rows of an import: places of the same workbook AND the same sheets that were not in the file any more
-- are switched off (quantity 0, kept for order history – nothing is deleted). Other sheets and the other workbook
-- are never touched. Returns the report numbers that need the whole picture.
create or replace function public.admin_finish_locations(p_import uuid, p_workbook text, p_sheets text[])
returns jsonb
language plpgsql security definer set search_path = public as $$
declare c_off int; c_lp int; c_bs int; c_overlap int; ex jsonb;
begin
  if not is_admin() then raise exception 'not allowed'; end if;
  update stock_locations set active = false, qty = 0, updated_at = now()
   where workbook = p_workbook and sheet = any(p_sheets) and active and import_id is distinct from p_import;
  get diagnostics c_off = row_count;
  select count(*) into c_lp from stock_locations where workbook = p_workbook and active and qty > 0 and lagerplatz is null;
  select count(*) into c_bs from stock_locations where workbook = 'bulk' and p_workbook = 'bulk' and active and qty > 0 and (batch is null or scan_no is null);
  -- Same card + language in bulk AND in the single cards sheet: maybe the same physical copy twice → only reported.
  with b as (select distinct p.card_id, p.card_language from stock_locations l join products p on p.id = l.product_id
              where l.active and l.qty > 0 and l.source = 'bulk' and p.card_id is not null),
       s as (select distinct p.card_id, p.card_language, p.name_de, p.sku from stock_locations l join products p on p.id = l.product_id
              where l.active and l.qty > 0 and l.source = 'single' and p.card_id is not null)
  select count(*), coalesce(jsonb_agg(jsonb_build_object('name', s.name_de, 'sku', s.sku)) filter (where true), '[]')
    into c_overlap, ex
    from s join b on b.card_id = s.card_id and coalesce(b.card_language, '') = coalesce(s.card_language, '');
  update inventory_imports set summary = summary || jsonb_build_object('locations_switched_off', c_off) where id = p_import;
  return jsonb_build_object('switched_off', c_off, 'missing_lagerplatz', c_lp, 'missing_batch_scan', c_bs,
    'possible_overlap', c_overlap, 'overlap_examples', (select coalesce(jsonb_agg(e), '[]') from (select e from jsonb_array_elements(ex) e limit 20) z));
end $$;
revoke all on function public.admin_finish_locations(uuid, text, text[]) from public, anon;
grant execute on function public.admin_finish_locations(uuid, text, text[]) to authenticated;

-- Needs Attention / admin overview: products in stock whose storage place is unknown.
create or replace function public.admin_location_issues()
returns table (product_id uuid, name text, sku text, kind text, stock int, placed int, issue text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not allowed'; end if;
  return query
  with l as (select sl.product_id, sum(sl.qty)::int placed,
                    bool_or(sl.lagerplatz is null and sl.qty > 0) no_lp,
                    bool_or(sl.source = 'bulk' and sl.qty > 0 and (sl.batch is null or sl.scan_no is null)) no_bs
               from stock_locations sl where sl.active group by sl.product_id)
  select p.id, p.name_de, p.sku, p.kind, p.stock, coalesce(l.placed, 0),
    case
      when l.product_id is null and pp.location is null then 'Storage location missing'
      when l.no_lp then 'Storage location missing'
      when l.no_bs then 'Batch or Scan No missing'
      when l.product_id is not null and coalesce(l.placed, 0) < p.stock then 'Fewer pieces in storage places than in stock'
    end
  from products p
  left join l on l.product_id = p.id
  left join product_private pp on pp.product_id = p.id
  where p.stock > 0 and p.status <> 'draft' and p.kind not in ('sleeves','binder','deckbox','playmat','accessory','other')
    and p.sku not like '%~dup-%'
    and ((l.product_id is null and pp.location is null) or l.no_lp or l.no_bs or (l.product_id is not null and coalesce(l.placed, 0) < p.stock));
end $$;
revoke all on function public.admin_location_issues() from public, anon;
grant execute on function public.admin_location_issues() to authenticated;

-- ─── 5. Binder card search: "&" = "and" too (same function as shop14.sql + one search_fold line) ───
create or replace function public.binder_card_search(p jsonb)
returns table (id bigint, name text, number text, rarity text, image_small text, image_large text, details jsonb, category text,
  set_id bigint, set_name text, set_code text, series text, release_date date, set_total int, lang text, total bigint, in_stock boolean)
language plpgsql stable security invoker set search_path = public as $$
declare v_lang text := coalesce(p ->> 'lang', 'en'); v_stock boolean := coalesce(p ->> 'stock', '') in ('1', 'true'); v_q text := nullif(trim(coalesce(p ->> 'q', '')), ''); v_sub text := nullif(p ->> 'subtype', '');
  v_per int := least(greatest(coalesce((p ->> 'per')::int, 24), 1), 60); v_page int := greatest(coalesce((p ->> 'page')::int, 0), 0); v_sort text := coalesce(p ->> 'sort', 'release_desc');
  v_dex int[]; v_rest text[]; v_names text[];
begin
  if v_q is not null then
    v_dex := case when jsonb_typeof(p -> 'dex') = 'array' then (select coalesce(array_agg(x::int), '{}') from jsonb_array_elements_text(p -> 'dex') x where x ~ '^\d{1,4}$') else noc_dex_for(v_q) end;
    v_rest := case when jsonb_typeof(p -> 'rest') = 'array' then (select coalesce(array_agg(lower(left(x, 40))), '{}') from jsonb_array_elements_text(p -> 'rest') x where length(trim(x)) > 0) else '{}' end;
    v_dex := v_dex[1:25];
    select coalesce(array_agg(distinct lower(n)), '{}') into v_names
    from pokemon_names pn, unnest(array[pn.en, pn.ja]) n where pn.dex = any(v_dex) and n is not null and length(n) >= 2;
  end if;
  return query
  select c.id, c.name, c.number, c.rarity, c.image_small, c.image_large, c.details, c.category,
    s.id, coalesce(s.name_noctaris, s.name), s.code, s.series, s.release_date, coalesce(s.card_count_official, s.card_count_total), s.lang,
    count(*) over (),
    exists (select 1 from products pr where pr.card_id = c.id and pr.kind = 'single' and pr.status = 'active' and pr.stock > 0 and noc_lang(pr.card_language) = v_lang)
  from tcg_cards c join tcg_sets s on s.id = c.set_id
  where c.game = 'pokemon'
    and (case when v_lang = 'ja' then s.region = 'as' and s.lang = 'ja' else s.region in ('eu', 'global') and s.lang = 'en' end)
    and (v_q is null
      or c.name ilike '%' || v_q || '%' or search_fold(c.name) like '%' || search_fold(v_q) || '%' or c.names::text ilike '%' || v_q || '%' or c.number = v_q or c.details ->> 'illustrator' ilike '%' || v_q || '%'
      or (cardinality(v_dex) > 0
          and (exists (select 1 from jsonb_array_elements_text(case when jsonb_typeof(c.details -> 'dex_id') = 'array' then c.details -> 'dex_id' else '[]'::jsonb end) d where d ~ '^\d+$' and d::int = any(v_dex))
               or exists (select 1 from unnest(v_names) n where ' ' || regexp_replace(lower(c.name), '[^[:alnum:]]+', ' ', 'g') || ' ' like '% ' || regexp_replace(n, '[^[:alnum:]]+', ' ', 'g') || ' %'
                                                         or (n ~ '[^\x01-\x7F]' and lower(c.name) like '%' || n || '%')))
          and not exists (select 1 from unnest(v_rest) w where not (
                lower(coalesce(c.number, '')) = w or lower(coalesce(c.number, '')) like w || '/%' or ltrim(lower(coalesce(c.number, '')), '0') = ltrim(w, '0')
                or lower(coalesce(s.name_noctaris, s.name)) like '%' || w || '%' or lower(coalesce(s.code, '')) = w
                or lower(c.name) like '%' || w || '%' or lower(coalesce(c.rarity, '')) like '%' || w || '%'))))
    and (not v_stock or exists (select 1 from products pr where pr.card_id = c.id and pr.kind = 'single' and pr.status = 'active' and pr.stock > 0 and noc_lang(pr.card_language) = v_lang))
    and (nullif(p ->> 'set_id', '') is null or s.id = (p ->> 'set_id')::bigint)
    and (nullif(p ->> 'rarity', '') is null or c.rarity = p ->> 'rarity')
    and (nullif(p ->> 'artist', '') is null or c.details ->> 'illustrator' ilike '%' || (p ->> 'artist') || '%')
    and (nullif(p ->> 'category', '') is null or c.category = p ->> 'category')
    and (v_sub is null or case v_sub
      when 'ex' then c.name ~ '(^|[^A-Za-z])ex$'
      when 'EX' then c.name ~ '(^|[^A-Za-z])EX$'
      when 'GX' then c.name ~ 'GX$'
      when 'V' then c.name ~ '(^|[^A-Za-z])V$'
      when 'VMAX' then c.name ~ 'VMAX$'
      when 'VSTAR' then c.name ~ 'VSTAR$'
      when 'Mega' then c.name ~ '^(M |Mega |メガ)'
      when 'LEGEND' then c.name ~ 'LEGEND'
      when 'BREAK' then c.name ~ 'BREAK$'
      when 'LvX' then c.name ~* 'LV\.? ?X$'
      else true end)
  order by
    -- exact name first ("Charizard" before "Charizard ex"), then the chosen order
    case when v_q is not null and lower(c.name) = lower(v_q) then 0 else 1 end,
    case when v_sort = 'release_desc' then s.release_date end desc nulls last,
    case when v_sort = 'release_asc' then s.release_date end asc nulls last,
    case when v_sort = 'name_asc' then c.name end asc,
    case when v_sort = 'name_desc' then c.name end desc,
    case when v_sort = 'rarity_asc' then binder_rarity_rank(c.rarity) end asc,
    case when v_sort = 'rarity_desc' then binder_rarity_rank(c.rarity) end desc,
    case when v_sort = 'number_asc' then c.number_sort end asc nulls last,
    case when v_sort = 'dex_asc' then nullif(c.details -> 'dex_id' ->> 0, '')::int end asc nulls last,
    case when v_sort = 'dex_desc' then nullif(c.details -> 'dex_id' ->> 0, '')::int end desc nulls last,
    s.release_date desc nulls last, s.id, c.number_sort nulls last, c.number, c.id
  limit v_per offset v_page * v_per;
end $$;
grant execute on function public.binder_card_search(jsonb) to anon, authenticated;
