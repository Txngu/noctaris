-- Noctaris shop15: binder capacity from the page layout (no fixed 500 cards), card-list import fields
-- (maximum purchase price, wanted quantity, percentage, currency), verified Cardmarket links, Needs Attention list.
-- Run after shop14.sql. Safe to run more than once. Nothing is deleted.

do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'binder_slots' and column_name = 'uid') then
    raise exception 'Please run shop14.sql first.';
  end if;
end $$;

-- ═══ 1. Capacity = pages × cards per page (max 100 pages; 6×6 → 3,600) ═══════════════════════════════
-- binder_max_cards is no longer used as a limit (kept only so older website versions keep working).
update public.shop_settings set binder_max_cards = greatest(binder_max_cards, coalesce(binder_max_pages, 100) * 36) where id = 1;

-- ═══ 2. Personal fields for convention / shopping lists (per card copy, private) ══════════════════════
alter table public.binder_slots add column if not exists max_price_cents int;     -- "Max EK": most you want to pay
alter table public.binder_slots add column if not exists want_qty int;            -- desired quantity (one copy shown, n wanted)
alter table public.binder_slots add column if not exists percent numeric(7, 2);   -- kept as given; meaning chosen by the user
alter table public.binder_slots drop constraint if exists binder_slots_max_price;
alter table public.binder_slots add constraint binder_slots_max_price check (max_price_cents is null or max_price_cents between 0 and 100000000);
alter table public.binder_slots drop constraint if exists binder_slots_want_qty;
alter table public.binder_slots add constraint binder_slots_want_qty check (want_qty is null or want_qty between 1 and 999);
alter table public.binder_slots drop constraint if exists binder_slots_percent;
alter table public.binder_slots add constraint binder_slots_percent check (percent is null or percent between -1000 and 1000);
-- Prices are stored in the currency the user gave (never converted).
alter table public.binder_slots drop constraint if exists binder_slots_manual_currency;
alter table public.binder_slots add constraint binder_slots_manual_currency check (manual_currency in ('EUR', 'USD', 'GBP', 'CHF', 'JPY'));

create or replace function public.binder_save(p_binder uuid, p_version int, p_save_id uuid, p_state jsonb)
returns int
language plpgsql security definer set search_path = public as $$
declare
  b binders; st shop_settings; v_slots int; v_cols int; v_pages int; v_items jsonb; v_n int; v_name text; v_desc text; v_color text;
