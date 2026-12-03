-- ════════════════════════════════════════════════════════════════
-- Noctaris Trading Cards – database schema (Supabase / Postgres)
-- Run once in Supabase → SQL Editor. Safe to re-run (idempotent where possible).
-- ════════════════════════════════════════════════════════════════

-- ─── Helpers ──────────────────────────────────────────────────────
create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  full_name text,
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from profiles where id = auth.uid()), false);
$$;

-- Create a profile row for every new user.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, full_name) values (new.id, new.raw_user_meta_data->>'full_name')
  on conflict do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ─── Shop settings (single row, edited in admin) ─────────────────
create table if not exists public.shop_settings (
  id int primary key default 1 check (id = 1),
  free_shipping_from_cents int not null default 10000,
  free_shipping_label text not null default 'LU/DE',
  return_days int not null default 30
);
insert into public.shop_settings (id) values (1) on conflict do nothing;

-- ─── Store locations ─────────────────────────────────────────────
create table if not exists public.locations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  address text,
  city text not null,
  country text not null default 'LU',
  sort int not null default 0
);

-- ─── Products (sealed, accessories, single cards, graded) ───────
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  game text not null check (game in ('pokemon','onepiece','magic','yugioh','accessories')),
  kind text not null,               -- booster_display, elite_trainer_box, bundle, tin, collection, single, graded, sleeves, binder, deckbox, …
  status text not null default 'draft' check (status in ('active','preorder','coming_soon','draft')),
  name_de text not null, name_fr text, name_en text,
  subtitle_de text, subtitle_fr text, subtitle_en text,
  description_de text, description_fr text, description_en text,
  highlights_de text[], highlights_fr text[], highlights_en text[],
  set_name text,
  product_language text,            -- DE, EN, FR, JP …
  price_cents int not null check (price_cents >= 0),
  compare_at_cents int check (compare_at_cents is null or compare_at_cents > price_cents),
  stock int not null default 0 check (stock >= 0),
  is_new boolean not null default false,
  release_date date,
  images text[] not null default '{}',
  -- single cards
  card_source text,                 -- tcgdex, scryfall, ygoprodeck, optcgapi
  card_external_id text,
  card_number text,
  rarity text,
  condition text check (condition is null or condition in ('NM','LP','MP','HP','DMG')),
  -- graded cards
  grader text check (grader is null or grader in ('PSA','BGS','CGC')),
  grade text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists products_game_status on public.products (game, status);
create index if not exists products_kind on public.products (kind);
create index if not exists products_search on public.products
  using gin (to_tsvector('simple', coalesce(name_de,'') || ' ' || coalesce(name_en,'') || ' ' || coalesce(name_fr,'') || ' ' || coalesce(set_name,'')));

-- ─── Orders ──────────────────────────────────────────────────────
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  number bigint generated always as identity,
  user_id uuid references auth.users on delete set null,
  email text not null,
  status text not null default 'pending' check (status in ('pending','paid','shipped','cancelled','refunded')),
  shipping_address jsonb not null,
  billing_address jsonb,
  shipping_method text not null,
  subtotal_cents int not null,
  shipping_cents int not null,
  discount_cents int not null default 0,
  total_cents int not null,
  discount_code text,
  stripe_session_id text unique,
  created_at timestamptz not null default now()
);

create table if not exists public.order_items (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders on delete cascade,
  product_id uuid references public.products on delete set null,
  name text not null,
  unit_cents int not null,
  qty int not null check (qty > 0)
);

-- ─── Reviews (only buyers; shown after approval) ────────────────
create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  author_name text not null,
  rating int not null check (rating between 1 and 5),
  title text,
  body text,
  approved boolean not null default false,
  created_at timestamptz not null default now(),
  unique (product_id, user_id)
);

create or replace function public.has_bought(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from orders o join order_items i on i.order_id = o.id
    where o.user_id = auth.uid() and i.product_id = p and o.status in ('paid','shipped')
  );
