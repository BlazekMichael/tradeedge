-- =====================================================================
-- 0009 context: recent role trends, defense strength by position, NFL schedule.
-- Rebuilt by the nflverse job; the app reads them to adjust values for
-- injuries, recent opportunity and schedule.
-- =====================================================================
alter table public.player_week_stats add column if not exists opponent_team text;

create table public.player_context (
  season       smallint not null,
  gsis_id      text     not null,
  position     text     not null,
  team         text,
  as_of_week   smallint not null,   -- latest week with stats for anyone
  games        smallint not null,
  last_week    smallint not null,   -- the last week this player appeared
  xfp_recent   numeric(6,2),        -- recency-weighted expected points per game
  xfp_season   numeric(6,2),
  snap_recent  numeric(5,4),        -- recency-weighted offensive snap share
  snap_season  numeric(5,4),
  role_trend   numeric(6,3),        -- positive = growing role, negative = shrinking (about -0.6 to 0.6)
  trend_label  text not null check (trend_label in ('rising','steady','falling')),
  updated_at   timestamptz not null default now(),
  primary key (season, gsis_id)
);

create table public.defense_ratings (
  season        smallint not null,
  team          text     not null,  -- the defense, nflverse abbreviation
  position      text     not null check (position in ('QB','RB','WR','TE')),
  games         smallint not null,
  fp_allowed_pg numeric(6,2) not null,
  ratio         numeric(6,3) not null,   -- 1.10 = allows 10% more than the league average (softer), shrunk early in the season
  primary key (season, team, position)
);

create table public.nfl_games (
  season    smallint not null,
  week      smallint not null,
  home_team text     not null,
  away_team text     not null,
  gameday   date,
  primary key (season, week, home_team)
);
create index nfl_games_day_idx on public.nfl_games (season, gameday);

alter table public.player_context  enable row level security;
alter table public.defense_ratings enable row level security;
alter table public.nfl_games       enable row level security;
create policy ref_read_pctx  on public.player_context  for select to authenticated using (true);
create policy ref_read_dratings on public.defense_ratings for select to authenticated using (true);
create policy ref_read_games on public.nfl_games       for select to authenticated using (true);
grant select on public.player_context, public.defense_ratings, public.nfl_games to authenticated;
grant select, insert, update, delete on public.player_context, public.defense_ratings, public.nfl_games to service_role;
