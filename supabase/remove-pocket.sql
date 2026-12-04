-- Removes Pokémon TCG Pocket (digital-only) sets that an earlier sync imported.
-- The set ids are the ones TCGdex lists under its series "tcgp" (checked 4 Dec 2026).
-- Cards, prices, price history and collection entries of these sets are removed with them
-- (on delete cascade). New Pocket sets are skipped by the sync job itself.
delete from public.tcg_sets
where game = 'pokemon'
  and (
    series = 'Pokémon TCG Pocket'
    or external_id in ('P-A','A1','A1a','A2','A2a','A2b','A3','A3a','A3b','A4','A4a','B1','B1a','B2','B2a')
       and region = 'eu'
  );

-- Refresh the counts shown on the database start page.
select public.tcg_after_sync();
