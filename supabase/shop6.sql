-- Noctaris shop – update 6. Run once in Supabase → SQL Editor (after shop5.sql). Safe to run again.
-- English names for Japanese Pokémon sets (unofficial, as used by collectors – list checked against
-- tcgcollector.com on 5 Dec 2026: matched by set code, or by release date + card count, 30 pairs by hand).
-- Other Asian languages get the same name only when their set has the same code AND the same
-- official card count as the Japanese set (same set, other language).

do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'tcg_sets' and column_name = 'name_noctaris') then
    raise exception 'Please run shop5.sql first, then shop6.sql again.';
  end if;
end $$;

create table if not exists public.as_set_names_en (external_id text primary key, name_en text not null);
alter table public.as_set_names_en enable row level security; -- internal list, not readable by visitors
insert into public.as_set_names_en (external_id, name_en)
select key, value from jsonb_each_text('{"ADV1": "ADV Expansion Pack", "ADV2": "Miracle of the Desert", "ADV3": "Rulers of the Heavens", "ADV4": "Magma vs Aqua: Two Ambitions", "ADV5": "Undone Seal", "BW1a": "Black Collection", "BW1b": "White Collection", "BW2": "Red Collection", "BW3a": "Psycho Drive", "BW3b": "Hail Blizzard", "BW4": "Dark Rush", "BW5a": "Dragon Blast", "BW5b": "Dragon Blade", "BW6a": "Freeze Bolt", "BW6b": "Cold Flare", "BW7": "Plasma Gale", "BW8a": "Spiral Force", "BW8b": "Thunder Knuckle", "BW9": "Megalo Cannon", "CP1": "Team Magma vs Team Aqua: Double Crisis", "CP2": "Legendary Shine Collection", "CP3": "PokéKyun Collection", "CP4": "EX × M × BREAK Premium Champion Pack", "CP5": "Mythical & Legendary Dream Shine Collection", "CP6": "Expansion Pack 20th Anniversary", "DS": "Dragon Selection", "E1": "Base Expansion Pack", "E2": "The Town on No Map", "E3": "Wind from the Sea", "E4": "Split Earth", "E5": "Mysterious Mountains", "EBB": "EX Battle Boost", "L1a": "HeartGold Collection", "L1b": "SoulSilver Collection", "L2": "Reviving Legends", "L3": "Clash at the Summit", "LL": "Lost Link", "M-P": "Mega Evolution Promos", "M1L": "Mega Brave", "M1S": "Mega Symphonia", "M2": "Inferno X", "M2a": "MEGA Dream ex", "M3": "Nullifying Zero", "M4": "Ninja Spinner", "M5": "Abyss Eye", "M6": "Storm Emeralda", "M6a": "30th Celebration", "MBG": "Mega Gengar ex MEGA Starter Set", "MC": "Start Deck 100 Battle Collection", "MF": "30th Celebration Premium Deck Set: Espeon & Umbreon", "PCG1": "Flight of Legends", "PCG10": "World Champions Pack", "PCG2": "Clash of the Blue Sky", "PCG3": "Team Rocket Strikes Back", "PCG4": "Golden Sky, Silvery Ocean", "PCG5": "Mirage Forest", "PCG6": "Holon Research Tower", "PCG7": "Holon Phantom", "PCG8": "Miracle Crystal", "PCG9": "Offense and Defense of the Furthest Ends", "PMCG1": "Expansion Pack", "PMCG2": "Pokémon Jungle", "PMCG3": "Mystery of the Fossils", "PMCG4": "Team Rocket", "PMCG5": "Leaders'' Stadium", "PMCG6": "Challenge from the Darkness", "S10D": "Time Gazer", "S10P": "Space Juggler", "S10a": "Dark Phantasma", "S10b": "Pokémon GO", "S11": "Lost Abyss", "S11a": "Incandescent Arcana", "S12": "Paradigm Trigger", "S12a": "VSTAR Universe", "S1H": "Shield", "S1W": "Sword", "S1a": "VMAX Rising", "S2": "Rebellion Crash", "S2a": "Explosive Walker", "S3": "Infinity Zone", "S3a": "Legendary Heartbeat", "S4": "Amazing Volt Tackle", "S4a": "Shiny Star V", "S5I": "Single Strike Master", "S5R": "Rapid Strike Master", "S5a": "Matchless Fighters", "S6H": "Silver Lance", "S6K": "Jet-Black Spirit", "S6a": "Eevee Heroes", "S7D": "Skyscraping Perfection", "S7R": "Blue Sky Stream", "S8": "Fusion Arts", "S8a": "25th Anniversary Collection", "S8b": "VMAX Climax", "S9": "Star Birth", "S9a": "Battle Region", "SC": "Shiny Collection", "SM0": "Pikachu''s New Friends", "SM1+": "Sun & Moon Enhanced Expansion Pack", "SM10": "Double Blaze", "SM10a": "GG End", "SM10b": "Sky Legend", "SM11": "Miracle Twin", "SM11a": "Remix Bout", "SM11b": "Dream League", "SM12": "Alter Genesis", "SM12a": "Tag All Stars", "SM1M": "Moon Collection", "SM1S": "Sun Collection", "SM1p": "Sun & Moon Enhanced Expansion Pack", "SM2K": "Islands Await You", "SM2L": "Alolan Moonlight", "SM2p": "Facing a New Trial", "SM3H": "To Have Seen the Battle Rainbow", "SM3N": "Darkness that Consumes Light", "SM3p": "Shining Legends", "SM4+": "GX Battle Boost", "SM4A": "Ultradimensional Beasts", "SM4S": "Awakened Heroes", "SM4p": "GX Battle Boost", "SM5+": "Ultra Force", "SM5M": "Ultra Moon", "SM5S": "Ultra Sun", "SM5p": "Ultra Force", "SM6": "Forbidden Light", "SM6a": "Dragon Storm", "SM6b": "Champion Road", "SM7": "Sky-Splitting Charisma", "SM7a": "Thunderclap Spark", "SM7b": "Fairy Rise", "SM8": "Super-Burst Impact", "SM8a": "Dark Order", "SM8b": "GX Ultra Shiny", "SM9": "Tag Bolt", "SM9a": "Night Unison", "SM9b": "Full Metal Wall", "SMP2": "Great Detective Pikachu", "SV-P": "Scarlet & Violet Promos", "SV10": "The Glory of Team Rocket", "SV11B": "Black Bolt", "SV11W": "White Flare", "SV1S": "Scarlet ex", "SV1V": "Violet ex", "SV1a": "Triplet Beat", "SV2D": "Clay Burst", "SV2P": "Snow Hazard", "SV2a": "Pokémon Card 151", "SV3": "Ruler of the Black Flame", "SV3a": "Raging Surf", "SV4K": "Ancient Roar", "SV4M": "Future Flash", "SV4a": "Shiny Treasure ex", "SV5K": "Wild Force", "SV5M": "Cyber Judge", "SV5a": "Crimson Haze", "SV6": "Mask of Change", "SV6a": "Night Wanderer", "SV7": "Stellar Miracle", "SV7a": "Paradise Dragona", "SV8": "Super Electric Breaker", "SV8a": "Terastal Festival ex", "SV9": "Battle Partners", "SV9a": "Hot Air Arena", "SVK": "Stellar Miracle Deck Build Box", "SVLN": "Sylveon ex Starter Set Tera Type: Stellar", "SVLS": "Ceruledge ex Starter Set Tera Type: Stellar", "VS1": "Pokémon VS", "WCS23": "World Championships 2023 Yokohama Deck: Pikachu", "XY10": "Awakening Psychic King", "XY11a": "Fever-Burst Fighter", "XY11b": "Cruel Traitor", "XY1a": "Collection X", "XY1b": "Collection Y", "XY2": "Wild Blaze", "XY3": "Rising Fist", "XY4": "Phantom Gate", "XY5a": "Gaia Volcano", "XY5b": "Tidal Storm", "XY6": "Emerald Break", "XY7": "Bandit Ring", "XY8a": "Blue Shock", "XY8b": "Red Flash", "XY9": "Rage of the Broken Heavens", "neo1": "Gold, Silver, to a New World...", "neo2": "Crossing the Ruins...", "neo3": "Awakening Legends", "neo4": "Darkness, and to Light...", "sm2+": "Facing a New Trial", "web1": "Pokémon Web"}'::jsonb)
on conflict (external_id) do update set name_en = excluded.name_en;

