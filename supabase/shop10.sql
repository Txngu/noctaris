-- Noctaris shop10: digital binder 3.0 (positions with variant/missing/flip/lock, pages, history,
-- explicit Save/Revert, limits). Run after shop9.sql. Safe to run more than once.
-- Old table binder_cards is NOT deleted (kept as backup); its content is copied once into binder_slots.

do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'shop_settings' and column_name = 'singles_min_cents') then
    raise exception 'Please run shop9.sql first.';
  end if;
end $$;

-- ═══ 1. Limits (admin: Shop settings) ═══════════════════════════════════════
alter table public.shop_settings add column if not exists binder_max int not null default 3 check (binder_max between 1 and 1000);
alter table public.shop_settings add column if not exists binder_max_cards int not null default 500 check (binder_max_cards between 1 and 20000);
alter table public.shop_settings add column if not exists binder_max_pages int not null default 100 check (binder_max_pages between 1 and 2000);

-- ═══ 2. Binder columns ══════════════════════════════════════════════════════
alter table public.binders add column if not exists description text check (description is null or length(description) <= 300);
alter table public.binders add column if not exists color text not null default 'theme';
alter table public.binders alter column color set default 'theme';
alter table public.binders add column if not exists pages int not null default 1;
alter table public.binders add column if not exists version int not null default 0;   -- 0 = not yet copied from binder_cards
alter table public.binders add column if not exists last_save_id uuid;
alter table public.binders add column if not exists updated_at timestamptz not null default now();
alter table public.binders drop constraint if exists binders_color_check;
alter table public.binders add constraint binders_color_check check (color in ('theme', 'navy', 'slate', 'charcoal', 'forest', 'plum', 'burgundy', 'brown', 'grey'));
alter table public.binders drop constraint if exists binders_pages_check;
alter table public.binders add constraint binders_pages_check check (pages between 1 and 2000);

-- One position = one card copy. Positions are counted from 0 over all pages (page = position / slots).
create table if not exists public.binder_slots (
  binder_id uuid not null references public.binders(id) on delete cascade,
  position int not null check (position >= 0),
  card_id bigint not null references public.tcg_cards(id) on delete cascade,
  variant text not null default 'normal' check (variant in ('normal', 'reverse', 'holo', 'firstEdition', 'wPromo')),
  lang text not null default '' check (length(lang) <= 8),
  missing boolean not null default false,
  flipped boolean not null default false,
  locked boolean not null default false,
  primary key (binder_id, position)
);
create index if not exists binder_slots_card on public.binder_slots(card_id);

create table if not exists public.binder_pages (
  binder_id uuid not null references public.binders(id) on delete cascade,
  page int not null check (page >= 0),
  label text check (label is null or length(label) <= 40),
  locked boolean not null default false,
  primary key (binder_id, page)
);

create table if not exists public.binder_history (
  id bigint generated always as identity primary key,
  binder_id uuid not null references public.binders(id) on delete cascade,
  at timestamptz not null default now(),
  action text not null,
  detail jsonb not null default '{}'::jsonb
);
create index if not exists binder_history_binder on public.binder_history(binder_id, at desc);

-- Customers can read their own rows; all changes go through the functions below (ownership + limits checked there).
alter table public.binder_slots enable row level security;
alter table public.binder_pages enable row level security;
alter table public.binder_history enable row level security;
drop policy if exists "own binder slots" on public.binder_slots;
create policy "own binder slots" on public.binder_slots for select using (exists (select 1 from public.binders b where b.id = binder_id and b.user_id = auth.uid()));
drop policy if exists "own binder pages" on public.binder_pages;
create policy "own binder pages" on public.binder_pages for select using (exists (select 1 from public.binders b where b.id = binder_id and b.user_id = auth.uid()));
drop policy if exists "own binder history" on public.binder_history;
create policy "own binder history" on public.binder_history for select using (exists (select 1 from public.binders b where b.id = binder_id and b.user_id = auth.uid()));
revoke insert, update, delete on public.binder_slots, public.binder_pages, public.binder_history from anon, authenticated;
grant select on public.binder_slots, public.binder_pages, public.binder_history to authenticated;

