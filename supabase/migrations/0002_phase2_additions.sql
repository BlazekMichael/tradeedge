-- =====================================================================
-- 0002 Phase 2 additions: columns/functions discovered while wiring the
-- real data sources. Additive only; safe to run after 0001.
-- =====================================================================

-- nflverse -> Sleeper bridge needs the PFR id (snap_counts are keyed by it).
alter table public.players add column if not exists pfr_id text;
create index if not exists players_pfr_idx on public.players (pfr_id);

-- A snapshot is only readable once all of its values are written.
-- (The 3-hour rule still counts incomplete snapshots: a request was made.)
alter table public.fc_snapshots add column if not exists complete boolean not null default false;

create or replace view public.fc_values_latest with (security_invoker = true) as
select s.format_id, s.fetched_at, v.*
from public.fc_values v
join (
  select distinct on (format_id) id, format_id, fetched_at
  from public.fc_snapshots
  where complete
  order by format_id, id desc
) s on s.id = v.snapshot_id;

-- Weekly stats: receptions_exp lets us rebuild xFP for 0 / 0.5 PPR and TE premium.
alter table public.player_week_stats
  add column if not exists receptions_exp numeric(6,3),
  add column if not exists offense_snaps  smallint;

-- Season rollups: the scoring blend is 0.6 * recent(6 games) + 0.4 * season for every metric.
alter table public.player_season_stats
  add column if not exists rec_exp_pg           numeric(6,3),
  add column if not exists rec_pg               numeric(6,3),
  add column if not exists rec_exp_pg_recent    numeric(6,3),
  add column if not exists rec_pg_recent        numeric(6,3),
  add column if not exists epa_per_play_recent  numeric(6,3),
  add column if not exists volume_share_recent  numeric(6,4),
  add column if not exists wopr_recent          numeric(6,4),
  add column if not exists rush_xfp_share_recent numeric(6,4),
  add column if not exists snap_pct_recent      numeric(5,4);

-- Bulk-apply the gsis/pfr crosswalk atomically. Releases a gsis_id held by a
-- different sleeper_id first so the UNIQUE constraint cannot trip mid-batch.
create or replace function public.apply_player_idmap(rows jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update public.players p set gsis_id = null
    from jsonb_to_recordset(rows) as r(sleeper_id text, gsis_id text, pfr_id text)
   where p.gsis_id = r.gsis_id and p.sleeper_id <> r.sleeper_id;

  update public.players p set gsis_id = r.gsis_id, pfr_id = r.pfr_id
    from jsonb_to_recordset(rows) as r(sleeper_id text, gsis_id text, pfr_id text)
   where p.sleeper_id = r.sleeper_id;
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.apply_player_idmap(jsonb) from public, anon, authenticated;
grant execute on function public.apply_player_idmap(jsonb) to service_role;
