-- ════════════════════════════════════════════════════════════════
-- Table access for the website (run after schema.sql and catalog.sql).
-- Newer Supabase projects don't open new tables to the API by default.
-- These grants only open the door; Row Level Security still decides
-- which rows each visitor may see or change.
-- ════════════════════════════════════════════════════════════════
grant usage on schema public to anon, authenticated, service_role;

-- Visitors (not signed in): read only, plus newsletter and event sign-ups.
grant select on all tables in schema public to anon;
grant insert on public.newsletter, public.event_signups to anon;

-- Signed-in users: RLS limits them to their own collection, wishlist, reviews;
-- admin rights come from profiles.is_admin through RLS.
grant select, insert, update, delete on all tables in schema public to authenticated;

-- Sync job (secret key).
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

-- Functions used by the website.
grant execute on function public.my_set_progress(text) to authenticated;
grant execute on function public.event_spots_taken(uuid) to anon, authenticated;
grant execute on function public.is_admin() to anon, authenticated;
grant execute on function public.has_bought(uuid) to authenticated;
grant execute on function public.product_sold(uuid) to anon, authenticated;

-- Sync functions: only the sync job.
grant execute on function public.tcg_upsert_set(jsonb) to service_role;
grant execute on function public.tcg_upsert_cards(bigint, jsonb) to service_role;
grant execute on function public.tcg_upsert_prices(jsonb) to service_role;
grant execute on function public.tcg_after_sync() to service_role;
