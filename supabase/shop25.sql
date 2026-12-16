-- shop25.sql – keep what you checked or edited when a new Excel is imported (run after shop24.sql; safe to run twice).
-- Only adds two columns; no data is changed. Both tables are admin-only (row level security from shop3/shop20).

-- 1) A card link you set by hand is "locked": the recheck after an import does not touch it and the import
--    does not overwrite it – unless the Excel changes the card itself (set, number, name or language).
alter table public.link_checks add column if not exists locked boolean not null default false;

-- 2) Fields of a product where you chose "keep my shop value" in the import preview. Remembered for the next imports.
alter table public.product_private add column if not exists keep_fields text[] not null default '{}';
