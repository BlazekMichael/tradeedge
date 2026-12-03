-- =====================================================================
-- 0006 saved trade tracking: where each saved idea stands, plus a snapshot of the values it was saved at
-- so the app can tell when the market has moved. Existing rows become plain "idea"s without a snapshot.
-- =====================================================================
alter table public.saved_trades
  add column status text not null default 'idea'
    check (status in ('idea', 'proposed', 'accepted', 'declined')),
  add column status_updated_at timestamptz,
  add column snapshot jsonb;           -- {values: {asset_id: market_value}}

create index saved_trades_league_status_idx on public.saved_trades (league_id, status);
