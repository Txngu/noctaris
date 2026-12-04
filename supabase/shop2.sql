-- ════════════════════════════════════════════════════════════════
-- Noctaris – shop additions (run after schema.sql, catalog.sql, grants.sql)
-- Safe to re-run.
-- ════════════════════════════════════════════════════════════════

-- Single cards in the shop can be linked to a card in the Kartendatenbank
-- (image, set, number and rarity then come from there).
alter table public.products add column if not exists card_id bigint references public.tcg_cards on delete set null;
alter table public.products add column if not exists card_language text; -- DE, EN, JP … for single cards
create index if not exists products_card on public.products (card_id);

-- Rebuild the product view so it includes the new columns.
drop view if exists public.product_cards;
create view public.product_cards with (security_invoker = true) as
select p.*,
  (select round(avg(r.rating)::numeric, 1) from reviews r where r.product_id = p.id and r.approved) as rating_avg,
  (select count(*) from reviews r where r.product_id = p.id and r.approved)::int as rating_count,
  public.product_sold(p.id) as sold_count
from products p;

-- Info and legal pages (Über uns, Versand, AGB, Impressum …), edited in admin.
create table if not exists public.site_pages (
  slug text primary key,
  title_de text not null, title_fr text, title_en text,
  body_de text not null default '', body_fr text, body_en text,
  updated_at timestamptz not null default now()
);
alter table public.site_pages enable row level security;
drop policy if exists "read pages" on public.site_pages;
drop policy if exists "admin pages" on public.site_pages;
create policy "read pages" on public.site_pages for select using (true);
create policy "admin pages" on public.site_pages for all using (is_admin()) with check (is_admin());

-- Page shells (empty until you write the text in admin – the site says so).
insert into public.site_pages (slug, title_de, title_fr, title_en) values
  ('ueber-uns', 'Über uns', 'À propos', 'About us'),
  ('versand', 'Versand & Lieferung', 'Livraison', 'Shipping & delivery'),
  ('zahlung', 'Zahlungsarten', 'Moyens de paiement', 'Payment methods'),
  ('widerruf', 'Rückgabe & Widerruf', 'Retours & rétractation', 'Returns & withdrawal'),
  ('faq', 'Häufige Fragen', 'FAQ', 'FAQ'),
  ('kontakt', 'Kontakt', 'Contact', 'Contact'),
  ('agb', 'AGB', 'CGV', 'Terms & conditions'),
  ('datenschutz', 'Datenschutz', 'Confidentialité', 'Privacy'),
  ('impressum', 'Impressum', 'Mentions légales', 'Legal notice'),
  ('cookies', 'Cookie-Einstellungen', 'Cookies', 'Cookies')
on conflict (slug) do nothing;

-- Contact form messages (read in admin).
create table if not exists public.contact_messages (
  id bigint generated always as identity primary key,
  name text not null check (length(name) between 2 and 80),
  email text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  message text not null check (length(message) between 5 and 4000),
  created_at timestamptz not null default now(),
  handled boolean not null default false
);
alter table public.contact_messages enable row level security;
drop policy if exists "send contact" on public.contact_messages;
drop policy if exists "admin contact" on public.contact_messages;
create policy "send contact" on public.contact_messages for insert with check (true);
create policy "admin contact" on public.contact_messages for all using (is_admin()) with check (is_admin());

-- Free-shipping row (the third option in the checkout reference).
insert into public.shipping_rates (code, name_de, name_fr, name_en, countries, price_cents, days, sort) values
  ('free', 'Kostenloser Versand', 'Livraison gratuite', 'Free shipping', '{LU,DE}', 0, '1–3', 3)
on conflict (code) do nothing;

-- Shipping countries are a list per rate; the whole EU is allowed.
update public.shipping_rates set countries = '{AT,BE,BG,HR,CY,CZ,DK,EE,FI,FR,DE,GR,HU,IE,IT,LV,LT,LU,MT,NL,PL,PT,RO,SK,SI,ES,SE}'
where code in ('standard','premium') and countries = '{LU,DE}';

-- Access for the new tables (newer Supabase projects need explicit grants).
grant select on public.site_pages, public.product_cards to anon, authenticated;
grant insert on public.contact_messages to anon, authenticated;
grant select, insert, update, delete on public.site_pages, public.contact_messages to authenticated;
grant all on public.site_pages, public.contact_messages to service_role;
grant usage, select on all sequences in schema public to anon, authenticated, service_role;

-- Discount check for the checkout (codes stay private; only a valid code is returned).
create or replace function public.check_discount(p_code text)
returns table (code text, percent int, amount_cents int)
language sql stable security definer set search_path = public as $$
  select d.code, d.percent, d.amount_cents from discount_codes d
  where d.code = upper(trim(p_code)) and d.active and (d.valid_until is null or d.valid_until > now());
$$;
grant execute on function public.check_discount(text) to anon, authenticated, service_role;

-- Order paid (called only by the Stripe webhook function): mark paid + reduce stock once.
create or replace function public.order_paid(p_order uuid, p_session text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update orders set status = 'paid' where id = p_order and status = 'pending' and stripe_session_id = p_session;
  if not found then return; end if; -- already handled or unknown → never reduce stock twice
  update products p set stock = greatest(0, p.stock - i.qty), updated_at = now()
  from order_items i where i.order_id = p_order and i.product_id = p.id;
end $$;
revoke all on function public.order_paid(uuid, text) from public, anon, authenticated;
grant execute on function public.order_paid(uuid, text) to service_role;

-- Let signed-in users see their order number on the thank-you page.
alter table public.orders add column if not exists lang text not null default 'de';
