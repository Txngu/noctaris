-- shop27.sql – one translator for all card sources (run after shop26.sql; safe to run twice).
-- Adds tables and functions only. Stock, prices, products, binders, collections and orders are not touched.
--
-- 1) card_number_key(): the ONE collector-number rule, identical to src/shared/cardNumber.mjs
--    ("322", "322/190", "0322", "S4a-322" → "322"; "CRZ GG69" → "gg69"; "OP01-001" → "1").
create or replace function public.card_number_key(v text) returns text language plpgsql immutable as $$
declare s text := lower(trim(coalesce(v, '')));
begin
  s := regexp_replace(s, '^(no\.?|nr\.?|#|n°)\s*', '');
  s := trim(split_part(s, '/', 1));
  s := regexp_replace(s, '^.*\s', '');          -- last word ("CRZ GG69" → "gg69", "UF 108" → "108")
  s := regexp_replace(s, '^.*-', '');            -- after the last hyphen ("S4a-322" → "322", "OP01-001" → "001")
  s := regexp_replace(s, '[^a-z0-9]', '', 'g');
  s := regexp_replace(s, '^([a-z]*)0+(\d)', '\1\2');
  return nullif(s, '');
end $$;

-- 2) Translation table: which card of ours a card of another source is (stored once, then only ids are compared).
--    PokéWallet keeps using pw_cards.card_id; TCGdex is tcg_cards.external_id; CardCorpus and later sources go here.
create table if not exists public.card_xref (
  provider text not null,                  -- 'cardcorpus', …
  external_id text not null,               -- e.g. 'japanese/shiny-star-v/322'
  card_id bigint not null references public.tcg_cards on delete cascade,
  set_id bigint references public.tcg_sets on delete cascade,
  number_key text,
  name text,
  created_at timestamptz not null default now(),
  primary key (provider, external_id)
);
create index if not exists card_xref_card on public.card_xref (card_id);
create table if not exists public.set_xref (
  provider text not null, external_id text not null,
  set_id bigint not null references public.tcg_sets on delete cascade,
  locked boolean not null default false,   -- checked by the admin – never changed automatically
  created_at timestamptz not null default now(),
  primary key (provider, external_id)
);

-- 3) Two sources disagree about the same card (same set + number, different Pokémon): nothing is changed,
--    the admin decides (Needs Attention → "Sources disagree").
create table if not exists public.source_conflicts (
  id bigint generated always as identity primary key,
  provider text not null,
  set_id bigint references public.tcg_sets on delete cascade,
  number_key text not null,
  card_id bigint references public.tcg_cards on delete cascade,
  our_name text, provider_name text, external_id text,
  resolved boolean not null default false,
  created_at timestamptz not null default now(),
  unique (provider, set_id, number_key)
);

-- 4) What a source could add: new sets (always need your approval) and missing cards of sets we have.
create table if not exists public.catalog_candidates (
  id bigint generated always as identity primary key,
  provider text not null,
  kind text not null check (kind in ('set', 'cards')),
  external_id text not null,               -- the source's set id
  set_id bigint references public.tcg_sets on delete cascade,  -- our set (kind 'cards')
  payload jsonb not null default '{}',     -- name, code, language, cards, type, date, logo, symbol, missing numbers …
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'done')),
  note text,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  unique (provider, kind, external_id)
);

-- 5) One row per source for the admin page: counts, last run, licence – and your approvals.
create table if not exists public.catalog_sources (
  id text primary key,
  name text not null,
  priority int not null,                   -- 1 = asked first
  licence text,
  licence_note text,
  auto_add_cards boolean not null default false,  -- add missing cards of known sets without asking (you approve once)
  use_images boolean not null default false,      -- show this source's card pictures in the shop (you approve once)
  sets_total int, cards_total int, last_run_at timestamptz, last_note text, failed_requests int not null default 0,
  updated_at timestamptz not null default now()
);
insert into public.catalog_sources (id, name, priority, licence, licence_note) values
  ('pokewallet', 'PokéWallet', 1, 'Free plan (100 requests/hour, 1,000/day)', 'API terms of PokéWallet. Card pictures belong to The Pokémon Company – commercial rights not verified.'),
  ('cardcorpus', 'CardCorpus', 2, 'Data: CC BY 4.0 (credit "Card data from CardCorpus")', 'The licence covers the data only, not card pictures, logos or names (Nintendo / Creatures / GAME FREAK / The Pokémon Company). Pictures: commercial rights not verified.'),
  ('tcgdex', 'TCGdex', 3, 'Data: MIT', 'The licence covers the data only. Card pictures belong to The Pokémon Company – commercial rights not verified.')
