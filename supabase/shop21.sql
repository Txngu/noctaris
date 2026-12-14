-- ════════════════════════════════════════════════════════════════════════════
-- shop21.sql – PokéWallet admin pages: fix "canceling statement due to statement timeout"
-- Run once in Supabase → SQL Editor (after shop19.sql). Safe to run again. Changes no data.
-- Cause: the Overview and Database coverage counted every row of the big card tables
-- (all games, plus every PokéWallet card) on each page load – longer than Supabase allows (8 s).
-- Now: small indexes for the filtered counts, and the very large totals are read from the
-- table statistics (shown with "≈" – exact to within a few percent).
-- ════════════════════════════════════════════════════════════════════════════

create index if not exists tcg_cards_game_no_image on public.tcg_cards (game) where image_small is null;
create index if not exists tcg_cards_game on public.tcg_cards (game);
create index if not exists pw_cards_game_type on public.pw_cards (game, product_type);
create index if not exists pw_cards_linked on public.pw_cards (game) where card_id is not null;
create index if not exists card_image_map_pw_stored on public.card_image_map (provider) include (bytes) where low_url is not null;
analyze public.tcg_cards;
analyze public.pw_cards;
analyze public.card_image_map;

-- Row estimate from the table statistics (instant, no table scan).
create or replace function public.row_estimate(t regclass) returns bigint
language sql stable security definer set search_path = public as $$
  select greatest(coalesce(reltuples, 0), 0)::bigint from pg_class where oid = t;
$$;
revoke all on function public.row_estimate(regclass) from public, anon, authenticated;

create or replace function public.pw_overview()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb; v_sealed bigint;
begin
  if not is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  select count(*) into v_sealed from pw_cards where product_type <> 'card';
  select jsonb_build_object(
    'hour_used', (select count(*) from pw_requests where at > now() - interval '1 hour'),
    'day_used', (select count(*) from pw_requests where at > now() - interval '1 day'),
    'hour_sync', (select count(*) from pw_requests where at > now() - interval '1 hour' and purpose = 'sync'),
    'day_sync', (select count(*) from pw_requests where at > now() - interval '1 day' and purpose = 'sync'),
    'avg_ms', (select round(avg(ms)) from pw_requests where at > now() - interval '1 day' and ms is not null),
    'oldest_in_hour', (select min(at) from pw_requests where at > now() - interval '1 hour'),
    'oldest_in_day', (select min(at) from pw_requests where at > now() - interval '1 day'),
    'state', (select to_jsonb(s) from pw_state s where id = 1),
    'tasks_pending', (select count(*) from pw_tasks where status in ('pending', 'running', 'waiting_limit')),
    'tasks_failed', (select count(*) from pw_tasks where status = 'failed'),
    'tasks_review', (select count(*) from pw_tasks where status = 'review'),
    'pw_sets', (select count(*) from pw_sets),
    'pw_sets_matched', (select count(*) from pw_sets where set_id is not null),
    'pw_cards', greatest(row_estimate('public.pw_cards') - v_sealed, 0),
    'pw_cards_linked', (select count(*) from pw_cards where card_id is not null),
    'pw_sealed', v_sealed,
    'images_stored', (select count(*) from card_image_map where provider = 'pokewallet' and low_url is not null),
    'image_bytes', (select coalesce(sum(bytes), 0) from card_image_map where provider = 'pokewallet' and low_url is not null),
    'cards', row_estimate('public.tcg_cards'),
    'cards_no_image', (select count(*) from tcg_cards where image_small is null),
    'sets', (select count(*) from tcg_sets),
    'sets_no_logo', (select count(*) from tcg_sets where logo_url is null),
    'unlinked', (select count(*) from products where kind = 'single' and status = 'active' and stock > 0 and card_id is null),
    'estimated', true
  ) into r;
  return r;
end $$;
revoke all on function public.pw_overview() from public, anon;
grant execute on function public.pw_overview() to authenticated;

-- Per game: what PokéWallet knows vs. what we have (counts use the indexes above).
create or replace function public.pw_coverage()
returns table (game text, pw_sets int, pw_sets_matched int, pw_cards int, pw_card_total int, our_sets int, our_cards int, cards_with_image int, sets_with_logo int, last_sync timestamptz, langs text[])
language sql stable security definer set search_path = public as $$
  with oc as (select t.game, count(*) as n from tcg_cards t group by t.game),
       ni as (select t.game, count(*) as n from tcg_cards t where t.image_small is null group by t.game),
       pc as (select c.game, count(*) as n from pw_cards c where c.product_type = 'card' group by c.game)
  select g.game,
    (select count(*) from pw_sets s where s.game = g.game)::int,
    (select count(*) from pw_sets s where s.game = g.game and s.set_id is not null)::int,
    coalesce((select n from pc where pc.game = g.game), 0)::int,
    (select sum(card_count) from pw_sets s where s.game = g.game)::int,
    (select count(*) from tcg_sets t where t.game = g.game)::int,
    coalesce((select n from oc where oc.game = g.game), 0)::int,
    (coalesce((select n from oc where oc.game = g.game), 0) - coalesce((select n from ni where ni.game = g.game), 0))::int,
    (select count(*) from tcg_sets t where t.game = g.game and t.logo_url is not null)::int,
    (select max(checked_at) from pw_sets s where s.game = g.game),
    (select array_agg(distinct coalesce(language, '?')) from pw_sets s where s.game = g.game)
  from unnest(array['pokemon','onepiece','yugioh','magic','lorcana','digimon','riftbound']) g(game)
  where is_admin();
$$;
revoke all on function public.pw_coverage() from public, anon;
grant execute on function public.pw_coverage() to authenticated;
