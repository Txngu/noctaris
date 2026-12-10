-- shop16.sql – remove external market prices (Cardmarket/TCGplayer via TCGdex, Scryfall, YGOPRODeck …)
-- Owner decision 10 Dec 2026. Only Noctaris' own selling prices remain. Products, orders and binders are NOT touched.
begin;
delete from public.tcg_price_history;
delete from public.tcg_prices;
-- The sync can no longer write prices, even with the secret key.
revoke execute on function public.tcg_upsert_prices(jsonb) from public, anon, authenticated, service_role;
create or replace function public.tcg_upsert_prices(p jsonb) returns int
language sql as $$ select 0 $$;
revoke execute on function public.tcg_upsert_prices(jsonb) from public, anon, authenticated;
grant execute on function public.tcg_upsert_prices(jsonb) to service_role;
commit;