begin
  select * into b from binders where id = p_binder for update;  -- one save at a time per binder
  if not found or b.user_id is distinct from auth.uid() then raise exception 'not allowed'; end if;
  if p_save_id is not null and b.last_save_id = p_save_id then return b.version; end if;  -- same request twice → once
  if b.version <> p_version then raise exception 'conflict'; end if;
  select * into st from shop_settings where id = 1;

  v_cols := coalesce((p_state ->> 'cols')::int, b.cols);
  v_slots := coalesce((p_state ->> 'slots')::int, b.slots);
  if (v_cols, v_slots) not in ((2, 4), (3, 9), (4, 12), (4, 16), (4, 20), (5, 20), (5, 25), (6, 36)) then raise exception 'bad grid'; end if;
  v_pages := coalesce((p_state ->> 'pages')::int, b.pages);
  if v_pages < 1 or v_pages > coalesce(st.binder_max_pages, 100) then raise exception 'page limit'; end if;
  v_name := trim(coalesce(p_state ->> 'name', b.name));
  if length(v_name) < 1 or length(v_name) > 60 then raise exception 'bad name'; end if;
  v_desc := nullif(trim(coalesce(p_state ->> 'description', '')), '');
  if length(v_desc) > 300 then raise exception 'bad description'; end if;
  v_color := coalesce(p_state ->> 'color', b.color);
  if not (v_color in ('theme', 'navy', 'slate', 'charcoal', 'forest', 'plum', 'burgundy', 'brown', 'grey') or v_color ~ '^#[0-9a-fA-F]{6}$') then raise exception 'bad color'; end if;

  v_items := coalesce(p_state -> 'items', '[]'::jsonb);
  if jsonb_typeof(v_items) <> 'array' then raise exception 'bad items'; end if;
  v_n := jsonb_array_length(v_items);
  -- Capacity follows the layout: never more cards than positions on the binder's pages.
  if v_n > v_pages * v_slots then raise exception 'card limit'; end if;
  if exists (select 1 from jsonb_array_elements(v_items) e where (e ->> 'pos')::int < 0 or (e ->> 'pos')::int >= v_pages * v_slots) then
    raise exception 'position outside the binder';
  end if;
  if (select count(distinct (e ->> 'pos')::int) from jsonb_array_elements(v_items) e) <> v_n then raise exception 'two cards on one position'; end if;
  if exists (select 1 from jsonb_array_elements(v_items) e where nullif(e ->> 'uid', '') is not null and (e ->> 'uid') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then raise exception 'bad items'; end if;
  if (select count(distinct e ->> 'uid') from jsonb_array_elements(v_items) e where nullif(e ->> 'uid', '') is not null)
     <> (select count(*) from jsonb_array_elements(v_items) e where nullif(e ->> 'uid', '') is not null) then raise exception 'two cards with one id'; end if;
  if exists (select 1 from jsonb_array_elements(v_items) e where
        (e ->> 'manual_price_cents' is not null and ((e ->> 'manual_price_cents') !~ '^\d{1,9}$' or (e ->> 'manual_price_cents')::bigint > 100000000))
     or (e ->> 'max_price_cents' is not null and ((e ->> 'max_price_cents') !~ '^\d{1,9}$' or (e ->> 'max_price_cents')::bigint > 100000000))
     or (e ->> 'want_qty' is not null and ((e ->> 'want_qty') !~ '^\d{1,3}$' or (e ->> 'want_qty')::int < 1))
     or (e ->> 'percent' is not null and ((e ->> 'percent') !~ '^-?\d{1,4}(\.\d{1,2})?$' or abs((e ->> 'percent')::numeric) > 1000))
     or (coalesce(e ->> 'manual_currency', 'EUR') not in ('EUR', 'USD', 'GBP', 'CHF', 'JPY'))
     or (e ->> 'cm_url' is not null and e ->> 'cm_url' <> '' and (length(e ->> 'cm_url') > 420 or (e ->> 'cm_url') !~ '^https://www\.cardmarket\.com/[^\s<>"'']+$'))
  ) then raise exception 'bad price'; end if;

  delete from binder_slots where binder_id = p_binder;
  insert into binder_slots (binder_id, position, uid, card_id, variant, lang, missing, flipped, locked,
                            manual_price_cents, manual_currency, manual_at, manual_note, cm_url, max_price_cents, want_qty, percent)
  select p_binder, (e ->> 'pos')::int, coalesce(nullif(e ->> 'uid', '')::uuid, gen_random_uuid()), (e ->> 'card_id')::bigint,
         coalesce(e ->> 'variant', 'normal'), left(coalesce(e ->> 'lang', ''), 8),
         coalesce((e ->> 'missing')::boolean, false), coalesce((e ->> 'flipped')::boolean, false), coalesce((e ->> 'locked')::boolean, false),
         (e ->> 'manual_price_cents')::int, coalesce(e ->> 'manual_currency', 'EUR'),
         case when e ->> 'manual_price_cents' is not null or e ->> 'max_price_cents' is not null then coalesce(nullif(e ->> 'manual_at', '')::timestamptz, now()) end,
         nullif(left(trim(coalesce(e ->> 'manual_note', '')), 300), ''),
         nullif(e ->> 'cm_url', ''),
         (e ->> 'max_price_cents')::int, (e ->> 'want_qty')::int, (e ->> 'percent')::numeric
  from jsonb_array_elements(v_items) e;

  delete from binder_pages where binder_id = p_binder;
  insert into binder_pages (binder_id, page, label, locked)
  select distinct on ((e ->> 'page')::int) p_binder, (e ->> 'page')::int, nullif(left(trim(coalesce(e ->> 'label', '')), 40), ''), coalesce((e ->> 'locked')::boolean, false)
  from jsonb_array_elements(coalesce(p_state -> 'page_meta', '[]'::jsonb)) e
  where (e ->> 'page')::int between 0 and v_pages - 1 and (nullif(trim(coalesce(e ->> 'label', '')), '') is not null or coalesce((e ->> 'locked')::boolean, false));

  update binders set name = v_name, description = v_desc, color = v_color, cols = v_cols, slots = v_slots, pages = v_pages,
    options = coalesce(p_state -> 'options', options), version = version + 1, last_save_id = p_save_id, updated_at = now()
  where id = p_binder;

  insert into binder_history (binder_id, action, detail)
  select p_binder, e ->> 'action', coalesce(e -> 'detail', '{}'::jsonb)
  from jsonb_array_elements(coalesce(p_state -> 'events', '[]'::jsonb)) with ordinality as x(e, o)
  where o <= 200 and e ->> 'action' in ('card_added', 'card_removed', 'card_moved', 'card_missing', 'card_collected', 'qty_changed',
    'prices_toggled', 'color_changed', 'page_created', 'page_renamed', 'page_locked', 'page_unlocked', 'card_locked', 'card_unlocked',
    'card_flipped', 'set_added', 'sorted', 'cleared', 'renamed', 'grid_changed', 'settings_changed', 'cards_moved', 'compacted', 'manual_price', 'list_imported')
    and length(coalesce(e -> 'detail', '{}'::jsonb)::text) <= 2000;
  delete from binder_history h where h.binder_id = p_binder and h.id < (select min(id) from (select id from binder_history where binder_id = p_binder order by id desc limit 500) t);

  return b.version + 1;
end $$;
revoke all on function public.binder_save(uuid, int, uuid, jsonb) from public, anon;
grant execute on function public.binder_save(uuid, int, uuid, jsonb) to authenticated;

-- "Add to binder" from a card page: capacity from the layout as well.
create or replace function public.binder_append(p_binder uuid, p_card bigint, p_variant text default 'normal', p_lang text default '')
returns int
language plpgsql security definer set search_path = public as $$
declare b binders; st shop_settings; v_pos int; v_pages int;
begin
  select * into b from binders where id = p_binder for update;
  if not found or b.user_id is distinct from auth.uid() then raise exception 'not allowed'; end if;
  select * into st from shop_settings where id = 1;
  if (select count(*) from binder_slots where binder_id = p_binder) >= coalesce(st.binder_max_pages, 100) * b.slots then raise exception 'card limit'; end if;
  select min(g) into v_pos from generate_series(0, b.pages * b.slots - 1) g
   where not exists (select 1 from binder_slots s where s.binder_id = p_binder and s.position = g)
     and not exists (select 1 from binder_pages p where p.binder_id = p_binder and p.page = g / b.slots and p.locked);
  v_pages := b.pages;
  if v_pos is null then
    if b.pages >= coalesce(st.binder_max_pages, 100) then raise exception 'page limit'; end if;
    v_pages := b.pages + 1;
    v_pos := b.pages * b.slots;
  end if;
  insert into binder_slots (binder_id, position, card_id, variant, lang)
  values (p_binder, v_pos, p_card, coalesce(nullif(p_variant, ''), 'normal'), left(coalesce(p_lang, ''), 8));
  update binders set pages = v_pages, version = version + 1, updated_at = now() where id = p_binder;
  insert into binder_history (binder_id, action, detail) values (p_binder, 'card_added', jsonb_build_object('card_id', p_card, 'pos', v_pos));
  if v_pages > b.pages then insert into binder_history (binder_id, action, detail) values (p_binder, 'page_created', jsonb_build_object('page', v_pages)); end if;
  return v_pos;
end $$;
revoke all on function public.binder_append(uuid, bigint, text, text) from public, anon;
grant execute on function public.binder_append(uuid, bigint, text, text) to authenticated;

-- Personal fields of one saved copy, stored at once (positions untouched). false = copy not saved yet.
create or replace function public.binder_slot_details(p_binder uuid, p_uid uuid, p jsonb)
returns boolean
language plpgsql security definer set search_path = public as $$
declare v_found boolean; v_price int; v_max int; v_qty int; v_pct numeric; v_cur text; v_url text;
begin
  if not exists (select 1 from binders where id = p_binder and user_id = auth.uid()) then raise exception 'not allowed'; end if;
  if jsonb_typeof(p) <> 'object' then raise exception 'bad price'; end if;
  begin
    v_price := (p ->> 'manual_price_cents')::int; v_max := (p ->> 'max_price_cents')::int; v_qty := (p ->> 'want_qty')::int;
    v_pct := (p ->> 'percent')::numeric; v_cur := coalesce(p ->> 'manual_currency', 'EUR'); v_url := nullif(p ->> 'cm_url', '');
  exception when others then raise exception 'bad price';
  end;
  if v_price is not null and (v_price < 0 or v_price > 100000000) or v_max is not null and (v_max < 0 or v_max > 100000000)
     or v_qty is not null and (v_qty < 1 or v_qty > 999) or v_pct is not null and abs(v_pct) > 1000
     or v_cur not in ('EUR', 'USD', 'GBP', 'CHF', 'JPY') then raise exception 'bad price'; end if;
  if v_url is not null and (length(v_url) > 420 or v_url !~ '^https://www\.cardmarket\.com/[^\s<>"'']+$') then raise exception 'bad link'; end if;
  update binder_slots set manual_price_cents = v_price, manual_currency = v_cur, max_price_cents = v_max, want_qty = v_qty, percent = v_pct,
    manual_at = case when v_price is null and v_max is null then null else now() end,
    manual_note = nullif(left(trim(coalesce(p ->> 'manual_note', '')), 300), ''), cm_url = v_url
  where binder_id = p_binder and uid = p_uid;
  v_found := found;
  if v_found then insert into binder_history (binder_id, action, detail) values (p_binder, 'manual_price', jsonb_build_object('cents', v_price, 'max', v_max)); end if;
  return v_found;
end $$;
revoke all on function public.binder_slot_details(uuid, uuid, jsonb) from public, anon;
grant execute on function public.binder_slot_details(uuid, uuid, jsonb) to authenticated;

-- Shared view: personal prices (incl. maximum purchase price) only when the owner switched "My own prices" on.
create or replace function public.binder_shared(p_token text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare sh binder_shares; b binders; s jsonb; v_items jsonb; v_cards jsonb; v_prices jsonb; v_manual boolean;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return null; end if;
  select * into sh from binder_shares where token_hash = sha256(convert_to(p_token, 'UTF8')) and enabled;
  if not found then return null; end if;
  select * into b from binders where id = sh.binder_id;
  if not found then return null; end if;
  s := sh.settings;
  v_manual := coalesce((s ->> 'manual')::boolean, false);
  select coalesce(jsonb_agg(jsonb_build_object(
      'pos', x.position, 'uid', x.uid, 'card_id', x.card_id, 'variant', x.variant, 'lang', x.lang, 'flipped', x.flipped,
      'missing', case when coalesce((s ->> 'missing')::boolean, false) then x.missing else false end,
      'manual_price_cents', case when v_manual then x.manual_price_cents end,
      'manual_currency', case when v_manual then x.manual_currency end,
      'max_price_cents', case when v_manual then x.max_price_cents end,
      'want_qty', case when v_manual then x.want_qty end,
      'manual_at', case when v_manual then x.manual_at end) order by x.position), '[]'::jsonb)
    into v_items
  from binder_slots x
  where x.binder_id = b.id and (x.missing = false or coalesce((s ->> 'missing')::boolean, false));
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'names', c.names, 'number', c.number, 'rarity', c.rarity,
      'image_small', c.image_small, 'image_large', c.image_large, 'set_name', coalesce(st.name_noctaris, st.name), 'set_code', st.code,
      'series', st.series, 'release_date', st.release_date, 'set_total', coalesce(st.card_count_official, st.card_count_total), 'lang', st.lang,
      'details', jsonb_build_object('dex_id', c.details -> 'dex_id', 'types', c.details -> 'types', 'illustrator', c.details -> 'illustrator'))), '[]'::jsonb)
    into v_cards
  from tcg_cards c left join tcg_sets st on st.id = c.set_id
  where c.id in (select distinct (e ->> 'card_id')::bigint from jsonb_array_elements(v_items) e);
  if coalesce((s ->> 'prices')::boolean, false) or coalesce((s ->> 'value')::boolean, false) then
    select coalesce(jsonb_agg(to_jsonb(p)), '[]'::jsonb) into v_prices
    from binder_prices((select jsonb_agg(jsonb_build_object('card_id', e -> 'card_id', 'lang', e -> 'lang', 'variant', e -> 'variant')) from jsonb_array_elements(v_items) e)) p;
  end if;
  return jsonb_build_object(
    'name', b.name, 'description', case when coalesce((s ->> 'description')::boolean, true) then b.description end,
    'color', b.color, 'cols', b.cols, 'slots', b.slots, 'pages', b.pages, 'updated_at', b.updated_at,
    'page_meta', coalesce((select jsonb_agg(jsonb_build_object('page', p.page, 'label', p.label)) from binder_pages p where p.binder_id = b.id and p.label is not null), '[]'::jsonb),
    'settings', s, 'items', v_items, 'cards', v_cards, 'prices', coalesce(v_prices, '[]'::jsonb),
    'progress', case when coalesce((s ->> 'progress')::boolean, true)
      then jsonb_build_object('total', (select count(*) from binder_slots where binder_id = b.id), 'missing', (select count(*) from binder_slots where binder_id = b.id and missing)) end);
