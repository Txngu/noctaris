-- shop34.sql – home banner slots + condition photos (run after shop33.sql; safe to run twice).

-- 1) Home banner: 3 slots. Empty slot = automatic (best card in stock from the newest Pokémon sets).
--    The admin can put any card into a slot (search) and set it back to automatic. The old list
--    (featured_cards, with hide / show) is no longer used.
create table if not exists public.featured_slots (
  position int primary key check (position between 1 and 3),
  card_id bigint not null references public.tcg_cards on delete cascade,
  updated_at timestamptz not null default now()
);
alter table public.featured_slots enable row level security;
drop policy if exists "read featured slots" on public.featured_slots;
create policy "read featured slots" on public.featured_slots for select using (true);
drop policy if exists "admin featured slots" on public.featured_slots;
create policy "admin featured slots" on public.featured_slots for all using (is_admin()) with check (is_admin());
grant select on public.featured_slots to anon, authenticated;
grant insert, update, delete on public.featured_slots to authenticated;

-- automatic picks no longer depend on the old hide list
create or replace function public.featured_auto(p_limit int default 3)
returns table (product_id uuid, slug text, card_id bigint, name text, image text, set_id bigint, set_name text, release_date date, price_cents int)
language sql stable security definer set search_path = public as $$
  with best as (
    select distinct on (s.id)
           p.id as product_id, p.slug, c.id as card_id, coalesce(p.name_en, p.name_de) as name,
           coalesce(c.image_large, c.image_small, p.images[1]) as image, s.id as set_id,
           coalesce(s.names->>'en', s.name_noctaris, s.name) as set_name, s.release_date, p.price_cents
      from products p
      join tcg_cards c on c.id = p.card_id
      join tcg_sets s on s.id = c.set_id
     where p.game = 'pokemon' and p.kind = 'single' and p.status = 'active' and p.stock > 0
       and coalesce(p.sku, '') not like 'BULK:%' and coalesce(p.sku, '') not like '%~dup-%'
       and coalesce(p.rarity, c.rarity, '') !~* '(hyper|gold)'
       and coalesce(c.image_large, c.image_small, p.images[1]) is not null
       and s.release_date is not null
     order by s.id, p.price_cents desc
  )
  select * from best order by release_date desc, price_cents desc limit greatest(1, least(coalesce(p_limit, 3), 12));
$$;
grant execute on function public.featured_auto(int) to anon, authenticated;
