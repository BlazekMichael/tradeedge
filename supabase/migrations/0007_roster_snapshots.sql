-- =====================================================================
-- 0007 roster snapshots: a small record of each league roster's flags and values, taken at most about
-- weekly when you open the dashboard, so "this week" can show what changed. Owner-only via RLS.
-- =====================================================================
create table public.roster_snapshots (
  id        bigint generated always as identity primary key,
  league_id uuid not null references public.leagues(id) on delete cascade,
  user_id   uuid not null references auth.users(id) on delete cascade,
  taken_at  timestamptz not null default now(),
  players   jsonb not null              -- {sleeper_id: {"t": action_tag or null, "v": market value}}
);
create index roster_snapshots_league_time_idx on public.roster_snapshots (league_id, taken_at desc);

alter table public.roster_snapshots enable row level security;
create policy roster_snapshots_all on public.roster_snapshots for all
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.leagues l where l.id = league_id and l.user_id = auth.uid())
  );

grant select, insert, delete on public.roster_snapshots to authenticated;
