-- ════════════════════════════════════════════════════════════════════════════
-- shop22.sql – faster "Card Sets" page. Run once in Supabase → SQL Editor. Changes no data.
-- The page asked for "how many cards per game" by counting every row of the card table
-- (hundreds of thousands) on every visit – about 3 seconds. The set table already knows
-- how many cards each set has, so the total is now summed from the sets (instant).
-- ════════════════════════════════════════════════════════════════════════════
create index if not exists tcg_sets_game on public.tcg_sets (game);

create or replace view public.tcg_game_stats with (security_invoker = true) as
select g.*,
  (select count(*) from tcg_sets s where s.game = g.id)::int as set_count,
  (select coalesce(sum(coalesce(s.card_count_total, 0)), 0) from tcg_sets s where s.game = g.id)::int as card_count,
  (select max(finished_at) from tcg_sync_runs r where r.source = g.id and r.ok) as last_sync
from tcg_games g;
