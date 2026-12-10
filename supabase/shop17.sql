-- shop17.sql – official English names for Asian Pokémon cards (from CardCorpus, CC BY 4.0).
-- Stored as names.en; the original Japanese/Korean/Chinese/Thai name stays in "name" (search, matching).
-- Only the sync (secret key) can write; customers and admins only read.
create or replace function public.tcg_set_card_en_names(p jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update tcg_cards c set names = c.names || jsonb_build_object('en', left(trim(x->>'en'), 200))
  from jsonb_array_elements(p) x
  where c.id = (x->>'id')::bigint and c.game = 'pokemon'
    and coalesce(trim(x->>'en'), '') <> ''
    and c.names->>'en' is distinct from left(trim(x->>'en'), 200);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.tcg_set_card_en_names(jsonb) from public, anon, authenticated;
grant execute on function public.tcg_set_card_en_names(jsonb) to service_role;
