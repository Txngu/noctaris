-- Noctaris shop – update 8. Run once in Supabase → SQL Editor (after shop7.sql). Safe to run again.
--   1. 7 conditions like Cardmarket: MT · NM · EX · GD · LP · PL · PO
--   2. Collection per card language
--   3. Featured cards for the home banner (admin)
--   4. Shopping cart saved in the account

do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'tcg_sets' and column_name = 'logo_admin') then
    raise exception 'Please run shop7.sql first, then shop8.sql again.';
  end if;
end $$;

-- ─── 1. Conditions ────────────────────────────────────────────
alter table public.products drop constraint if exists products_condition_check;
alter table public.products add constraint products_condition_check
  check (condition is null or condition in ('MT','NM','EX','GD','LP','PL','PO','MP','HP','DMG'));
alter table public.collection_items drop constraint if exists collection_items_condition_check;
alter table public.collection_items add constraint collection_items_condition_check
  check (condition in ('MT','NM','EX','GD','LP','PL','PO','MP','HP','DMG'));

-- New guide entries are drafts (not public) until Noctaris checks and ticks "Confirmed".
insert into public.condition_guide (code, sort, name_de, name_fr, name_en, summary_de, summary_fr, summary_en, wear_de, wear_fr, wear_en, defects_de, defects_fr, defects_en) values
('MT', 0, 'Mint', 'Mint', 'Mint',
 'Perfekter Zustand – keinerlei Spuren.', 'État parfait – aucune trace.', 'Perfect condition – no marks at all.',
 'Keine sichtbaren Spuren, auch nicht bei genauem Hinsehen.', 'Aucune trace visible, même en regardant de près.', 'No visible marks, even when looking closely.',
 'Jede sichtbare Spur gehört nicht in diese Stufe.', 'Toute trace visible n’entre pas dans ce niveau.', 'Any visible mark does not belong in this grade.'),
('PL', 6, 'Played', 'Played', 'Played',
 'Stark gespielt mit deutlichen Schäden, aber noch vollständig.', 'Très jouée avec des dégâts nets, mais encore complète.', 'Heavily played with clear damage, but still complete.',
 'Starke Spuren rundum, z. B. Knicke an Ecken, viele Kratzer oder Flecken.', 'Forte usure tout autour, p. ex. coins pliés, nombreuses rayures ou taches.', 'Heavy wear all round, e.g. bent corners, many scratches or stains.',
 'Risse, fehlende Teile oder Wasserschäden gehören nicht in diese Stufe.', 'Déchirures, parties manquantes ou dégâts des eaux n’entrent pas dans ce niveau.', 'Tears, missing parts or water damage do not belong in this grade.')
on conflict (code) do nothing;
update public.condition_guide set sort = case code when 'MT' then 0 when 'NM' then 1 when 'EX' then 2 when 'GD' then 3 when 'LP' then 4 when 'PL' then 5 when 'PO' then 6 else sort end;

-- ─── 2. Collection per card language ──────────────────────────
-- '' = language not known (entries saved before languages existed). New entries always carry a language.
alter table public.collection_items add column if not exists lang text not null default '';
do $$ begin
  if not exists (
    select 1 from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
    where c.conrelid = 'public.collection_items'::regclass and c.contype = 'p' and a.attname = 'lang'
  ) then
    alter table public.collection_items drop constraint if exists collection_items_pkey;
    alter table public.collection_items add constraint collection_items_pkey primary key (user_id, card_id, condition, foil, lang);
  end if;
end $$;

-- ─── 3. Featured cards in the home banner ─────────────────────
-- Chosen by Noctaris in Admin → Featured cards. Position 1 is the big card in the middle.
create table if not exists public.featured_cards (
  id bigint generated always as identity primary key,
  card_id bigint not null references public.tcg_cards on delete cascade,
  position int not null default 0,
  visible boolean not null default true,
  created_at timestamptz not null default now(),
  unique (card_id)
);
alter table public.featured_cards enable row level security;
drop policy if exists "read featured" on public.featured_cards;
drop policy if exists "admin featured" on public.featured_cards;
create policy "read featured" on public.featured_cards for select using (visible or is_admin());
create policy "admin featured" on public.featured_cards for all using (is_admin()) with check (is_admin());
grant select on public.featured_cards to anon, authenticated;
grant insert, update, delete on public.featured_cards to authenticated;

-- ─── 4. Shopping cart saved in the account ────────────────────
-- Guests keep their cart in the browser; signed-in customers' carts live here (all devices).
-- Prices are never stored: checkout always reads price and stock from products.
create table if not exists public.cart_items (
  user_id uuid not null references auth.users on delete cascade,
  product_id uuid not null references public.products on delete cascade,
  qty int not null check (qty between 1 and 999),
  updated_at timestamptz not null default now(),
  primary key (user_id, product_id)
);
alter table public.cart_items enable row level security;
drop policy if exists "own cart" on public.cart_items;
create policy "own cart" on public.cart_items for all using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.cart_items to authenticated;
