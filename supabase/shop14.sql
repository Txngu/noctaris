-- Noctaris shop14: binder sharing, card copies with their own id, personal (manual) prices, any binder colour,
-- multilingual Pokémon search in every language, safer picture corrections, small security fixes.
-- Run after shop13.sql. Safe to run more than once. Nothing is deleted: existing binders stay private.

do $$ begin
  if not exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'card_image_map') then
    raise exception 'Please run shop13.sql first.';
  end if;
end $$;

-- ═══ 1. Pokémon names in more languages (filled by the "pokedex" sync from PokéAPI) ═══════════════════
alter table public.pokemon_names add column if not exists it text;
alter table public.pokemon_names add column if not exists es text;
alter table public.pokemon_names add column if not exists ja_roma text;  -- official romanised Japanese name (e.g. Lizardon)
alter table public.pokemon_names add column if not exists ko text;
alter table public.pokemon_names add column if not exists zh_hans text;
alter table public.pokemon_names add column if not exists zh_hant text;

-- Pokédex numbers meant by a search word in any language (prefix of a name, or a whole name inside the search).
create or replace function public.noc_dex_for(q text)
returns int[] language sql stable security invoker set search_path = public as $$
  -- An exact name wins ("Mew" means Mew, not Mewtwo); otherwise name prefixes ("char" → Charizard, Charmander …)
  -- or a whole Pokémon name inside a longer search ("glurak 199").
  with t as (select lower(trim(coalesce(q, ''))) as q),
  n as (select pn.dex, lower(x) as name from pokemon_names pn, unnest(array[pn.en, pn.de, pn.fr, pn.it, pn.es, pn.ja, pn.ja_roma, pn.ko, pn.zh_hans, pn.zh_hant]) x where x is not null),
  exact as (select distinct n.dex from n, t where n.name = t.q and length(t.q) >= 2),
  loose as (select distinct n.dex from n, t where length(t.q) >= 2 and (
      (length(t.q) >= 3 or t.q ~ '[^\x01-\x7F]') and n.name like t.q || '%'
      or length(n.name) >= 3 and ' ' || t.q || ' ' like '% ' || n.name || ' %'))
  select coalesce(array_agg(dex order by dex), '{}') from (select dex from exact union all select dex from loose where not exists (select 1 from exact)) x
$$;
grant execute on function public.noc_dex_for(text) to anon, authenticated;

-- ═══ 2. Binder card copies: own id, personal price, Cardmarket link ══════════════════════════════════
-- uid identifies one copy for its whole life (moving/sorting never changes it); two copies of the same card
-- have two uids. The personal price belongs to that copy – never to the card in the catalogue or our products.
alter table public.binder_slots add column if not exists uid uuid not null default gen_random_uuid();
create unique index if not exists binder_slots_uid on public.binder_slots (binder_id, uid);
alter table public.binder_slots add column if not exists manual_price_cents int;
alter table public.binder_slots add column if not exists manual_currency text not null default 'EUR';
alter table public.binder_slots add column if not exists manual_at timestamptz;
alter table public.binder_slots add column if not exists manual_note text;
alter table public.binder_slots add column if not exists cm_url text;
alter table public.binder_slots drop constraint if exists binder_slots_manual_price;
alter table public.binder_slots add constraint binder_slots_manual_price check (manual_price_cents is null or manual_price_cents between 0 and 100000000);
alter table public.binder_slots drop constraint if exists binder_slots_manual_currency;
alter table public.binder_slots add constraint binder_slots_manual_currency check (manual_currency in ('EUR'));
alter table public.binder_slots drop constraint if exists binder_slots_manual_note;
alter table public.binder_slots add constraint binder_slots_manual_note check (manual_note is null or length(manual_note) <= 300);
alter table public.binder_slots drop constraint if exists binder_slots_cm_url;
alter table public.binder_slots add constraint binder_slots_cm_url check (cm_url is null or (length(cm_url) <= 420 and cm_url ~ '^https://www\.cardmarket\.com/[^\s<>"'']+$'));

