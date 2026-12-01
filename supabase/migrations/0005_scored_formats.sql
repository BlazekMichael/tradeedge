-- =====================================================================
-- 0005 scored_formats: which (format, season) combinations have scores, how many players, how fresh.
-- Lets the explorer build its format picker without scanning player_scores.
-- =====================================================================
create or replace view public.scored_formats with (security_invoker = true) as
select format_id, season, count(*)::int as players, max(computed_at) as computed_at
from public.player_scores
group by format_id, season;

grant select on public.scored_formats to authenticated, service_role;
