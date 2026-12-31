-- shop44.sql – 31 Dec 2026
-- New accessory type "graded_guard" (graded card guards / slab protectors – owner, 31 Dec 2026).
-- products.kind has no CHECK constraint, so only admin_issues() needs to know it is an accessory
-- (otherwise it would be listed as "sealed" in Admin → Needs attention). Same function as shop27, one list longer.
-- Non-destructive, idempotent: create or replace only. Safe to run twice.

create or replace function public.admin_issues()
returns table (issue text, game text, category text, item_id text, name text, set_name text, detail text, provider text, detected_at timestamptz, image text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  return query
  with pr as (
    select p.*, case when p.kind = 'single' then 'single' when p.kind = 'graded' then 'graded'
                     when p.kind in ('sleeves', 'toploader', 'binder', 'deckbox', 'playmat', 'storage_box', 'card_protection', 'graded_guard') then 'accessory' else 'sealed' end as cat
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


revoke all on function public.admin_issues() from public, anon;
grant execute on function public.admin_issues() to authenticated;
