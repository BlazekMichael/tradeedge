-- =====================================================================
-- 0003 Explicit Data API grants.
-- Supabase projects created after 2026-05-30 (all projects from 2026-10-30) no longer grant
-- table access to anon / authenticated / service_role automatically. RLS (migration 0001)
-- decides WHICH rows; these grants decide whether a role can touch the table at all.
-- anon gets nothing: the app requires sign-in.
-- =====================================================================

grant usage on schema public to anon, authenticated, service_role;

-- Server-side jobs (service role key): full access to everything the app owns.
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- Signed-in users: read shared reference/market/stat data (writes are service-role only).
grant select on
  public.scoring_formats, public.players, public.fc_snapshots, public.fc_values,
  public.fc_values_latest, public.player_week_stats, public.player_season_stats,
  public.scoring_weights, public.player_scores, public.sync_runs
to authenticated;

-- Signed-in users: their own profile and saved leagues (rows limited by RLS policies).
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on
  public.leagues, public.league_rosters, public.league_picks, public.saved_trades
to authenticated;