-- ═══ 3. Any binder colour (#RRGGBB) besides the named presets ═════════════════════════════════════════
alter table public.binders drop constraint if exists binders_color_check;
alter table public.binders add constraint binders_color_check check (
  color in ('theme', 'navy', 'slate', 'charcoal', 'forest', 'plum', 'burgundy', 'brown', 'grey') or color ~ '^#[0-9a-fA-F]{6}$');

-- Customers may change only harmless columns directly; pages, grid, version, owner … only through binder_save.
revoke update on public.binders from authenticated;
grant update (name, description, color, category) on public.binders to authenticated;

-- ═══ 4. Save (whole binder in one transaction) – now keeps copy ids and personal prices ══════════════
create or replace function public.binder_save(p_binder uuid, p_version int, p_save_id uuid, p_state jsonb)
returns int
language plpgsql security definer set search_path = public as $$
declare
  b binders; st shop_settings; v_slots int; v_cols int; v_pages int; v_items jsonb; v_n int; v_name text; v_desc text; v_color text;
begin
  select * into b from binders where id = p_binder for update;  -- one save at a time per binder
  if not found or b.user_id is distinct from auth.uid() then raise exception 'not allowed'; end if;
  if p_save_id is not null and b.last_save_id = p_save_id then return b.version; end if;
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
  if v_n > coalesce(st.binder_max_cards, 500) then raise exception 'card limit'; end if;
  if exists (select 1 from jsonb_array_elements(v_items) e where (e ->> 'pos')::int < 0 or (e ->> 'pos')::int >= v_pages * v_slots) then
    raise exception 'position outside the binder';
  end if;
  if (select count(distinct (e ->> 'pos')::int) from jsonb_array_elements(v_items) e) <> v_n then raise exception 'two cards on one position'; end if;
  if exists (select 1 from jsonb_array_elements(v_items) e where nullif(e ->> 'uid', '') is not null and (e ->> 'uid') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then raise exception 'bad items'; end if;
  if (select count(distinct e ->> 'uid') from jsonb_array_elements(v_items) e where nullif(e ->> 'uid', '') is not null)
     <> (select count(*) from jsonb_array_elements(v_items) e where nullif(e ->> 'uid', '') is not null) then raise exception 'two cards with one id'; end if;
  if exists (select 1 from jsonb_array_elements(v_items) e where e ? 'manual_price_cents' and e ->> 'manual_price_cents' is not null
             and ((e ->> 'manual_price_cents') !~ '^\d{1,9}$' or (e ->> 'manual_price_cents')::bigint > 100000000)) then raise exception 'bad price'; end if;

  delete from binder_slots where binder_id = p_binder;
  insert into binder_slots (binder_id, position, uid, card_id, variant, lang, missing, flipped, locked, manual_price_cents, manual_at, manual_note, cm_url)
  select p_binder, (e ->> 'pos')::int, coalesce(nullif(e ->> 'uid', '')::uuid, gen_random_uuid()), (e ->> 'card_id')::bigint,
         coalesce(e ->> 'variant', 'normal'), left(coalesce(e ->> 'lang', ''), 8),
         coalesce((e ->> 'missing')::boolean, false), coalesce((e ->> 'flipped')::boolean, false), coalesce((e ->> 'locked')::boolean, false),
         (e ->> 'manual_price_cents')::int,
         case when e ->> 'manual_price_cents' is not null then coalesce(nullif(e ->> 'manual_at', '')::timestamptz, now()) end,
         nullif(left(trim(coalesce(e ->> 'manual_note', '')), 300), ''),
         nullif(e ->> 'cm_url', '')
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
    'card_flipped', 'set_added', 'sorted', 'cleared', 'renamed', 'grid_changed', 'settings_changed', 'cards_moved', 'compacted', 'manual_price')
    and length(coalesce(e -> 'detail', '{}'::jsonb)::text) <= 2000;
  delete from binder_history h where h.binder_id = p_binder and h.id < (select min(id) from (select id from binder_history where binder_id = p_binder order by id desc limit 500) t);

  return b.version + 1;
end $$;
revoke all on function public.binder_save(uuid, int, uuid, jsonb) from public, anon;
grant execute on function public.binder_save(uuid, int, uuid, jsonb) to authenticated;

-- Personal price of one saved copy, stored at once (does not touch positions, so unsaved moves stay unsaved).
-- Returns false when the copy is not saved yet – the price then goes in with the next binder save.
create or replace function public.binder_slot_price(p_binder uuid, p_uid uuid, p_cents int, p_note text, p_cm_url text)
returns boolean
language plpgsql security definer set search_path = public as $$
declare v_found boolean;
begin
  if p_cents is not null and (p_cents < 0 or p_cents > 100000000) then raise exception 'bad price'; end if;
  if p_cm_url is not null and p_cm_url <> '' and (length(p_cm_url) > 420 or p_cm_url !~ '^https://www\.cardmarket\.com/[^\s<>"'']+$') then raise exception 'bad link'; end if;
  if not exists (select 1 from binders where id = p_binder and user_id = auth.uid()) then raise exception 'not allowed'; end if;
  update binder_slots set manual_price_cents = p_cents, manual_at = case when p_cents is null then null else now() end,
    manual_note = nullif(left(trim(coalesce(p_note, '')), 300), ''), cm_url = nullif(p_cm_url, '')
  where binder_id = p_binder and uid = p_uid;
  v_found := found;
  if v_found then
    insert into binder_history (binder_id, action, detail) values (p_binder, 'manual_price', jsonb_build_object('cents', p_cents));
  end if;
  return v_found;
end $$;
revoke all on function public.binder_slot_price(uuid, uuid, int, text, text) from public, anon;
grant execute on function public.binder_slot_price(uuid, uuid, int, text, text) to authenticated;

-- ═══ 5. Sharing (read-only link) ══════════════════════════════════════════════════════════════════════
-- Private by default: a binder has no row here until its owner switches sharing on.
-- The link contains a random 64-character token (two random UUIDs, 244 random bits). Lookups compare a SHA-256 hash.
-- The token itself is kept only so the owner can copy the link again on any device; only the owner can read it.
create table if not exists public.binder_shares (
  binder_id uuid primary key references public.binders(id) on delete cascade,
  enabled boolean not null default false,
  token text,
  token_hash bytea unique,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.binder_shares enable row level security;
drop policy if exists "own binder share" on public.binder_shares;
create policy "own binder share" on public.binder_shares for select using (exists (select 1 from public.binders b where b.id = binder_id and b.user_id = auth.uid()));
revoke all on public.binder_shares from anon, authenticated;
grant select on public.binder_shares to authenticated;
grant all on public.binder_shares to service_role;

-- Switch sharing on/off, change what visitors see, or make a new link (the old one stops working at once).
create or replace function public.binder_share_set(p_binder uuid, p_enabled boolean, p_settings jsonb, p_new_link boolean default false)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare r binder_shares; v_tok text; v_set jsonb;
begin
  if not exists (select 1 from binders where id = p_binder and user_id = auth.uid()) then raise exception 'not allowed'; end if;
  -- Only known yes/no switches are stored (everything else is dropped).
  select coalesce(jsonb_object_agg(k, to_jsonb(coalesce((p_settings ->> k)::boolean, false))), '{}'::jsonb) into v_set
  from unnest(array['value', 'prices', 'manual', 'missing', 'description', 'progress']) k
  where p_settings ? k;
  insert into binder_shares (binder_id) values (p_binder) on conflict (binder_id) do nothing;
  select * into r from binder_shares where binder_id = p_binder for update;
  v_tok := r.token;
  if p_enabled and (v_tok is null or p_new_link) then
    v_tok := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  end if;
  update binder_shares set enabled = p_enabled, token = v_tok, token_hash = case when v_tok is null then null else sha256(convert_to(v_tok, 'UTF8')) end,
    settings = case when p_settings is null then settings else settings || v_set end, updated_at = now()
  where binder_id = p_binder
  returning * into r;
  return jsonb_build_object('enabled', r.enabled, 'token', case when r.enabled then r.token end, 'settings', r.settings, 'updated_at', r.updated_at);
end $$;
revoke all on function public.binder_share_set(uuid, boolean, jsonb, boolean) from public, anon;
grant execute on function public.binder_share_set(uuid, boolean, jsonb, boolean) to authenticated;

-- What a visitor with the link may see: always the current saved binder, only what the owner allowed.
-- Never returns the owner, e-mail, account id or binder id. Invalid, switched-off or renewed links → null.
create or replace function public.binder_shared(p_token text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare sh binder_shares; b binders; s jsonb; v_items jsonb; v_cards jsonb; v_prices jsonb;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return null; end if;
  select * into sh from binder_shares where token_hash = sha256(convert_to(p_token, 'UTF8')) and enabled;
  if not found then return null; end if;
  select * into b from binders where id = sh.binder_id;
  if not found then return null; end if;
  s := sh.settings;
  select coalesce(jsonb_agg(jsonb_build_object(
      'pos', x.position, 'uid', x.uid, 'card_id', x.card_id, 'variant', x.variant, 'lang', x.lang, 'flipped', x.flipped,
      'missing', case when coalesce((s ->> 'missing')::boolean, false) then x.missing else false end,
      'manual_price_cents', case when coalesce((s ->> 'manual')::boolean, false) then x.manual_price_cents end,
      'manual_at', case when coalesce((s ->> 'manual')::boolean, false) then x.manual_at end) order by x.position), '[]'::jsonb)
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

-- ═══ 6. "Add cards" search: Pokémon in every language, plus card number / set words ═══════════════════
-- p.dex  = Pokédex numbers the website already recognised (any language, small typos) – else found here.
-- p.rest = the other words of the search ("199", "151", "obsidian") – each must match number, set or name.
drop function if exists public.binder_card_search(jsonb);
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
      or c.name ilike '%' || v_q || '%' or c.names::text ilike '%' || v_q || '%' or c.number = v_q or c.details ->> 'illustrator' ilike '%' || v_q || '%'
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

-- ═══ 7. Card pictures: "wrong picture" blocks only that provider's match, not the card ════════════════
-- rejected_ids = provider picture ids an admin marked wrong for this card; the sync never assigns them again,
-- but may still find another match (or another approved provider may supply one).
alter table public.card_image_map add column if not exists rejected_ids text[] not null default '{}';
alter table public.card_image_map add column if not exists updated_at timestamptz;
alter table public.card_image_map drop constraint if exists card_image_map_match_status_check;
alter table public.card_image_map add constraint card_image_map_match_status_check check (match_status in ('matched', 'manual', 'ambiguous', 'not_found', 'no_localized', 'error', 'rejected'));

create or replace function public.image_reject(p_map bigint)
returns void
language plpgsql security definer set search_path = public as $$
declare m card_image_map;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  select * into m from card_image_map where id = p_map for update;
  if not found then raise exception 'not found'; end if;
  -- Take the picture off the card only if it is still exactly this provider's picture (an uploaded one stays).
  if m.image_lang = '' and m.low_url is not null then
    update tcg_cards set image_small = null, image_large = null, image_note = null
    where id = m.card_id and image_note = m.provider and not image_admin and image_small = m.low_url;
  end if;
  -- Storage files are not deleted here (another record could still point to the same file); the link is removed.
  update card_image_map set rejected_ids = case when m.external_id is null or m.external_id = any(rejected_ids) then rejected_ids else rejected_ids || m.external_id end,
    match_status = 'rejected', external_id = null, low_url = null, high_url = null, locked = false, candidates = null,
    checked_at = now() - interval '31 days', updated_at = now(), error = null
  where id = p_map;
end $$;
revoke all on function public.image_reject(bigint) from public, anon;
grant execute on function public.image_reject(bigint) to authenticated;

-- Lock (= checked by an admin, never changed automatically) / unlock a picture mapping.
create or replace function public.image_lock(p_map bigint, p_locked boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  update card_image_map set locked = p_locked, match_status = case when p_locked and match_status = 'matched' then 'manual' else match_status end, updated_at = now() where id = p_map;
end $$;
revoke all on function public.image_lock(bigint, boolean) from public, anon;
grant execute on function public.image_lock(bigint, boolean) to authenticated;

-- Numbers for the admin page (cards = Pokémon catalogue cards).
create or replace function public.image_stats()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when not public.is_admin() then null else jsonb_build_object(
    'cards', (select count(*) from tcg_cards where game = 'pokemon'),
    'with_picture', (select count(*) from tcg_cards where game = 'pokemon' and (image_small is not null or image_large is not null)),
    'without_picture', (select count(*) from tcg_cards where game = 'pokemon' and image_small is null and image_large is null),
    'without_picture_ja', (select count(*) from tcg_cards c join tcg_sets s on s.id = c.set_id where c.game = 'pokemon' and s.region = 'as' and s.lang = 'ja' and c.image_small is null and c.image_large is null),
    'high_res', (select count(*) from tcg_cards where game = 'pokemon' and image_large is not null and image_large is distinct from image_small),
    'borrowed', (select count(*) from tcg_cards where game = 'pokemon' and image_note like 'lang:%'),
    'uploaded', (select count(*) from tcg_cards where game = 'pokemon' and image_admin),
    'stocked_without_picture', (select count(distinct p.card_id) from products p join tcg_cards c on c.id = p.card_id
        where p.kind = 'single' and p.status = 'active' and p.stock > 0 and c.image_small is null and c.image_large is null),
    'stocked_unlinked', (select count(*) from products where kind = 'single' and status = 'active' and stock > 0 and card_id is null),
    'localized', (select count(*) from card_image_map where image_lang <> '' and low_url is not null),
    'rejected', (select count(*) from card_image_map where match_status = 'rejected'),
    'locked', (select count(*) from card_image_map where locked),
    'sets', (select count(*) from tcg_sets where game = 'pokemon'),
    'sets_without_logo', (select count(*) from tcg_sets where game = 'pokemon' and logo_url is null),
    'sets_without_logo_ja', (select count(*) from tcg_sets where game = 'pokemon' and region = 'as' and lang = 'ja' and logo_url is null),
    'sets_matched', (select count(*) from set_image_map where match_status in ('matched', 'manual')),
    'sets_not_found', (select count(*) from set_image_map where match_status = 'not_found'),
    'last_runs', (select coalesce(jsonb_agg(r order by r.started_at desc), '[]'::jsonb) from (select source, started_at, finished_at, ok, message from tcg_sync_runs where source in ('pictures', 'images') order by id desc limit 8) r)
  ) end
$$;
revoke all on function public.image_stats() from public, anon;
grant execute on function public.image_stats() to authenticated;

-- ═══ 8. Small security fixes ═════════════════════════════════════════════════════════════════════════
-- Picture mappings: visitors only see usable pictures (no candidates, errors or rejected ids); admins see all.
drop policy if exists "card image map readable" on public.card_image_map;
create policy "card image map readable" on public.card_image_map for select using (match_status in ('matched', 'manual') or public.is_admin());
revoke select on public.card_image_map from anon;
grant select (id, card_id, provider, image_lang, match_status, low_url, high_url, locked, checked_at) on public.card_image_map to anon;
-- Sync logs: visitors still see when the card data was last updated, but not the log messages (errors may name internals).
revoke select on public.tcg_sync_runs from anon, authenticated;
grant select (id, source, started_at, finished_at, ok) on public.tcg_sync_runs to anon, authenticated;