end $$;
revoke all on function public.binder_shared(text) from public;
grant execute on function public.binder_shared(text) to anon, authenticated;

-- Faster card loading for big binders (thousands of cards).
create index if not exists binder_slots_binder_pos on public.binder_slots (binder_id, position);

-- ═══ 3. Verified Cardmarket product links (per card printing) ═════════════════════════════════════════
-- Only links an admin checked are stored here; everyone then gets "View on Cardmarket" for that printing.
-- No ids are guessed and nothing is fetched from Cardmarket.
create table if not exists public.card_market_links (
  card_id bigint not null references public.tcg_cards(id) on delete cascade,
  variant text not null default '',
  url text not null check (length(url) <= 420 and url ~ '^https://www\.cardmarket\.com/[^\s<>"'']+$'),
  verified_by uuid default auth.uid(),
  verified_at timestamptz not null default now(),
  primary key (card_id, variant)
);
alter table public.card_market_links enable row level security;
drop policy if exists "market links readable" on public.card_market_links;
create policy "market links readable" on public.card_market_links for select using (true);
drop policy if exists "market links admin" on public.card_market_links;
create policy "market links admin" on public.card_market_links for all using (public.is_admin()) with check (public.is_admin());
revoke all on public.card_market_links from anon, authenticated;
grant select on public.card_market_links to anon, authenticated;
grant insert, update, delete on public.card_market_links to authenticated;  -- the admin policy decides

