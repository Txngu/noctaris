-- ════════════════════════════════════════════════════════════════════════════
-- shop20.sql – set mapping import, card rechecks, honest "Needs attention"
-- Run once in Supabase → SQL Editor, after shop19.sql. Safe to run again.
-- Nothing here changes stock, prices, SKUs, orders or customer data.
-- ════════════════════════════════════════════════════════════════════════════

-- 1. Set mapping (JSON) import in Admin → PokéWallet API → Set management adds new PokéWallet sets.
grant select, insert, update on public.pw_sets to authenticated;

-- 2. Set aliases are stored per language group (eng = EN/DE/FR/IT/ES, jap, chn, kor …), never per single language.
--    Old rows (EN, JP …) are converted; when two old rows now mean the same alias, the older one is kept.
with norm as (
  select id, game, alias_norm,
         case upper(lang) when 'EN' then 'eng' when 'DE' then 'eng' when 'FR' then 'eng' when 'IT' then 'eng' when 'ES' then 'eng'
           when 'JP' then 'jap' when 'JA' then 'jap' when 'ZH' then 'chn' when 'ZH-TW' then 'chn' when 'ZH-CN' then 'chn'
           when 'KO' then 'kor' when 'TH' then 'tha' when 'ID' then 'ind' else lower(lang) end as grp
  from public.set_aliases where lang is not null
), ranked as (
  select id, row_number() over (partition by game, alias_norm, grp order by id) as rn from norm
)
delete from public.set_aliases where id in (select id from ranked where rn > 1);

update public.set_aliases set lang = case upper(lang) when 'EN' then 'eng' when 'DE' then 'eng' when 'FR' then 'eng' when 'IT' then 'eng' when 'ES' then 'eng'
           when 'JP' then 'jap' when 'JA' then 'jap' when 'ZH' then 'chn' when 'ZH-TW' then 'chn' when 'ZH-CN' then 'chn'
           when 'KO' then 'kor' when 'TH' then 'tha' when 'ID' then 'ind' else lower(lang) end
 where lang is not null and lang not in ('eng', 'jap', 'chn', 'kor', 'tha', 'ind');
comment on column public.set_aliases.lang is 'Language group: eng (EN/DE/FR/IT/ES), jap, chn, kor, tha, ind – or null = all';

-- 3. Card rechecks: the last result per product (after an Excel import or "Recheck" in Needs attention).
create table if not exists public.link_checks (
  product_id uuid primary key references public.products on delete cascade,
  card_id bigint,                -- card link right after the check (null = unlinked)
  state text not null,           -- linked, wrong, auto, multiple, notfound, noset, missing, unlinked, error …
  action text not null,          -- ok, linked, relinked, unlinked, attention, failed
  summary text check (char_length(summary) <= 500),
  source text not null default 'manual' check (source in ('import', 'manual')),
  checked_at timestamptz not null default now()
);
alter table public.link_checks enable row level security;
drop policy if exists "link checks admin" on public.link_checks;
create policy "link checks admin" on public.link_checks for all using (is_admin()) with check (is_admin());
grant select, insert, update, delete on public.link_checks to authenticated;

create table if not exists public.recheck_runs (
  id bigint generated always as identity primary key,
  source text not null check (source in ('import', 'manual')),
  checked int not null default 0, linked int not null default 0, relinked int not null default 0,
  unlinked int not null default 0, attention int not null default 0, failed int not null default 0,
  started_at timestamptz not null default now(), finished_at timestamptz,
  created_by uuid default auth.uid()
);
alter table public.recheck_runs enable row level security;
drop policy if exists "recheck runs admin" on public.recheck_runs;
create policy "recheck runs admin" on public.recheck_runs for all using (is_admin()) with check (is_admin());
grant select, insert on public.recheck_runs to authenticated;

-- 4. Needs attention, calculated from the current data every time:
--    + "wrong_card_link": the last recheck found that the linked card is another card (and the link is still the same);
--    + unlinked cards show the reason of their last recheck;
--    – a failed run disappears as soon as a later run of the same job succeeded.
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
  select 'missing_product_image', pr.game, pr.cat, pr.id::text, pr.name_de, pr.set_name, 'No picture', null, pr.updated_at, null
    from pr left join tcg_cards c on c.id = pr.card_id
   where coalesce(array_length(pr.images, 1), 0) = 0 and c.image_small is null and c.image_large is null and pr.status in ('active', 'preorder', 'coming_soon')
  union all
  select 'unlinked_card', pr.game, pr.cat, pr.id::text, pr.name_de, pr.set_name,
         coalesce('#' || pr.card_number, 'no number') ||
           coalesce(' · last check ' || to_char(lc.checked_at, 'DD.MM.YYYY') || ': ' || left(lc.summary, 160), ''),
         null, coalesce(lc.checked_at, pr.updated_at), pr.images[1]
    from pr left join link_checks lc on lc.product_id = pr.id and lc.card_id is null
   where pr.cat in ('single', 'graded') and pr.card_id is null and pr.status in ('active', 'preorder')
  union all
  select 'wrong_card_link', pr.game, pr.cat, pr.id::text, pr.name_de, pr.set_name,
         'Checked ' || to_char(lc.checked_at, 'DD.MM.YYYY') || ': ' || left(lc.summary, 200), null, lc.checked_at, c.image_small
    from pr join link_checks lc on lc.product_id = pr.id and lc.state = 'wrong' and lc.card_id = pr.card_id
    left join tcg_cards c on c.id = pr.card_id
   where pr.status in ('active', 'preorder')
  union all
  select 'missing_set', pr.game, pr.cat, pr.id::text, pr.name_de, null, pr.kind, null, pr.updated_at, pr.images[1]
    from pr where pr.cat = 'sealed' and nullif(trim(coalesce(pr.set_name, '')), '') is null and pr.status in ('active', 'preorder', 'coming_soon')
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
  select 'failed_sync', null, 'set', r.id::text, r.source, null, left(coalesce(r.message, 'failed'), 200), r.source, r.started_at, null
    from tcg_sync_runs r
   where r.ok = false and r.started_at > now() - interval '7 days'
     and not exists (select 1 from tcg_sync_runs r2 where r2.source = r.source and r2.ok and r2.started_at > r.started_at);
end $$;
revoke all on function public.admin_issues() from public, anon;
grant execute on function public.admin_issues() to authenticated;

-- 5. Team Rocket's Wobbuffet (French, promo): it was linked to Team Rocket's Meowth #203 of Destined Rivals,
--    because both share number 203 and the old name check accepted the shared "Team Rocket's".
--    The right card is SVP Black Star Promos #203 "Team Rocket's Wobbuffet" (card 19987, picture already stored).
--    Only this one link and its set fields change – and only if the product still has the wrong link.
--    Stock, price, condition, language, SKU and product ID stay as they are.
update public.products
   set card_id = 19987, set_code = 'SVP', set_name = 'Scarlet & Violet Black Star Promos', updated_at = now()
 where id = '40d5038e-5255-4cc9-9491-bf2840864b64'
   and card_id = 24354
   and exists (select 1 from public.tcg_cards where id = 19987 and number = '203' and name = 'Team Rocket''s Wobbuffet');

-- Check (should show SVP · 203 · Team Rocket's Wobbuffet):
-- select p.name_de, p.set_code, p.card_number, p.stock, p.price_cents, c.name, c.number from products p join tcg_cards c on c.id = p.card_id where p.id = '40d5038e-5255-4cc9-9491-bf2840864b64';