$$;

-- Units sold (orders are private, so this runs with owner rights and only returns a number).
create or replace function public.product_sold(p uuid) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(sum(i.qty), 0)::int from order_items i join orders o on o.id = i.order_id
  where i.product_id = p and o.status in ('paid','shipped');
$$;

-- Product list view with real review + sales numbers (never typed in by hand).
create or replace view public.product_cards with (security_invoker = true) as
select p.*,
  (select round(avg(r.rating)::numeric, 1) from reviews r where r.product_id = p.id and r.approved) as rating_avg,
  (select count(*) from reviews r where r.product_id = p.id and r.approved)::int as rating_count,
  public.product_sold(p.id) as sold_count
from products p;

-- ─── Wishlist (logged-in users; guests use the browser) ─────────
create table if not exists public.wishlist (
  user_id uuid not null references auth.users on delete cascade,
  product_id uuid not null references public.products on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, product_id)
);

-- ─── Shipping & discounts ───────────────────────────────────────
create table if not exists public.shipping_rates (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name_de text not null, name_fr text, name_en text,
  countries text[] not null,         -- ISO codes, e.g. {LU,DE}
  price_cents int not null,
  days text not null,                -- "1–3"
  sort int not null default 0,
  active boolean not null default true
);

create table if not exists public.discount_codes (
  code text primary key,
  percent int check (percent between 1 and 100),
  amount_cents int check (amount_cents > 0),
  active boolean not null default true,
  valid_until timestamptz,
  check ((percent is null) <> (amount_cents is null))
);

-- ─── Events & sign-ups ──────────────────────────────────────────
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  type text not null check (type in ('release','prerelease','tournament','tradenight','league','convention','livestream','community')),
  game text check (game in ('pokemon','onepiece','magic','yugioh')),
  title_de text not null, title_fr text, title_en text,
  description_de text, description_fr text, description_en text,
  location_id uuid references public.locations on delete set null,
  starts_at timestamptz not null,
  ends_at timestamptz,
  capacity int check (capacity > 0),
  image_url text,
  published boolean not null default false
);
create index if not exists events_starts on public.events (starts_at);

create table if not exists public.event_signups (
  id bigint generated always as identity primary key,
  event_id uuid not null references public.events on delete cascade,
  name text not null check (length(name) between 2 and 80),
  email text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  created_at timestamptz not null default now(),
  unique (event_id, email)
);

