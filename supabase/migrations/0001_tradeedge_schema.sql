-- =====================================================================
-- TradeEdge Phase 1 schema (Supabase / PostgreSQL)
-- Split into migrations as: 0001_core, 0002_reference_data, 0003_stats,
-- 0004_scores, 0005_leagues, 0006_rls (sections below are in that order).
-- Convention: reference/cache tables are written ONLY by the service role
-- (ingestion jobs); user-owned tables are scoped to auth.uid().
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- 0001 CORE: profiles + helpers
-- ---------------------------------------------------------------------
create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

create table public.profiles (
  id                uuid primary key references auth.users(id) on delete cascade,
  display_name      text,
  sleeper_username  text,
  sleeper_user_id   text,            -- store the id, usernames can change
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create trigger trg_profiles_updated before update on public.profiles
  for each row execute function public.set_updated_at();

-- auto-create profile on signup (email or Google OAuth)
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email,'@',1)));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------
-- 0002 REFERENCE DATA: formats, players, FantasyCalc cache, sync log
-- ---------------------------------------------------------------------
-- One row per supported FantasyCalc parameter combination.
create table public.scoring_formats (
  id         smallint generated always as identity primary key,
  is_dynasty boolean  not null,
  num_qbs    smallint not null check (num_qbs in (1,2)),
  num_teams  smallint not null check (num_teams in (8,10,12,14)),
  ppr        numeric(2,1) not null check (ppr in (0,0.5,1)),
  tep        text     not null default 'none' check (tep in ('none','te+','te++')),
  unique (is_dynasty, num_qbs, num_teams, ppr, tep)
);

-- Sleeper player universe (refreshed daily) + nflverse id crosswalk.
create table public.players (
  sleeper_id   text primary key,
  gsis_id      text unique,            -- from nflverse ff_playerids
  full_name    text not null,
  position     text,                   -- QB/RB/WR/TE/K/DEF...
  team         text,
  age          numeric(4,1),
  birth_date   date,
  years_exp    smallint,
  status       text,
  injury_status text,
  search_rank  int,
  raw          jsonb,                  -- trimmed Sleeper payload
  updated_at   timestamptz not null default now()
);
create index players_gsis_idx on public.players (gsis_id);
create index players_pos_idx  on public.players (position);

-- Each successful FantasyCalc fetch = one snapshot (history gives us trends).
create table public.fc_snapshots (
  id         bigint generated always as identity primary key,
  format_id  smallint not null references public.scoring_formats(id),
  fetched_at timestamptz not null default now(),
  row_count  int
);
create index fc_snapshots_fmt_time_idx on public.fc_snapshots (format_id, fetched_at desc);

-- Enforce the "no more than once every 3 hours per parameter combo" rule
-- at the database level, so no code path can violate it.
create or replace function public.enforce_fc_min_interval() returns trigger
language plpgsql as $$
declare last_fetch timestamptz;
begin
  select max(fetched_at) into last_fetch from public.fc_snapshots where format_id = new.format_id;
  if last_fetch is not null and new.fetched_at < last_fetch + interval '3 hours' then
    raise exception 'FantasyCalc refresh blocked: last fetch for format % was at %, minimum interval is 3 hours',
      new.format_id, last_fetch using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger trg_fc_min_interval before insert on public.fc_snapshots
  for each row execute function public.enforce_fc_min_interval();

create table public.fc_values (
  snapshot_id    bigint not null references public.fc_snapshots(id) on delete cascade,
  sleeper_id     text   not null,      -- join key; may be a pick (no row in players)
  player_name    text   not null,
  position       text,
  value          int    not null,
  overall_rank   int,
  position_rank  int,
  trend_30_day   int,
  redraft_value  int,
  maybe_age      numeric(4,1),
  is_pick        boolean not null default false,
  primary key (snapshot_id, sleeper_id)
);
create index fc_values_sleeper_idx on public.fc_values (sleeper_id);

-- Latest snapshot per format (what the app reads).
create view public.fc_values_latest with (security_invoker = true) as
select s.format_id, s.fetched_at, v.*
from public.fc_values v
join public.fc_snapshots s on s.id = v.snapshot_id
where s.id = (select max(id) from public.fc_snapshots where format_id = s.format_id);

-- Ingestion run log (also drives "last updated" UI and attribution freshness).
create table public.sync_runs (
  id          bigint generated always as identity primary key,
  source      text not null check (source in ('fantasycalc','sleeper_players','nflverse_stats','ffopportunity','ff_playerids','scores')),
  status      text not null check (status in ('running','success','skipped','error')),
  detail      jsonb,
  started_at  timestamptz not null default now(),
  finished_at timestamptz
);
create index sync_runs_source_idx on public.sync_runs (source, started_at desc);

