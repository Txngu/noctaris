-- Noctaris shop – update 7. Run once in Supabase → SQL Editor (after shop6.sql). Safe to run again.
-- Set images (logo + symbol): admins can upload/link them; the card sync never overwrites those.

do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'binders' and column_name = 'cols') then
    raise exception 'Please run shop6.sql first, then shop7.sql again.';
  end if;
end $$;

alter table public.tcg_sets add column if not exists logo_admin boolean not null default false;
alter table public.tcg_sets add column if not exists logo_note text; -- null = card database, 'admin', 'pokemontcg'

create or replace function public.tcg_upsert_set(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  insert into tcg_sets as t (game, region, lang, external_id, code, name, names, series, release_date,
    card_count_official, card_count_total, logo_url, symbol_url, source_updated_at, synced_at)
  values (p->>'game', coalesce(p->>'region','global'), coalesce(p->>'lang','en'), p->>'external_id',
    p->>'code', p->>'name', coalesce(p->'names','{}'::jsonb), p->>'series', (p->>'release_date')::date,
    (p->>'card_count_official')::int, (p->>'card_count_total')::int, p->>'logo_url', p->>'symbol_url',
    (p->>'source_updated_at')::timestamptz, now())
  on conflict (game, region, lang, external_id) do update set
    code = coalesce(excluded.code, t.code),
    name = coalesce(excluded.name, t.name),
    names = t.names || excluded.names,
    series = coalesce(excluded.series, t.series),
    release_date = coalesce(excluded.release_date, t.release_date),
    card_count_official = coalesce(excluded.card_count_official, t.card_count_official),
    card_count_total = coalesce(excluded.card_count_total, t.card_count_total),
    -- Admin images always win; otherwise the source's own image replaces a second-source image.
    logo_url = case when t.logo_admin then t.logo_url else coalesce(excluded.logo_url, t.logo_url) end,
    symbol_url = case when t.logo_admin then t.symbol_url else coalesce(excluded.symbol_url, t.symbol_url) end,
    logo_note = case when t.logo_admin then t.logo_note when excluded.logo_url is not null then null else t.logo_note end,
    source_updated_at = coalesce(excluded.source_updated_at, t.source_updated_at),
    synced_at = now()
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.tcg_upsert_set(jsonb) from public, anon, authenticated;
grant execute on function public.tcg_upsert_set(jsonb) to service_role;

drop policy if exists "admin set images" on public.tcg_sets;
create policy "admin set images" on public.tcg_sets for update using (is_admin()) with check (is_admin());
grant update (logo_url, symbol_url, logo_admin, logo_note) on public.tcg_sets to authenticated;

-- Binder pages are no longer an accessory category – existing products move to "binder".
update public.products set kind = 'binder' where kind = 'binder_pages';