-- Public count of taken spots (without exposing names/emails).
create or replace function public.event_spots_taken(e uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from event_signups where event_id = e;
$$;

-- Block sign-ups when the event is full.
create or replace function public.check_event_capacity() returns trigger
language plpgsql security definer set search_path = public as $$
declare cap int;
begin
  select capacity into cap from events where id = new.event_id and published for update;
  if not found then raise exception 'event_not_found'; end if;
  if cap is not null and (select count(*) from event_signups where event_id = new.event_id) >= cap then
    raise exception 'event_full';
  end if;
  return new;
end $$;
drop trigger if exists event_capacity on public.event_signups;
create trigger event_capacity before insert on public.event_signups
  for each row execute function public.check_event_capacity();

-- ─── Conventions (curated list) ─────────────────────────────────
create table if not exists public.conventions (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  city text not null,
  country text not null,
  region text not null default 'europe',
  starts_on date not null,
  ends_on date,
  tags text[] not null default '{}',   -- tcg, comiccon, gaming, collector
  url text,
  image_url text,
  lat double precision,
  lng double precision,
  published boolean not null default true
);

-- ─── Newsletter ─────────────────────────────────────────────────
create table if not exists public.newsletter (
  email text primary key check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  lang text not null default 'de',
  created_at timestamptz not null default now()
);

-- ════════════════════════════════════════════════════════════════
-- Row Level Security: who may read / write what
-- ════════════════════════════════════════════════════════════════
alter table public.profiles       enable row level security;
alter table public.shop_settings  enable row level security;
alter table public.locations      enable row level security;
alter table public.products       enable row level security;
alter table public.orders         enable row level security;
alter table public.order_items    enable row level security;
alter table public.reviews        enable row level security;
alter table public.wishlist       enable row level security;
alter table public.shipping_rates enable row level security;
alter table public.discount_codes enable row level security;
alter table public.events         enable row level security;
alter table public.event_signups  enable row level security;
alter table public.conventions    enable row level security;
alter table public.newsletter     enable row level security;

-- drop old policies so the file can be re-run
do $$ declare r record; begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public' loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- Public reads
create policy "read settings"   on public.shop_settings  for select using (true);
create policy "read locations"  on public.locations      for select using (true);
create policy "read products"   on public.products       for select using (status <> 'draft' or is_admin());
create policy "read rates"      on public.shipping_rates for select using (active or is_admin());
create policy "read events"     on public.events         for select using (published or is_admin());
create policy "read cons"       on public.conventions    for select using (published or is_admin());
create policy "read reviews"    on public.reviews        for select using (approved or user_id = auth.uid() or is_admin());

-- Own data
create policy "own profile"     on public.profiles  for select using (id = auth.uid() or is_admin());
create policy "edit profile"    on public.profiles  for update using (id = auth.uid()) with check (id = auth.uid() and is_admin = (select is_admin from profiles where id = auth.uid()));
create policy "own orders"      on public.orders    for select using (user_id = auth.uid() or is_admin());
create policy "own order items" on public.order_items for select using (
  exists (select 1 from orders o where o.id = order_id and (o.user_id = auth.uid() or is_admin())));
create policy "own wishlist"    on public.wishlist  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Writes by visitors
create policy "write review"    on public.reviews       for insert with check (user_id = auth.uid() and has_bought(product_id) and approved = false);
create policy "event signup"    on public.event_signups for insert with check (true);
create policy "newsletter"      on public.newsletter    for insert with check (true);

-- Admin can do everything
create policy "admin settings"  on public.shop_settings  for all using (is_admin()) with check (is_admin());
create policy "admin locations" on public.locations      for all using (is_admin()) with check (is_admin());
create policy "admin products"  on public.products       for all using (is_admin()) with check (is_admin());
create policy "admin orders"    on public.orders         for update using (is_admin()) with check (is_admin());
create policy "admin reviews"   on public.reviews        for all using (is_admin()) with check (is_admin());
create policy "admin rates"     on public.shipping_rates for all using (is_admin()) with check (is_admin());
create policy "admin codes"     on public.discount_codes for all using (is_admin()) with check (is_admin());
create policy "admin events"    on public.events         for all using (is_admin()) with check (is_admin());
create policy "admin signups"   on public.event_signups  for select using (is_admin());
create policy "admin cons"      on public.conventions    for all using (is_admin()) with check (is_admin());
create policy "admin newsletter" on public.newsletter    for select using (is_admin());

-- Orders and order_items are only created by the Stripe checkout function
-- (service role), never directly from the browser.

-- ─── Starting values from the references (edit in admin) ────────
insert into public.shipping_rates (code, name_de, name_fr, name_en, countries, price_cents, days, sort) values
  ('standard', 'Standard Versand', 'Livraison standard', 'Standard shipping', '{LU,DE}', 490, '1–3', 1),
  ('premium',  'Premium Versand',  'Livraison premium',  'Premium shipping',  '{LU,DE}', 690, '1–2', 2)
on conflict (code) do nothing;

-- Image storage bucket for product photos (public read, admin write)
insert into storage.buckets (id, name, public) values ('product-images', 'product-images', true)
on conflict do nothing;
drop policy if exists "admin upload images" on storage.objects;
create policy "admin upload images" on storage.objects for all
  using (bucket_id = 'product-images' and public.is_admin())
  with check (bucket_id = 'product-images' and public.is_admin());