-- ---------------------------------------------------------------------
-- 0003 STATS: nflverse + ffopportunity
-- ---------------------------------------------------------------------
create table public.player_week_stats (
  season          smallint not null,
  week            smallint not null,
  gsis_id         text     not null,
  team            text,
  position        text,
  -- usage / volume (nflverse player_stats)
  targets         smallint, carries smallint, receptions smallint,
  attempts        smallint,
  target_share    numeric(6,4),
  air_yards_share numeric(6,4),
  wopr            numeric(6,4),
  rush_share      numeric(6,4),        -- carries / team carries (derived)
  snap_pct        numeric(5,4),        -- nflverse snap_counts
  -- efficiency
  passing_epa     numeric(8,3), rushing_epa numeric(8,3), receiving_epa numeric(8,3),
  dropbacks       smallint,
  -- fantasy points, actual vs expected (ffopportunity)
  fantasy_points_ppr   numeric(6,2),
  total_fantasy_points_exp numeric(6,2),   -- xFP, PPR basis
  pass_fantasy_points_exp  numeric(6,2),
  rush_fantasy_points_exp  numeric(6,2),
  rec_fantasy_points_exp   numeric(6,2),
  primary key (season, week, gsis_id)
);
create index pws_gsis_idx on public.player_week_stats (gsis_id, season);

-- Rolled-up view of each player the scoring engine consumes.
-- Rebuilt by the scoring job; "recent" = last 6 games played.
create table public.player_season_stats (
  season          smallint not null,
  gsis_id         text     not null,
  position        text     not null,
  games           smallint not null,
  recent_games    smallint not null,
  xfp_pg          numeric(6,2),  xfp_pg_recent numeric(6,2),
  fp_pg           numeric(6,2),  fp_pg_recent  numeric(6,2),
  epa_per_play    numeric(6,3),                -- position-specific definition
  volume_share    numeric(6,4),                -- position-specific definition
  wopr            numeric(6,4),
  rush_xfp_share  numeric(6,4),                -- QB rushing upside
  snap_pct        numeric(5,4),
  as_of_week      smallint not null,
  updated_at      timestamptz not null default now(),
  primary key (season, gsis_id)
);

-- ---------------------------------------------------------------------
-- 0004 SCORES: tunable weights + computed output
-- ---------------------------------------------------------------------
-- Weights live in the DB so we can tune without redeploying.
create table public.scoring_weights (
  version  smallint not null,
  position text     not null check (position in ('QB','RB','WR','TE')),
  metric   text     not null,
  weight   numeric(4,3) not null check (weight >= 0 and weight <= 1),
  primary key (version, position, metric)
);

create table public.player_scores (
  format_id     smallint not null references public.scoring_formats(id),
  season        smallint not null,
  sleeper_id    text     not null references public.players(sleeper_id),
  position      text     not null,
  weights_version smallint not null,
  prod_score_z  numeric(6,3),
  prod_pct      numeric(5,2),        -- 0..100 within position
  value_pct     numeric(5,2),        -- FantasyCalc value, within position
  overperf_z    numeric(6,3),        -- (FP/g - xFP/g) z-score
  value_gap     numeric(6,2),        -- + = buy low, - = sell high
  action_tag    text check (action_tag in ('strong_buy','buy','hold','sell','strong_sell','elite_core','fade')),
  quadrant      text check (quadrant in ('buy_low','sell_high','elite_core','fade')),
  fc_value      int,
  fc_trend_30d  int,
  xfp_pg        numeric(6,2),
  fp_pg         numeric(6,2),
  epa_per_play  numeric(6,3),
  computed_at   timestamptz not null default now(),
  primary key (format_id, season, sleeper_id)
);
create index player_scores_tag_idx on public.player_scores (format_id, position, action_tag);

-- ---------------------------------------------------------------------
-- 0005 LEAGUES: user-owned, saved Sleeper leagues + rosters
-- ---------------------------------------------------------------------
create table public.leagues (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users(id) on delete cascade,
  sleeper_league_id text not null,
  season            smallint not null,
  name              text not null,
  my_roster_id      smallint,                  -- Sleeper roster_id of the user's team
  roster_positions  text[],
  scoring_settings  jsonb,
  detected_format   jsonb not null,            -- {is_dynasty,num_qbs,num_teams,ppr,tep}
  format_override   jsonb,                     -- partial override; app merges over detected
  strategy_override text check (strategy_override in ('contender','fringe','rebuilder')),
  last_synced_at    timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (user_id, sleeper_league_id)
);
create trigger trg_leagues_updated before update on public.leagues
  for each row execute function public.set_updated_at();

create table public.league_rosters (
  id               uuid primary key default gen_random_uuid(),
  league_id        uuid not null references public.leagues(id) on delete cascade,
  sleeper_roster_id smallint not null,
  owner_sleeper_id text,
  owner_name       text,
  team_name        text,
  wins smallint, losses smallint, ties smallint, fpts numeric(8,2),
  player_ids       text[] not null default '{}',
  starter_ids      text[] not null default '{}',
  reserve_ids      text[] not null default '{}',
  taxi_ids         text[] not null default '{}',
  is_mine          boolean not null default false,
  -- derived by the trade engine: {age_avg, starter_value, rank, needs[], surplus[]}
  team_profile     jsonb,
  strategy_auto    text check (strategy_auto in ('contender','fringe','rebuilder')),
  unique (league_id, sleeper_roster_id)
);

