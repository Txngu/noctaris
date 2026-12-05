-- ════════════════════════════════════════════════════════════════
-- Noctaris – conditions, card images, restock e-mails (run after shop3.sql)
-- Safe to re-run.
-- ════════════════════════════════════════════════════════════════

-- ─── 1. Noctaris' own condition scale: NM · EX · GD · LP · PO ───
-- (old codes MP / HP / DMG stay valid so nothing already saved breaks)
alter table public.products drop constraint if exists products_condition_check;
alter table public.products add constraint products_condition_check
  check (condition is null or condition in ('NM','EX','GD','LP','PO','MP','HP','DMG'));
alter table public.collection_items drop constraint if exists collection_items_condition_check;
alter table public.collection_items add constraint collection_items_condition_check
  check (condition in ('NM','EX','GD','LP','PO','MP','HP','DMG'));

-- Condition guide – texts written/confirmed by Noctaris in admin.
-- Only confirmed entries are shown to customers.
create table if not exists public.condition_guide (
  code text primary key,
  sort int not null default 0,
  name_de text not null, name_fr text, name_en text,
  summary_de text, summary_fr text, summary_en text,
  wear_de text, wear_fr text, wear_en text,
  defects_de text, defects_fr text, defects_en text,
  images text[] not null default '{}',
  confirmed boolean not null default false,
  updated_at timestamptz not null default now()
);
-- Starting drafts (general wording, no exact tolerances). Noctaris checks, edits and confirms them in admin.
insert into public.condition_guide (code, sort, name_de, name_fr, name_en, summary_de, summary_fr, summary_en, wear_de, wear_fr, wear_en, defects_de, defects_fr, defects_en) values
('NM', 1, 'Near Mint', 'Near Mint', 'Near Mint',
 'Die Karte sieht praktisch wie frisch aus dem Booster aus.', 'La carte semble pratiquement sortie du booster.', 'The card looks practically fresh from the pack.',
 'Höchstens winzige Spuren, die man erst bei genauem Hinsehen bemerkt.', 'Au plus de minuscules traces visibles seulement en regardant de près.', 'At most tiny marks that you only notice when looking closely.',
 'Sichtbare weiße Stellen am Rand, Kratzer auf der Oberfläche oder Knicke gehören nicht in diese Stufe.', 'Bords blanchis visibles, rayures en surface ou plis n’entrent pas dans ce niveau.', 'Visible white edges, surface scratches or creases do not belong in this grade.'),
('EX', 2, 'Excellent', 'Excellent', 'Excellent',
 'Sehr guter Zustand mit leichten Gebrauchsspuren.', 'Très bon état avec de légères traces d’usure.', 'Very good condition with light signs of use.',
 'Leichte Spuren an Ecken oder Kanten, vereinzelt feine Oberflächenspuren.', 'Légères traces aux coins ou aux bords, quelques fines marques en surface.', 'Light wear on corners or edges, a few fine surface marks.',
 'Knicke, Dellen oder deutliche Kratzer gehören nicht in diese Stufe.', 'Plis, bosses ou rayures nettes n’entrent pas dans ce niveau.', 'Creases, dents or clear scratches do not belong in this grade.'),
('GD', 3, 'Good', 'Good', 'Good',
 'Deutlich gespielt, aber ordentlich erhalten.', 'Clairement jouée, mais bien conservée.', 'Clearly played, but well kept.',
 'Sichtbare Spuren an Ecken, Kanten und Oberfläche.', 'Traces visibles aux coins, aux bords et en surface.', 'Visible wear on corners, edges and surface.',
 'Starke Knicke oder Wasserschäden gehören nicht in diese Stufe.', 'Plis importants ou dégâts des eaux n’entrent pas dans ce niveau.', 'Heavy creases or water damage do not belong in this grade.'),
('LP', 4, 'Lightly Played', 'Lightly Played', 'Lightly Played',
 'Stark bespielt, die Karte ist aber vollständig und gut erkennbar.', 'Très jouée, mais la carte est complète et bien lisible.', 'Heavily used, but the card is complete and easy to recognise.',
 'Deutliche Spuren rundum, auch kleinere Knicke oder Dellen.', 'Usure nette tout autour, aussi de petits plis ou bosses.', 'Clear wear all round, including smaller creases or dents.',
 'Risse, fehlende Teile oder starke Verformungen gehören nicht in diese Stufe.', 'Déchirures, parties manquantes ou fortes déformations n’entrent pas dans ce niveau.', 'Tears, missing parts or strong warping do not belong in this grade.'),
('PO', 5, 'Poor', 'Poor', 'Poor',
 'Stark beschädigt – für Sammler eher als Platzhalter oder zum Spielen in Hüllen.', 'Fortement abîmée – plutôt comme carte de remplacement ou pour jouer en pochette.', 'Heavily damaged – mostly a placeholder or for playing in sleeves.',
 'Starke Spuren jeder Art.', 'Fortes traces de toute sorte.', 'Heavy wear of any kind.',
 'z. B. starke Knicke, Risse, Wasserschäden, Beschriftung oder Verformung.', 'p. ex. plis importants, déchirures, dégâts des eaux, écriture ou déformation.', 'e.g. heavy creases, tears, water damage, writing or warping.')
on conflict (code) do nothing;

-- ─── 2. Card images set by an admin are kept by the weekly sync ─
alter table public.tcg_cards add column if not exists image_admin boolean not null default false;