-- ═══ 3. Binder count limit (checked in the database, also for direct inserts) ═
create or replace function public.binder_limit_check() returns trigger
language plpgsql security definer set search_path = public as $$
declare lim int; n int;
begin
  perform pg_advisory_xact_lock(hashtext('binders:' || new.user_id::text));
  select binder_max into lim from shop_settings where id = 1;
  select count(*) into n from binders where user_id = new.user_id;
  if n >= coalesce(lim, 3) then raise exception 'binder limit reached' using errcode = 'P0001'; end if;
  new.version := greatest(new.version, 1); -- new binders do not need the copy from binder_cards
  return new;
end $$;
drop trigger if exists binders_limit on public.binders;
create trigger binders_limit before insert on public.binders for each row execute function public.binder_limit_check();

-- ═══ 4. One-time copy of old binders into the new structure ════════════════
-- Custom binders keep their positions. Set / Pokémon binders used to list the cards live and showed
-- "missing" from the collection – they now get real positions, missing = not in the collection (same view as before).
do $$
declare b record; n int;
begin
  for b in select * from public.binders where version = 0 loop
    if b.kind = 'custom' then
      insert into public.binder_slots (binder_id, position, card_id, variant, lang)
      select b.id, bc.position, bc.card_id, 'normal', coalesce(s.lang, '')
      from public.binder_cards bc join public.tcg_cards c on c.id = bc.card_id left join public.tcg_sets s on s.id = c.set_id
      where bc.binder_id = b.id on conflict do nothing;
    elsif b.kind = 'set' and b.set_id is not null then
      insert into public.binder_slots (binder_id, position, card_id, variant, lang, missing)
      select b.id, (row_number() over (order by c.number_sort nulls last, c.number, c.id) - 1)::int, c.id, 'normal', coalesce(s.lang, ''),
             not exists (select 1 from public.collection_items ci where ci.user_id = b.user_id and ci.card_id = c.id)
      from public.tcg_cards c join public.tcg_sets s on s.id = c.set_id where c.set_id = b.set_id
      on conflict do nothing;
    elsif b.kind = 'pokemon' and b.dex_id is not null then
      insert into public.binder_slots (binder_id, position, card_id, variant, lang, missing)
      select b.id, (row_number() over (order by s.release_date nulls last, c.number_sort nulls last, c.id) - 1)::int, c.id, 'normal', coalesce(s.lang, ''),
             not exists (select 1 from public.collection_items ci where ci.user_id = b.user_id and ci.card_id = c.id)
      from public.tcg_cards c join public.tcg_sets s on s.id = c.set_id
      where c.game = 'pokemon' and c.details -> 'dex_id' @> to_jsonb(b.dex_id)
        and (b.region is null or s.region = b.region) and (b.lang is null or s.lang = b.lang)
      on conflict do nothing;
    end if;
    select coalesce(max(position) + 1, 0) into n from public.binder_slots where binder_id = b.id;
    update public.binders set version = 1, pages = greatest(1, ceil(n::numeric / slots)::int) where id = b.id;
  end loop;
end $$;

-- ═══ 5. Save (the only way positions change) ════════════════════════════════
-- Writes the whole binder in one transaction: either everything is saved or nothing.
-- p_version must match the saved version (another device/tab saved in between → 'conflict').
-- p_save_id makes a double-click / retry harmless (same id → no second save).
create or replace function public.binder_save(p_binder uuid, p_version int, p_save_id uuid, p_state jsonb)
returns int
language plpgsql security definer set search_path = public as $$
declare
  b binders; st shop_settings; v_slots int; v_cols int; v_pages int; v_items jsonb; v_n int; v_name text; v_desc text; v_color text;
begin
  select * into b from binders where id = p_binder for update;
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

  v_items := coalesce(p_state -> 'items', '[]'::jsonb);
  if jsonb_typeof(v_items) <> 'array' then raise exception 'bad items'; end if;
  v_n := jsonb_array_length(v_items);
  if v_n > coalesce(st.binder_max_cards, 500) then raise exception 'card limit'; end if;
  if exists (select 1 from jsonb_array_elements(v_items) e where (e ->> 'pos')::int < 0 or (e ->> 'pos')::int >= v_pages * v_slots) then
    raise exception 'position outside the binder';
  end if;
  if (select count(distinct (e ->> 'pos')::int) from jsonb_array_elements(v_items) e) <> v_n then raise exception 'two cards on one position'; end if;

  delete from binder_slots where binder_id = p_binder;
  insert into binder_slots (binder_id, position, card_id, variant, lang, missing, flipped, locked)
  select p_binder, (e ->> 'pos')::int, (e ->> 'card_id')::bigint, coalesce(e ->> 'variant', 'normal'), left(coalesce(e ->> 'lang', ''), 8),
         coalesce((e ->> 'missing')::boolean, false), coalesce((e ->> 'flipped')::boolean, false), coalesce((e ->> 'locked')::boolean, false)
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
    'card_flipped', 'set_added', 'sorted', 'cleared', 'renamed', 'grid_changed', 'settings_changed')
    and length(coalesce(e -> 'detail', '{}'::jsonb)::text) <= 2000;
  -- keep the newest 500 history entries per binder
  delete from binder_history h where h.binder_id = p_binder and h.id < (select min(id) from (select id from binder_history where binder_id = p_binder order by id desc limit 500) t);

  return b.version + 1;