create table public.league_picks (
  id            uuid primary key default gen_random_uuid(),
  league_id     uuid not null references public.leagues(id) on delete cascade,
  season        smallint not null,
  round         smallint not null,
  original_roster_id smallint not null,
  current_roster_id  smallint not null
);
create index league_picks_league_idx on public.league_picks (league_id);

create table public.saved_trades (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  league_id   uuid not null references public.leagues(id) on delete cascade,
  partner_roster_id smallint not null,
  give_ids    text[] not null,
  get_ids     text[] not null,
  value_delta_pct numeric(5,2),
  rationale   jsonb,                           -- {for_you, for_them}
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 0006 ROW LEVEL SECURITY
-- ---------------------------------------------------------------------
alter table public.profiles            enable row level security;
alter table public.leagues             enable row level security;
alter table public.league_rosters      enable row level security;
alter table public.league_picks        enable row level security;
alter table public.saved_trades        enable row level security;
alter table public.scoring_formats     enable row level security;
alter table public.players             enable row level security;
alter table public.fc_snapshots        enable row level security;
alter table public.fc_values           enable row level security;
alter table public.player_week_stats   enable row level security;
alter table public.player_season_stats enable row level security;
alter table public.scoring_weights     enable row level security;
alter table public.player_scores       enable row level security;
alter table public.sync_runs           enable row level security;

-- profiles: own row only
create policy profiles_select on public.profiles for select using (id = auth.uid());
create policy profiles_update on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());

-- leagues / saved trades: owner full access
create policy leagues_all on public.leagues for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy saved_trades_all on public.saved_trades for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- rosters & picks: access follows ownership of the parent league
create policy league_rosters_all on public.league_rosters for all
  using (exists (select 1 from public.leagues l where l.id = league_id and l.user_id = auth.uid()))
  with check (exists (select 1 from public.leagues l where l.id = league_id and l.user_id = auth.uid()));
create policy league_picks_all on public.league_picks for all
  using (exists (select 1 from public.leagues l where l.id = league_id and l.user_id = auth.uid()))
  with check (exists (select 1 from public.leagues l where l.id = league_id and l.user_id = auth.uid()));

-- reference / cache / computed data: readable by any signed-in user,
-- writable only by the service role (which bypasses RLS). No write policies.
create policy ref_read_formats  on public.scoring_formats     for select to authenticated using (true);
create policy ref_read_players  on public.players             for select to authenticated using (true);
create policy ref_read_snaps    on public.fc_snapshots        for select to authenticated using (true);
create policy ref_read_fcvals   on public.fc_values           for select to authenticated using (true);
create policy ref_read_weekstat on public.player_week_stats   for select to authenticated using (true);
create policy ref_read_seasstat on public.player_season_stats for select to authenticated using (true);
create policy ref_read_weights  on public.scoring_weights     for select to authenticated using (true);
create policy ref_read_scores   on public.player_scores       for select to authenticated using (true);
create policy ref_read_sync     on public.sync_runs           for select to authenticated using (true);

-- ---------------------------------------------------------------------
-- SEED: supported formats (2 x 2 x 4 x 3 x 3 = 144 combos) and weights v1
-- ---------------------------------------------------------------------
insert into public.scoring_formats (is_dynasty, num_qbs, num_teams, ppr, tep)
select d, q, t, p, e
from (values (true),(false)) a(d),
     (values (1),(2)) b(q),
     (values (8),(10),(12),(14)) c(t),
     (values (0::numeric),(0.5),(1)) f(p),
     (values ('none'),('te+'),('te++')) g(e)
on conflict do nothing;

insert into public.scoring_weights (version, position, metric, weight) values
 (1,'QB','xfp_pg',0.45), (1,'QB','epa_per_play',0.30), (1,'QB','rush_xfp_share',0.15), (1,'QB','fpoe',0.10),
 (1,'RB','xfp_pg',0.50), (1,'RB','volume_share',0.25), (1,'RB','epa_per_play',0.10), (1,'RB','snap_pct',0.10), (1,'RB','fpoe',0.05),
 (1,'WR','xfp_pg',0.45), (1,'WR','wopr',0.25),         (1,'WR','epa_per_play',0.15), (1,'WR','snap_pct',0.10), (1,'WR','fpoe',0.05),
 (1,'TE','xfp_pg',0.45), (1,'TE','volume_share',0.25), (1,'TE','snap_pct',0.15),     (1,'TE','epa_per_play',0.10), (1,'TE','fpoe',0.05);