-- ═══ 4. Card import matching: set + collector number (one query for a whole list) ════════════════════
-- p = [{ "row": 1, "set_ids": [102], "num": "215" }, …] → the cards of those sets with exactly that collector number
-- (leading zeros tolerated: "003" = "3"). The website resolved the set names; names are checked afterwards.
create or replace function public.binder_match_rows(p jsonb)
returns table (row_no int, card_id bigint, name text, names jsonb, number text, rarity text, image_small text, image_large text, details jsonb,
  set_id bigint, set_name text, set_code text, series text, release_date date, set_total int, lang text)
language sql stable security invoker set search_path = public as $$
  with r as (
    select (e ->> 'row')::int as row_no, lower(trim(coalesce(e ->> 'num', ''))) as num_q,
           array(select x::bigint from jsonb_array_elements_text(coalesce(e -> 'set_ids', '[]'::jsonb)) x where x ~ '^\d{1,9}$' limit 10) as set_ids
    from jsonb_array_elements(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) with ordinality as x(e, o)
    where o <= 2000
  )
  select r.row_no, c.id, c.name, c.names, c.number, c.rarity, c.image_small, c.image_large, c.details,
         s.id, coalesce(s.name_noctaris, s.name), s.code, s.series, s.release_date, coalesce(s.card_count_official, s.card_count_total), s.lang
  from r join tcg_cards c on c.set_id = any(r.set_ids) and r.num_q <> ''
     and (lower(c.number) = r.num_q or (ltrim(r.num_q, '0') <> '' and ltrim(lower(c.number), '0') = ltrim(r.num_q, '0')))
  join tcg_sets s on s.id = c.set_id
  where c.game = 'pokemon'
  order by r.row_no, c.id
  limit 6000