end $$;
revoke all on function public.binder_save(uuid, int, uuid, jsonb) from public, anon;
grant execute on function public.binder_save(uuid, int, uuid, jsonb) to authenticated;

-- ═══ 6. Card search for "Add cards" (English or Japanese Pokémon printings) ═══
create or replace function public.binder_rarity_rank(r text) returns int language sql immutable as $$
  select case
    when r is null then 99
    when r ~* '^common$|^コモン$' then 1
    when r ~* '^uncommon$|アンコモン' then 2
    when r ~* '^rare$|^レア$' then 3
    when r ~* 'holo' then 4
    when r ~* '^double rare$|ダブルレア' then 5
    when r ~* 'ace spec' then 6
    when r ~* '^ultra rare$|ウルトラレア' then 7
    when r ~* '^illustration rare$|^アートレア$' then 8
    when r ~* 'shiny|色違い|^s$' then 9
    when r ~* 'special illustration|スペシャルアートレア' then 10
    when r ~* 'hyper|gold|ハイパーレア' then 11
    else 50 end
$$;

create or replace function public.binder_card_search(p jsonb)
returns table (id bigint, name text, number text, rarity text, image_small text, image_large text, details jsonb, category text,
  set_id bigint, set_name text, set_code text, series text, release_date date, set_total int, lang text, total bigint)
language plpgsql stable security invoker set search_path = public as $$
declare v_lang text := coalesce(p ->> 'lang', 'en'); v_q text := nullif(trim(coalesce(p ->> 'q', '')), ''); v_sub text := nullif(p ->> 'subtype', '');
  v_per int := least(greatest(coalesce((p ->> 'per')::int, 24), 1), 60); v_page int := greatest(coalesce((p ->> 'page')::int, 0), 0); v_sort text := coalesce(p ->> 'sort', 'release_desc');
begin
  return query
  select c.id, c.name, c.number, c.rarity, c.image_small, c.image_large, c.details, c.category,
    s.id, coalesce(s.name_noctaris, s.name), s.code, s.series, s.release_date, coalesce(s.card_count_official, s.card_count_total), s.lang,
    count(*) over ()
  from tcg_cards c join tcg_sets s on s.id = c.set_id
  where c.game = 'pokemon'
    and (case when v_lang = 'ja' then s.region = 'as' and s.lang = 'ja' else s.region in ('eu', 'global') and s.lang = 'en' end)
    and (v_q is null or c.name ilike '%' || v_q || '%' or c.names::text ilike '%' || v_q || '%' or c.number = v_q or c.details ->> 'illustrator' ilike '%' || v_q || '%')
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
    case when v_sort = 'release_desc' then s.release_date end desc nulls last,
    case when v_sort = 'release_asc' then s.release_date end asc nulls last,
    case when v_sort = 'name_asc' then c.name end asc,
    case when v_sort = 'name_desc' then c.name end desc,
    case when v_sort = 'rarity_asc' then binder_rarity_rank(c.rarity) end asc,
    case when v_sort = 'rarity_desc' then binder_rarity_rank(c.rarity) end desc,
    case when v_sort = 'number_asc' then c.number_sort end asc nulls last,
    case when v_sort = 'dex_asc' then nullif(c.details -> 'dex_id' ->> 0, '')::int end asc nulls last,
    case when v_sort = 'dex_desc' then nullif(c.details -> 'dex_id' ->> 0, '')::int end desc nulls last,
    s.release_date desc nulls last, s.id, c.number_sort nulls last, c.number
  limit v_per offset v_page * v_per;
