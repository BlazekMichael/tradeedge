grant usage on schema public to anon, authenticated, service_role;

grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

grant select on
  public.scoring_formats, public.players, public.fc_snapshots, public.fc_values,
  public.fc_values_latest, public.player_week_stats, public.player_season_stats,
  public.scoring_weights, public.player_scores, public.sync_runs
to authenticated;

grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on
  public.leagues, public.league_rosters, public.league_picks, public.saved_trades
to authenticated;
