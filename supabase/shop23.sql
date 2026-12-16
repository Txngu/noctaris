-- ════════════════════════════════════════════════════════════════════════════
-- shop23.sql – picture language rules + reference pictures. Run once in Supabase → SQL Editor
-- (after shop20.sql). Safe to run again. Stock, prices, languages and SKUs are not changed.
--
-- Picture language rules (the card's own language is never changed):
--   EN/DE/FR/IT/ES/PT … → English picture (our European catalogue is English)
--   Japanese            → Japanese picture
--   Korean, Thai, Indonesian … → Japanese picture
--   Chinese (simpl./trad.)     → Chinese picture, else Japanese picture
-- A product keeps its own catalogue card (card_id = the physical printing). When that printing is not in the
-- card database, ref_card_id points to the verified Japanese card with the same artwork (same set code,
-- number and name) – used ONLY as picture. As soon as the own printing is linked, its picture wins.
-- ════════════════════════════════════════════════════════════════════════════

alter table public.products add column if not exists ref_card_id bigint references public.tcg_cards(id) on delete set null;
comment on column public.products.ref_card_id is 'Reference picture only (e.g. Japanese card for a Korean product). Never the physical printing.';
create index if not exists products_ref_card on public.products (ref_card_id) where ref_card_id is not null;

-- Product list view: own card picture first, then the reference picture. European products show the English
-- picture (no more German/French picture lookups – fewer requests, one stored picture per artwork).
drop view if exists public.product_cards;
create view public.product_cards with (security_invoker = true) as
select p.*,
  (select round(avg(r.rating)::numeric, 1) from reviews r where r.product_id = p.id and r.approved) as rating_avg,
  (select count(*) from reviews r where r.product_id = p.id and r.approved)::int as rating_count,
  public.product_sold(p.id) as sold_count,
  coalesce(c.image_small, c.image_large, rc.image_small, rc.image_large) as card_image,
  coalesce(c.image_large, c.image_small, rc.image_large, rc.image_small) as card_image_large,
  case
    when c.image_small is not null or c.image_large is not null then
      case when c.image_note like 'lang:%' then substr(c.image_note, 6) when s.region = 'as' then s.lang else 'en' end
    when rc.id is not null then case when rs.region = 'as' then rs.lang else 'en' end
  end as card_image_lang
from products p
left join tcg_cards c on c.id = p.card_id
left join tcg_sets s on s.id = c.set_id
left join tcg_cards rc on rc.id = p.ref_card_id
left join tcg_sets rs on rs.id = rc.set_id;
grant select on public.product_cards to anon, authenticated;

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
  union all
  select 'unlinked_card', pr.game, pr.cat, pr.id::text, pr.name_de, pr.set_name,
         coalesce('#' || pr.card_number, 'no number') ||
           coalesce(' · last check ' || to_char(lc.checked_at, 'DD.MM.YYYY') || ': ' || left(lc.summary, 160), ''),
         null, coalesce(lc.checked_at, pr.updated_at), pr.images[1]
    from pr left join link_checks lc on lc.product_id = pr.id and lc.card_id is null
   where pr.cat in ('single', 'graded') and pr.card_id is null and pr.ref_card_id is null and pr.status in ('active', 'preorder')
  union all
  -- Korean/Chinese/Thai … card whose own printing is not in the card database: shown with a verified Japanese
  -- reference picture. Not a missing picture – a gap of the card database (API coverage).
  select 'reference_picture_only', pr.game, pr.cat, pr.id::text, pr.name_de, pr.set_name,
         pr.card_language || ' printing not in the card database – Japanese reference picture #' || rc.number || ' shown',
         null, pr.updated_at, rc.image_small
    from pr join tcg_cards rc on rc.id = pr.ref_card_id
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
