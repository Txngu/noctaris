-- shop18.sql – Admin card linking (products ↔ card database).
-- Linking only ever changes products.card_id. Price, stock, SKU, condition, language and images are never touched.
-- Every link/unlink is logged. Only admins can link, unlink or report.

create table if not exists public.product_link_log (
  id bigserial primary key,
  product_id uuid not null references public.products on delete cascade,
  old_card bigint,
  new_card bigint,
  action text not null check (action in ('link', 'unlink', 'auto')),
  by_user uuid default auth.uid(),
  at timestamptz not null default now()
);
alter table public.product_link_log enable row level security;
drop policy if exists "admin link log" on public.product_link_log;
create policy "admin link log" on public.product_link_log for select using (is_admin());
create index if not exists product_link_log_product on public.product_link_log (product_id, at desc);

create table if not exists public.catalog_reports (
  id bigserial primary key,
  product_id uuid references public.products on delete set null,
  game text not null,
  set_text text,
  number text,
  name text,
  lang text,
  reason text,
  note text check (char_length(note) <= 500),
  status text not null default 'open' check (status in ('open', 'done')),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.catalog_reports enable row level security;
drop policy if exists "admin catalog reports" on public.catalog_reports;
create policy "admin catalog reports" on public.catalog_reports for all using (is_admin()) with check (is_admin());
create unique index if not exists catalog_reports_open_product on public.catalog_reports (product_id) where status = 'open';

-- Link a product to a card. Same game required. Returns the product's (unchanged) price and stock so the caller can verify.
create or replace function public.admin_link_product(p_product uuid, p_card bigint, p_auto boolean default false)
returns table (price_cents int, stock int)
language plpgsql security definer set search_path = public as $$
declare v_old bigint; v_game text; v_card_game text;
begin
  if not is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  select p.card_id, p.game into v_old, v_game from products p where p.id = p_product and p.kind in ('single', 'graded') for update;
  if not found then raise exception 'product not found'; end if;
  select c.game into v_card_game from tcg_cards c where c.id = p_card;
  if v_card_game is null then raise exception 'card not found'; end if;
  if v_card_game <> v_game then raise exception 'card is from another game'; end if;
  update products set card_id = p_card where id = p_product;
  insert into product_link_log (product_id, old_card, new_card, action) values (p_product, v_old, p_card, case when p_auto then 'auto' else 'link' end);
  return query select p.price_cents, p.stock from products p where p.id = p_product;
end $$;

create or replace function public.admin_unlink_product(p_product uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_old bigint;
begin
  if not is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  select card_id into v_old from products where id = p_product for update;
  if not found then raise exception 'product not found'; end if;
  update products set card_id = null where id = p_product;
  insert into product_link_log (product_id, old_card, new_card, action) values (p_product, v_old, null, 'unlink');
end $$;

revoke all on function public.admin_link_product(uuid, bigint, boolean) from public, anon;
revoke all on function public.admin_unlink_product(uuid) from public, anon;
grant execute on function public.admin_link_product(uuid, bigint, boolean) to authenticated;
grant execute on function public.admin_unlink_product(uuid) to authenticated;
grant select on public.product_link_log to authenticated;
grant select, insert, update, delete on public.catalog_reports to authenticated;
grant usage on sequence public.catalog_reports_id_seq to authenticated;
