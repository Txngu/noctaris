-- shop29.sql – clean-up of one wrong CardCorpus link (run after shop28.sql; safe to run twice).
-- Our set "M-P" (Japanese Mega Evolution Promos, id 389) was mixed up with CardCorpus "MP" (Miscellaneous Promos):
-- 210 Miscellaneous Promos cards were added to the wrong set. The website code is fixed (exact set codes first,
-- only cards with a printed number). This removes ONLY those 210 wrongly added cards – and only if nobody uses them
-- (no product, binder, collection, wishlist, featured card, restock e-mail). Nothing else is changed.

delete from public.tcg_cards c
 where c.set_id = 389
   and c.external_id like 'cardcorpus:japanese/miscellaneous-promos/%'
   and not exists (select 1 from public.products p where p.card_id = c.id or p.ref_card_id = c.id)
   and not exists (select 1 from public.collection_items x where x.card_id = c.id)
   and not exists (select 1 from public.collection_wants x where x.card_id = c.id)
   and not exists (select 1 from public.binder_slots x where x.card_id = c.id)
   and not exists (select 1 from public.binder_cards x where x.card_id = c.id)
   and not exists (select 1 from public.featured_cards x where x.card_id = c.id)
   and not exists (select 1 from public.restock_notifications x where x.card_id = c.id);

-- the wrong translations for set 389 (the right link "japanese/mega-evolution-promos" stays)
delete from public.card_xref where set_id = 389 and provider = 'cardcorpus' and external_id like 'japanese/miscellaneous-promos/%';
delete from public.set_xref where set_id = 389 and provider = 'cardcorpus' and external_id = 'japanese/miscellaneous-promos';
delete from public.source_conflicts where set_id = 389 and provider = 'cardcorpus' and external_id like 'japanese/miscellaneous-promos/%';
update public.tcg_sets set cards_available = (select count(*) from public.tcg_cards where set_id = 389) where id = 389;
-- the set itself can be added later as its own set ("Miscellaneous Promos") under New sets found
update public.catalog_candidates set status = 'pending', set_id = null where provider = 'cardcorpus' and kind = 'set' and external_id = 'japanese/miscellaneous-promos' and status <> 'rejected';