end $$;
grant execute on function public.binder_card_search(jsonb) to anon, authenticated;

-- 12 suggestions: random cards (with picture) from the 3 newest sets of that language – different every time.
create or replace function public.binder_card_suggest(p_lang text)
returns setof jsonb language sql volatile security invoker set search_path = public as $$
  with recent as (
    select s.id from tcg_sets s
    where s.game = 'pokemon' and (case when p_lang = 'ja' then s.region = 'as' and s.lang = 'ja' else s.region in ('eu', 'global') and s.lang = 'en' end)
      and s.release_date is not null and s.release_date <= current_date
    order by s.release_date desc limit 3)
  select jsonb_build_object('id', c.id) from tcg_cards c where c.set_id in (select id from recent) and c.image_small is not null
  order by random() limit 12
$$;
grant execute on function public.binder_card_suggest(text) to anon, authenticated;

-- ═══ 7. Noctaris price per binder card ══════════════════════════════════════
-- Only our own selling price: active single cards in stock with the same card, language and variant.
-- Near Mint first; without NM the cheapest copy in stock; not stocked → no row (no price shown).
create or replace function public.noc_variant(v text) returns text language sql immutable as $$
  select case when v is null or trim(v) = '' or v ~* '^normal$' then 'normal'
    when v ~* 'reverse' then 'reverse' when v ~* '1st|first' then 'firstEdition' when v ~* 'stamp|w ?promo' then 'wPromo'
    when v ~* 'holo' then 'holo' else lower(v) end
$$;

create or replace function public.binder_prices(p_items jsonb)
returns table (card_id bigint, lang text, variant text, price_cents int, condition text, updated_at timestamptz)
language sql stable security invoker set search_path = public as $$
  select distinct on (i.card_id, i.lang, i.variant) i.card_id, i.lang, i.variant, p.price_cents, p.condition, p.updated_at
  from (select distinct (e ->> 'card_id')::bigint card_id, coalesce(e ->> 'lang', '') lang, coalesce(e ->> 'variant', 'normal') variant
        from jsonb_array_elements(p_items) e limit 2000) i
  join products p on p.card_id = i.card_id and p.kind = 'single' and p.status = 'active' and p.stock > 0
    and (i.lang = '' or coalesce(p.card_language, '') in ('', i.lang)) and noc_variant(p.variant) = i.variant
  order by i.card_id, i.lang, i.variant, (p.condition = 'NM') desc, p.price_cents asc
$$;
grant execute on function public.binder_prices(jsonb) to anon, authenticated;

-- ═══ 8. "Add to binder" from a card page: next free position (never overwrites, skips locked pages) ═══
create or replace function public.binder_append(p_binder uuid, p_card bigint, p_variant text default 'normal', p_lang text default '')
returns int
language plpgsql security definer set search_path = public as $$
declare b binders; st shop_settings; v_pos int; v_pages int;
begin
  select * into b from binders where id = p_binder for update;
  if not found or b.user_id is distinct from auth.uid() then raise exception 'not allowed'; end if;
  select * into st from shop_settings where id = 1;
  if (select count(*) from binder_slots where binder_id = p_binder) >= coalesce(st.binder_max_cards, 500) then raise exception 'card limit'; end if;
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

-- ═══ 9. Filter choices for "Add cards" (real values from the card data) ═══════
create or replace function public.binder_filter_values(p_lang text)
returns jsonb language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'rarities', coalesce((select jsonb_agg(r order by binder_rarity_rank(r), r) from (select distinct c.rarity r from tcg_cards c join tcg_sets s on s.id = c.set_id
      where c.game = 'pokemon' and c.rarity is not null and (case when p_lang = 'ja' then s.region = 'as' and s.lang = 'ja' else s.region in ('eu', 'global') and s.lang = 'en' end)) x), '[]'::jsonb),
    'categories', coalesce((select jsonb_agg(k order by k) from (select distinct c.category k from tcg_cards c join tcg_sets s on s.id = c.set_id
      where c.game = 'pokemon' and c.category is not null and (case when p_lang = 'ja' then s.region = 'as' and s.lang = 'ja' else s.region in ('eu', 'global') and s.lang = 'en' end)) y), '[]'::jsonb))
$$;
grant execute on function public.binder_filter_values(text) to anon, authenticated;
