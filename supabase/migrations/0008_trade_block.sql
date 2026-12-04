-- =====================================================================
-- 0008 trade block: players (or picks) you are shopping in a league. Owner-only via RLS.
-- =====================================================================
create table public.trade_block (
  id         bigint generated always as identity primary key,
  league_id  uuid not null references public.leagues(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  asset_id   text not null,             -- Sleeper player id, or a pick id like pk2027r1o3
  created_at timestamptz not null default now(),
  unique (league_id, asset_id)
);
create index trade_block_league_idx on public.trade_block (league_id);

alter table public.trade_block enable row level security;
create policy trade_block_all on public.trade_block for all
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.leagues l where l.id = league_id and l.user_id = auth.uid())
  );

grant select, insert, delete on public.trade_block to authenticated;
