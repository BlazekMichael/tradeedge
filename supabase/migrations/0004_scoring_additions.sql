-- =====================================================================
-- 0004 Scoring engine additions.
--   games: games played behind the score (drawer shows "based on N games")
--   flags: machine-readable caveats, e.g. {low_sample, injury:IR, age_missing}
-- Additive only; existing grants and RLS policies on player_scores still apply.
-- =====================================================================

alter table public.player_scores
  add column if not exists games smallint,
  add column if not exists flags text[] not null default '{}';