$$;
grant execute on function public.binder_match_rows(jsonb) to authenticated;

-- ═══ 5. Needs Attention: every actionable data problem in one list (admins only) ══════════════════════
-- Computed from the data each time, so an issue disappears only once the problem itself is fixed.
create or replace function public.admin_issues()
returns table (issue text, game text, category text, item_id text, name text, set_name text, detail text, provider text, detected_at timestamptz, image text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  return query
  with pr as (
    select p.*, case when p.kind = 'single' then 'single' when p.kind = 'graded' then 'graded'
                     when p.kind in ('sleeves', 'toploader', 'binder', 'deckbox', 'playmat', 'storage_box', 'card_protection') then 'accessory' else 'sealed' end as cat
    from products p where p.status <> 'archived'
  )
  -- old condition codes
  select 'legacy_condition', pr.game, pr.cat, pr.id::text, pr.name_de, pr.set_name, 'Condition ' || pr.condition, null::text, pr.updated_at, pr.images[1]
    from pr where pr.condition in ('MP', 'HP', 'DMG')
  union all
  -- product without any picture (own photo or linked card picture)
  select 'missing_product_image', pr.game, pr.cat, pr.id::text, pr.name_de, pr.set_name, 'No picture', null, pr.updated_at, null
    from pr left join tcg_cards c on c.id = pr.card_id
   where coalesce(array_length(pr.images, 1), 0) = 0 and c.image_small is null and c.image_large is null and pr.status in ('active', 'preorder', 'coming_soon')
  union all
  -- single card not linked to the card database (no picture, set or binder matching possible)
  select 'unlinked_card', pr.game, pr.cat, pr.id::text, pr.name_de, pr.set_name, coalesce('#' || pr.card_number, 'no number'), null, pr.updated_at, pr.images[1]
    from pr where pr.cat in ('single', 'graded') and pr.card_id is null and pr.status in ('active', 'preorder')
  union all
  -- sealed product without set (it is missing from the set filter)
  select 'missing_set', pr.game, pr.cat, pr.id::text, pr.name_de, null, pr.kind, null, pr.updated_at, pr.images[1]
    from pr where pr.cat = 'sealed' and nullif(trim(coalesce(pr.set_name, '')), '') is null and pr.status in ('active', 'preorder', 'coming_soon')
  union all
  -- missing English or French product name
  select 'missing_info', pr.game, pr.cat, pr.id::text, pr.name_de, pr.set_name,
         concat_ws(', ', case when nullif(trim(coalesce(pr.name_en, '')), '') is null then 'English name' end, case when nullif(trim(coalesce(pr.name_fr, '')), '') is null then 'French name' end),
         null, pr.updated_at, pr.images[1]
    from pr where pr.status in ('active', 'preorder', 'coming_soon') and pr.cat <> 'single'
      and (nullif(trim(coalesce(pr.name_en, '')), '') is null or nullif(trim(coalesce(pr.name_fr, '')), '') is null)
  union all
  -- sets we sell from without a logo
  select 'missing_set_logo', st.game, 'set', st.id::text, coalesce(st.name_noctaris, st.name), coalesce(st.name_noctaris, st.name), coalesce(st.code, st.external_id), null, now(), null
    from tcg_sets st where st.logo_url is null and exists (select 1 from products p join tcg_cards c on c.id = p.card_id where c.set_id = st.id and p.status = 'active' and p.stock > 0)
  union all
  -- picture matching that needs a decision, or was marked wrong
  select case m.match_status when 'rejected' then 'incorrect_image' else 'unresolved_mapping' end, c.game, 'single', m.id::text, c.name, coalesce(st.name_noctaris, st.name),
         m.match_status || case when m.image_lang <> '' then ' (' || m.image_lang || ' picture)' else '' end, m.provider, coalesce(m.updated_at, m.checked_at), c.image_small
    from card_image_map m join tcg_cards c on c.id = m.card_id left join tcg_sets st on st.id = c.set_id
   where m.match_status in ('ambiguous', 'error', 'rejected') and not m.locked
  union all
  -- failed automatic runs in the last 7 days
  select 'failed_sync', null, 'set', r.id::text, r.source, null, left(coalesce(r.message, 'failed'), 200), r.source, r.started_at, null
    from tcg_sync_runs r where r.ok = false and r.started_at > now() - interval '7 days';
end $$;
revoke all on function public.admin_issues() from public, anon;
grant execute on function public.admin_issues() to authenticated;

-- "Retry" for a picture mapping: the next picture run checks this card again.
create or replace function public.image_retry(p_map bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  update card_image_map set checked_at = now() - interval '31 days', error = null, updated_at = now() where id = p_map and not locked;
end $$;
revoke all on function public.image_retry(bigint) from public, anon;
grant execute on function public.image_retry(bigint) to authenticated;

-- Sealed set filter: only sets that sealed products really use (per game), never the whole card catalogue.
create or replace function public.sealed_set_options(p_game text default null)
returns table (game text, set_name text, products bigint)
language sql stable security invoker set search_path = public as $$
  select p.game, p.set_name, count(*) from products p
  where p.status in ('active', 'preorder', 'coming_soon') and nullif(trim(coalesce(p.set_name, '')), '') is not null
    and p.kind not in ('single', 'graded', 'sleeves', 'toploader', 'binder', 'deckbox', 'playmat', 'storage_box', 'card_protection')
    and (p_game is null or p.game = p_game)
  group by p.game, p.set_name order by p.game, p.set_name
$$;
grant execute on function public.sealed_set_options(text) to anon, authenticated;