create or replace function public.tcg_upsert_cards(p_set bigint, p jsonb)
returns table (external_id text, id bigint)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  return query
  insert into tcg_cards as t (set_id, game, external_id, number, number_sort, name, names, rarity, category,
    image_small, image_large, details, synced_at)
  select p_set, s.game, x->>'external_id', x->>'number', (x->>'number_sort')::int, x->>'name',
    coalesce(x->'names','{}'::jsonb), x->>'rarity', x->>'category', x->>'image_small', x->>'image_large',
    coalesce(x->'details','{}'::jsonb), now()
  from jsonb_array_elements(p) x, tcg_sets s where s.id = p_set
  on conflict (set_id, external_id) do update set
    number = coalesce(excluded.number, t.number),
    number_sort = coalesce(excluded.number_sort, t.number_sort),
    name = coalesce(excluded.name, t.name),
    names = t.names || excluded.names,
    rarity = coalesce(excluded.rarity, t.rarity),
    category = coalesce(excluded.category, t.category),
    image_small = case when t.image_admin then t.image_small else coalesce(excluded.image_small, t.image_small) end,
    image_large = case when t.image_admin then t.image_large else coalesce(excluded.image_large, t.image_large) end,
    details = t.details || excluded.details,
    synced_at = now()
  returning t.external_id, t.id;
end $$;
revoke all on function public.tcg_upsert_cards(bigint, jsonb) from public, anon, authenticated;
grant execute on function public.tcg_upsert_cards(bigint, jsonb) to service_role;

-- Admins may set a card image (everything else in the card database stays read-only).
drop policy if exists "admin card images" on public.tcg_cards;
create policy "admin card images" on public.tcg_cards for update using (is_admin()) with check (is_admin());
grant update (image_small, image_large, image_admin) on public.tcg_cards to authenticated;

-- Sets with cards that have no image (admin overview).
create or replace view public.tcg_missing_images with (security_invoker = true) as
select s.id as set_id, s.game, s.region, s.lang, s.external_id, s.code, s.name, s.names,
       count(*) filter (where c.image_small is null and c.image_large is null)::int as missing,
       count(*)::int as total
from tcg_sets s join tcg_cards c on c.set_id = s.id
group by s.id
having count(*) filter (where c.image_small is null and c.image_large is null) > 0;
grant select on public.tcg_missing_images to authenticated;

-- ─── 3. Wishlist restock e-mails ────────────────────────────────
alter table public.profiles add column if not exists notify_restock boolean not null default true;
alter table public.profiles add column if not exists unsub_token uuid not null default gen_random_uuid();
alter table public.profiles add column if not exists lang text check (lang is null or lang in ('de','fr','en')); -- language for e-mails

create table if not exists public.restock_notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade,
  email text not null,
  product_id uuid references public.products on delete cascade,
  card_id bigint references public.tcg_cards on delete set null,
  status text not null default 'pending' check (status in ('pending','sent','error','skipped')),
  error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
-- One waiting mail per customer and item – re-imports or several copies never queue a second one.
create unique index if not exists restock_one_pending on public.restock_notifications
  (user_id, (coalesce('c' || card_id::text, 'p' || product_id::text))) where status = 'pending';
create index if not exists restock_time on public.restock_notifications (created_at desc);

-- Sellable = visible in the shop and at least one in stock.
create or replace function public.queue_restock() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  was boolean := false;
  now_ok boolean := new.stock > 0 and new.status in ('active','preorder');
begin
  if tg_op = 'UPDATE' then was := old.stock > 0 and old.status in ('active','preorder'); end if;
  if was or not now_ok then return new; end if; -- only the step "not available → available"

  -- Customers who saved this exact product.
  insert into restock_notifications (user_id, email, product_id)
  select w.user_id, u.email, new.id
  from wishlist w join profiles pr on pr.id = w.user_id and pr.notify_restock join auth.users u on u.id = w.user_id
  where w.product_id = new.id and u.email is not null
  on conflict do nothing;

  -- Customers who want this card (single cards linked to the card database).
  if new.card_id is not null then
    insert into restock_notifications (user_id, email, product_id, card_id)
    select cw.user_id, u.email, new.id, new.card_id
    from collection_wants cw join profiles pr on pr.id = cw.user_id and pr.notify_restock join auth.users u on u.id = cw.user_id
    where cw.card_id = new.card_id and u.email is not null
    on conflict do nothing;
  end if;
  return new;
end $$;
drop trigger if exists products_restock on public.products;
create trigger products_restock after insert or update of stock, status on public.products
  for each row execute function public.queue_restock();

-- Unsubscribe link in every e-mail (works without signing in).
create or replace function public.unsubscribe_restock(p_token uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update profiles set notify_restock = false where unsub_token = p_token;
  if not found then return false; end if;
  update restock_notifications set status = 'skipped', error = 'unsubscribed'
  where status = 'pending' and user_id = (select id from profiles where unsub_token = p_token);
  return true;
end $$;
grant execute on function public.unsubscribe_restock(uuid) to anon, authenticated;

alter table public.condition_guide enable row level security;
alter table public.restock_notifications enable row level security;
drop policy if exists "read guide" on public.condition_guide;
drop policy if exists "admin guide" on public.condition_guide;
drop policy if exists "admin restock" on public.restock_notifications;
drop policy if exists "admin profiles" on public.profiles;
create policy "read guide" on public.condition_guide for select using (confirmed or is_admin());
create policy "admin guide" on public.condition_guide for all using (is_admin()) with check (is_admin());
create policy "admin restock" on public.restock_notifications for all using (is_admin()) with check (is_admin());
-- Admins may change notification preferences of customers (not the admin flag – see column grant).
create policy "admin profiles" on public.profiles for update using (is_admin()) with check (is_admin());

-- Customers change their own setting; the admin flag stays protected by the existing policy.
grant select on public.condition_guide to anon, authenticated;
grant insert, update, delete on public.condition_guide to authenticated;
grant select, update on public.restock_notifications to authenticated;
grant all on public.condition_guide, public.restock_notifications to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