-- Japanese sets
update public.tcg_sets s set name_noctaris = n.name_en
from public.as_set_names_en n
where s.game = 'pokemon' and s.region = 'as' and s.lang = 'ja' and s.external_id = n.external_id;

-- Same set in another Asian language (same code and same official card count as the Japanese set)
update public.tcg_sets s set name_noctaris = j.name_noctaris
from public.tcg_sets j
where s.game = 'pokemon' and s.region = 'as' and s.lang <> 'ja'
  and j.game = 'pokemon' and j.region = 'as' and j.lang = 'ja'
  and j.external_id = s.external_id and j.name_noctaris is not null
  and s.card_count_official is not null and s.card_count_official = j.card_count_official;

-- Keep doing this after every card sync (new sets / new languages).
create or replace function public.apply_as_set_names() returns void
language sql security definer set search_path = public as $f$
  update tcg_sets s set name_noctaris = n.name_en from as_set_names_en n
  where s.game = 'pokemon' and s.region = 'as' and s.lang = 'ja' and s.external_id = n.external_id and s.name_noctaris is null;
  update tcg_sets s set name_noctaris = j.name_noctaris from tcg_sets j
  where s.game = 'pokemon' and s.region = 'as' and s.lang <> 'ja' and s.name_noctaris is null
    and j.game = 'pokemon' and j.region = 'as' and j.lang = 'ja' and j.external_id = s.external_id and j.name_noctaris is not null
    and s.card_count_official is not null and s.card_count_official = j.card_count_official;
