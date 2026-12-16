-- shop27b.sql – access rights for the tables of shop27.sql (run after shop27.sql; safe to run twice).
-- shop27.sql created the tables but did not grant access, so the admin page could not read them.
-- Row level security still applies: only admins see or change these rows.
grant select, insert, update, delete on public.card_xref to authenticated;
grant select, insert, update, delete on public.set_xref to authenticated;
grant select, insert, update, delete on public.source_conflicts to authenticated;
grant select, insert, update, delete on public.catalog_candidates to authenticated;
grant select, update on public.catalog_sources to authenticated;
grant all on public.card_xref, public.set_xref, public.source_conflicts, public.catalog_candidates, public.catalog_sources to service_role;
grant execute on function public.card_number_key(text) to anon, authenticated, service_role;