on conflict (id) do nothing;

alter table public.card_xref enable row level security;
alter table public.set_xref enable row level security;
alter table public.source_conflicts enable row level security;
alter table public.catalog_candidates enable row level security;
alter table public.catalog_sources enable row level security;
drop policy if exists "admin card_xref" on public.card_xref;
create policy "admin card_xref" on public.card_xref for all using (is_admin()) with check (is_admin());
drop policy if exists "admin set_xref" on public.set_xref;
create policy "admin set_xref" on public.set_xref for all using (is_admin()) with check (is_admin());
drop policy if exists "admin source_conflicts" on public.source_conflicts;
create policy "admin source_conflicts" on public.source_conflicts for all using (is_admin()) with check (is_admin());
drop policy if exists "admin catalog_candidates" on public.catalog_candidates;
create policy "admin catalog_candidates" on public.catalog_candidates for all using (is_admin()) with check (is_admin());
drop policy if exists "admin catalog_sources" on public.catalog_sources;
create policy "admin catalog_sources" on public.catalog_sources for all using (is_admin()) with check (is_admin());

grant select, insert, update, delete on public.card_xref to authenticated;
grant select, insert, update, delete on public.set_xref to authenticated;
grant select, insert, update, delete on public.source_conflicts to authenticated;
grant select, insert, update, delete on public.catalog_candidates to authenticated;
grant select, update on public.catalog_sources to authenticated;
grant all on public.card_xref, public.set_xref, public.source_conflicts, public.catalog_candidates, public.catalog_sources to service_role;
grant execute on function public.card_number_key(text) to anon, authenticated, service_role;

-- 6) Add missing cards to one of our sets. Only numbers the set does not have yet; nothing existing is replaced.
--    p_cards: [{external_id, number, number_sort, name, names, rarity, category, image_small, image_large, details}]
create or replace function public.catalog_add_cards(p_set bigint, p_provider text, p_cards jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; c jsonb; k text; new_id bigint; g text;
begin
  if not (is_admin() or coalesce(auth.role(), '') = 'service_role') then raise exception 'admins only'; end if;
  select game into g from tcg_sets where id = p_set;
  if g is null then raise exception 'set % not found', p_set; end if;
  for c in select * from jsonb_array_elements(coalesce(p_cards, '[]'::jsonb)) loop
    k := card_number_key(c->>'number');
    continue when k is null;
    -- already in the translation table, or the set already has this number → never a second card
    continue when exists (select 1 from card_xref x where x.provider = p_provider and x.external_id = c->>'external_id');
    if exists (select 1 from tcg_cards t where t.set_id = p_set and card_number_key(t.number) = k) then
      insert into card_xref (provider, external_id, card_id, set_id, number_key, name)
        select p_provider, c->>'external_id', t.id, p_set, k, c->>'name' from tcg_cards t
         where t.set_id = p_set and card_number_key(t.number) = k
         order by t.id limit 1
      on conflict do nothing;
      continue;
    end if;
    insert into tcg_cards (set_id, game, external_id, number, number_sort, name, names, rarity, category, image_small, image_large, image_note, details)
    values (p_set, g, p_provider || ':' || (c->>'external_id'), c->>'number', nullif(c->>'number_sort', '')::int, c->>'name',
            coalesce(c->'names', '{}'::jsonb), c->>'rarity', c->>'category', c->>'image_small', c->>'image_large',
            case when c->>'image_small' is not null then p_provider end,
            coalesce(c->'details', '{}'::jsonb) || jsonb_build_object('source', p_provider))
    on conflict (set_id, external_id) do nothing
    returning id into new_id;
    if new_id is not null then
      insert into card_xref (provider, external_id, card_id, set_id, number_key, name) values (p_provider, c->>'external_id', new_id, p_set, k, c->>'name')
      on conflict do nothing;
      n := n + 1;
    end if;
  end loop;
  update tcg_sets set cards_available = (select count(*) from tcg_cards where set_id = p_set) where id = p_set;
  return n;
end $$;
revoke all on function public.catalog_add_cards(bigint, text, jsonb) from public, anon;
grant execute on function public.catalog_add_cards(bigint, text, jsonb) to authenticated, service_role;

-- 7) Create a set you approved (Pokémon only). Returns our set id; an existing set with the same code + language is reused.
create or replace function public.catalog_create_set(p jsonb) returns bigint language plpgsql security definer set search_path = public as $$
declare sid bigint; ext text := coalesce(nullif(p->>'code', ''), p->>'external_id');
begin
  if not (is_admin() or coalesce(auth.role(), '') = 'service_role') then raise exception 'admins only'; end if;
  select id into sid from tcg_sets
   where game = 'pokemon' and lang = p->>'lang'
     and (regexp_replace(lower(external_id), '[^a-z0-9]', '', 'g') = regexp_replace(lower(ext), '[^a-z0-9]', '', 'g')
          or (nullif(p->>'code', '') is not null and regexp_replace(lower(coalesce(code, '')), '[^a-z0-9]', '', 'g') = regexp_replace(lower(p->>'code'), '[^a-z0-9]', '', 'g')))
   order by id limit 1;
  if sid is null then
    insert into tcg_sets (game, region, lang, external_id, code, name, names, series, release_date, card_count_official, card_count_total, logo_url, symbol_url, logo_note)
    values ('pokemon', p->>'region', p->>'lang', ext, nullif(p->>'code', ''), p->>'name', coalesce(p->'names', '{}'::jsonb), p->>'series',
            nullif(p->>'release_date', '')::date, nullif(p->>'printed_total', '')::int, nullif(p->>'cards', '')::int,
            p->>'logo_url', p->>'symbol_url', case when p->>'logo_url' is not null then p->>'provider' end)
    on conflict (game, region, lang, external_id) do update set name = tcg_sets.name
    returning id into sid;
  end if;
  insert into set_xref (provider, external_id, set_id) values (p->>'provider', p->>'external_id', sid) on conflict do nothing;
  update catalog_candidates set status = 'approved', set_id = sid, decided_at = now()
   where provider = p->>'provider' and kind = 'set' and external_id = p->>'external_id';
  return sid;