$f$;
revoke all on function public.apply_as_set_names() from public, anon, authenticated;
grant execute on function public.apply_as_set_names() to service_role;

-- The Excel import only fills names that are still empty (the checked list above wins).
create or replace function public.admin_set_noctaris_names(p jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not is_admin() then raise exception 'admin only'; end if;
  update tcg_sets s set name_noctaris = nullif(trim(x->>'name'), '')
  from jsonb_array_elements(p) x
  where s.id = (x->>'set_id')::bigint and s.region = 'as' and s.name_noctaris is null and nullif(trim(x->>'name'), '') is not null;
  get diagnostics n = row_count;
  return n;
end $$;

-- ─── Binders 2.0 (layout like collector binder apps) ──────────
-- Grid sizes 2×2 … 6×6, "one Pokémon" binders and per-binder display options.
alter table public.binders add column if not exists cols int not null default 3;
alter table public.binders add column if not exists dex_id int;            -- "one Pokémon" binder: National Pokédex number
alter table public.binders add column if not exists region text;           -- for set/Pokémon binders: eu / as
alter table public.binders add column if not exists lang text;             -- for AS: ja, zh-tw …
alter table public.binders add column if not exists options jsonb not null default '{}'::jsonb; -- dim_missing, show_prices, show_badge
update public.binders set cols = case slots when 4 then 2 when 12 then 4 else 3 end where cols = 3 and slots in (4, 12);
alter table public.binders drop constraint if exists binders_slots_check;
alter table public.binders add constraint binders_slots_check check (slots in (4, 9, 12, 16, 20, 25, 36));
alter table public.binders drop constraint if exists binders_cols_check;
alter table public.binders add constraint binders_cols_check check (cols between 2 and 6);
alter table public.binders drop constraint if exists binders_kind_check;
alter table public.binders add constraint binders_kind_check check (kind in ('custom', 'set', 'pokemon'));
alter table public.binders drop constraint if exists binders_pokemon_check;
alter table public.binders add constraint binders_pokemon_check check (kind <> 'pokemon' or dex_id between 1 and 2000);

-- Add several cards at once, optionally at a given place (others move back). Runs with the caller's rights (RLS).
create or replace function public.binder_add_cards(p_binder uuid, p_cards bigint[], p_at int default null)
returns int language plpgsql security invoker set search_path = public as $$
declare n int; at_ int; new_ids bigint[];
begin
  select array_agg(c order by o) into new_ids
  from unnest(p_cards) with ordinality as u(c, o)
  where not exists (select 1 from binder_cards bc where bc.binder_id = p_binder and bc.card_id = u.c);
  n := coalesce(array_length(new_ids, 1), 0);
  if n = 0 then return 0; end if;
  if p_at is null then
    select coalesce(max(position) + 1, 0) into at_ from binder_cards where binder_id = p_binder;
  else
    at_ := greatest(p_at, 0);
    update binder_cards set position = position + n where binder_id = p_binder and position >= at_;
  end if;
  insert into binder_cards (binder_id, card_id, position)
  select p_binder, c, at_ + o - 1 from unnest(new_ids) with ordinality as u(c, o);
  return n;
end $$;
grant execute on function public.binder_add_cards(uuid, bigint[], int) to authenticated;