end $$;
revoke all on function public.catalog_create_set(jsonb) from public, anon;
grant execute on function public.catalog_create_set(jsonb) to authenticated, service_role;

-- 8) Needs Attention: + "Sources disagree" and new sets that your products need (waiting for approval).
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
  select 'legacy_condition', pr.game, pr.cat, pr.id::text, pr.name_de, pr.set_name, 'Condition ' || pr.condition, null::text, pr.updated_at, pr.images[1]
    from pr where pr.condition in ('MP', 'HP', 'DMG')
  union all
  select 'missing_product_image', pr.game, pr.cat, pr.id::text, pr.name_de, pr.set_name,
         case when pr.cat in ('single', 'graded') and pr.card_id is null and pr.ref_card_id is null then 'No picture – card not linked yet (link it or pick a reference picture)' else 'No picture' end,
         null, pr.updated_at, null
    from pr left join tcg_cards c on c.id = pr.card_id left join tcg_cards rc on rc.id = pr.ref_card_id
   where coalesce(array_length(pr.images, 1), 0) = 0 and c.image_small is null and c.image_large is null
     and rc.image_small is null and rc.image_large is null and pr.status in ('active', 'preorder', 'coming_soon')
     -- an unlinked card is already listed once as 'unlinked_card' (linking it also gives the picture)
     and not (pr.cat in ('single', 'graded') and pr.card_id is null and pr.ref_card_id is null and pr.status in ('active', 'preorder'))
  union all
  select 'unlinked_card', pr.game, pr.cat, pr.id::text, pr.name_de, pr.set_name,
         coalesce('#' || pr.card_number, 'no number') ||
           coalesce(' · last check ' || to_char(lc.checked_at, 'DD.MM.YYYY') || ': ' || left(lc.summary, 160), ''),
         null, coalesce(lc.checked_at, pr.updated_at), pr.images[1]
    from pr left join link_checks lc on lc.product_id = pr.id and lc.card_id is null
   where pr.cat in ('single', 'graded') and pr.card_id is null and pr.ref_card_id is null and pr.status in ('active', 'preorder')
  union all
  select 'wrong_card_link', pr.game, pr.cat, pr.id::text, pr.name_de, pr.set_name,
         'Checked ' || to_char(lc.checked_at, 'DD.MM.YYYY') || ': ' || left(lc.summary, 200), null, lc.checked_at, c.image_small
    from pr join link_checks lc on lc.product_id = pr.id and lc.state = 'wrong' and lc.card_id = pr.card_id
    left join tcg_cards c on c.id = pr.card_id
   where pr.status in ('active', 'preorder')
  union all
  select 'missing_set', pr.game, pr.cat, pr.id::text, pr.name_de, null, pr.kind, null, pr.updated_at, pr.images[1]
    from pr where pr.cat = 'sealed' and nullif(trim(coalesce(pr.set_name, '')), '') is null and nullif(trim(coalesce(pr.set_code, '')), '') is null and pr.status in ('active', 'preorder', 'coming_soon')
  union all
  select 'missing_info', pr.game, pr.cat, pr.id::text, pr.name_de, pr.set_name,
         concat_ws(', ', case when nullif(trim(coalesce(pr.name_en, '')), '') is null then 'English name' end, case when nullif(trim(coalesce(pr.name_fr, '')), '') is null then 'French name' end),
         null, pr.updated_at, pr.images[1]
    from pr where pr.status in ('active', 'preorder', 'coming_soon') and pr.cat <> 'single'
      and (nullif(trim(coalesce(pr.name_en, '')), '') is null or nullif(trim(coalesce(pr.name_fr, '')), '') is null)
  union all
  select 'missing_set_logo', st.game, 'set', st.id::text, coalesce(st.name_noctaris, st.name), coalesce(st.name_noctaris, st.name), coalesce(st.code, st.external_id), null, now(), null
    from tcg_sets st where st.logo_url is null and exists (select 1 from products p join tcg_cards c on c.id = p.card_id where c.set_id = st.id and p.status = 'active' and p.stock > 0)
  union all
  select case m.match_status when 'rejected' then 'incorrect_image' else 'unresolved_mapping' end, c.game, 'single', m.id::text, c.name, coalesce(st.name_noctaris, st.name),
         m.match_status || case when m.image_lang <> '' then ' (' || m.image_lang || ' picture)' else '' end, m.provider, coalesce(m.updated_at, m.checked_at), c.image_small
    from card_image_map m join tcg_cards c on c.id = m.card_id left join tcg_sets st on st.id = c.set_id
   where m.match_status in ('ambiguous', 'error', 'rejected') and not m.locked
  union all
  select 'sources_disagree', 'pokemon', 'single', sc.id::text, coalesce(c.name, sc.provider_name), coalesce(st.name_noctaris, st.name),
         '#' || sc.number_key || ': our card database says “' || coalesce(sc.our_name, '?') || '”, ' || sc.provider || ' says “' || coalesce(sc.provider_name, '?') || '” – nothing was changed, please check',
         sc.provider, sc.created_at, c.image_small
    from source_conflicts sc left join tcg_cards c on c.id = sc.card_id left join tcg_sets st on st.id = sc.set_id
   where not sc.resolved
  union all
  select 'catalog_new_set', 'pokemon', 'set', cc.id::text, cc.payload->>'name', cc.payload->>'name',
         coalesce(cc.payload->>'code', '–') || ' · ' || coalesce(cc.payload->>'language', '') || ' · ' || coalesce(cc.payload->>'cards', '?') || ' cards – found in ' || cc.provider || ', waiting for your approval',
         cc.provider, cc.created_at, null
    from catalog_candidates cc where cc.kind = 'set' and cc.status = 'pending' and coalesce((cc.payload->>'used_by_products')::int, 0) > 0
  union all
  select 'failed_sync', null, 'set', r.id::text, r.source, null, left(coalesce(r.message, 'failed'), 200), r.source, r.started_at, null
    from tcg_sync_runs r
   where r.ok = false and r.started_at > now() - interval '7 days'
     and not exists (select 1 from tcg_sync_runs r2 where r2.source = r.source and r2.ok and r2.started_at > r.started_at);
end $$;
revoke all on function public.admin_issues() from public, anon;
grant execute on function public.admin_issues() to authenticated;

