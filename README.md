# TradeEdge: Phase 2 (data ingestion & caching)

Drops into the Next.js app scaffolded in Phase 3 (`src/lib`, `src/app/api`). Everything here is server-side.

## Run it

```bash
npm install
npm test                                   # 34 tests; schema tests run the real SQL in an in-process Postgres
TRADEEDGE_FIXTURES=/path/to/csvs npm test  # also runs the transforms over real 2026 downloads
cp .env.example .env.local                 # fill in Supabase keys + CRON_SECRET + ADMIN_SECRET
supabase db push                           # applies supabase/migrations/0001 + 0002
npm run sync -- all --force                # first load, in dependency order
```

On-demand sync (admin, env-var secret):

```bash
curl -X POST https://<app>/api/admin/sync -H "x-admin-secret: $ADMIN_SECRET" \
     -H "content-type: application/json" -d '{"jobs":["nflverse"],"force":true}'
```

## What runs when

| Job | Route | Schedule | Guard |
|---|---|---|---|
| FantasyCalc values | `/api/cron/fantasycalc` | every 4h | per format: DB trigger + app check, 3h minimum; 30 min backoff after an error |
| Sleeper players + id map | `/api/cron/sleeper-players` | daily 08:30 UTC | skip if < 20h since last success |
| nflverse + ffopportunity + snaps | `/api/cron/nflverse` | Wed 09:00 UTC | skip if < 6 days since last success |

The cron runs every 4h, not 3h, on purpose: a 3h cadence would sometimes land a few seconds inside the window and skip a whole cycle. `force` never overrides the FantasyCalc rule. Vercel's Hobby plan only allows daily crons; use Pro or an external scheduler hitting these routes with the bearer secret.

Only the formats that matter are fetched: each saved league's effective format, its Redraft/Dynasty twin, and the public defaults (12-team 1QB full-PPR, both modes).

## Data sources as verified on 2026-11-24

- nflverse weekly stats: `.../releases/download/stats_player/stats_player_week_{season}.csv` (keyed by gsis `player_id`)
- ffopportunity: `.../ffverse/ffopportunity/releases/download/latest-data/ep_weekly_{season}.csv`, 2026 data through week 11
- snap counts: `.../nflverse-data/releases/download/snap_counts/snap_counts_{season}.csv` (keyed by PFR id)
- id crosswalk: DynastyProcess `db_playerids.csv` (see below)

## Open items: please read

1. **FantasyCalc and Sleeper were not reachable from my build sandbox**, so those two clients are written from documentation and tested only with mocked payloads. Run `npm run sync -- fantasycalc --force` once against real credentials and check `sync_runs` and `fc_values`. The parser accepts the documented array shape and a `{players: []}` wrapper, skips rows with no `sleeperId`, and refuses to publish a response with under 50 usable rows.
2. **`tep` is unverified.** One third-party description of the API says TE-premium is not exposed. The code sends `tep` only when it isn't `none`. If FantasyCalc ignores it, TE-premium leagues would silently get non-TE values. Please check, and also confirm that `te+` = +0.5 and `te++` = +1.0 per reception (my assumption, in `format.ts` and `xfp.ts`).
3. **`ff_playerids` is not a nflverse release asset** (that URL 404s). I use the DynastyProcess file nflverse's own loader reads. It maps about 6,200 players with both ids.
4. **Missing xFP is normal for low-usage rows.** ffopportunity has no row for some players with trivial touches. Rollups average over weeks that have data rather than treating them as zero. Real-data coverage: 99% of weekly rows have snap data; xFP is present for 95%+ of rows with real usage.
5. **Not done here:** the scoring engine that fills `player_scores` (the `cron/scores` route in the Phase 1 tree). It can be built either at the start of Phase 4 or as its own step.
6. Supabase types are not generated yet (`supabase gen types`), so the DB client is untyped.

## Merging into a fresh `create-next-app` project (tested with Next 16)

```bash
npm i @supabase/supabase-js papaparse
npm i -D vitest@^2.1.0 tsx @electric-sql/pglite@^0.3.0 @types/papaparse
```

Pin `vitest@^2.1.0`: the newest vitest wants `@types/node` 22+, while the Next scaffold ships with 20, which makes a plain `npm i -D vitest` fail with ERESOLVE.
Do not add `export const dynamic = ...` to the route handlers: the Next 16 scaffold enables `cacheComponents`, which rejects it. These handlers read request headers, so they are dynamic anyway.

## Scoring engine

`player_scores` is rebuilt from data already in Postgres (no external requests):

- Metrics per player: 0.6 x last-6-games + 0.4 x season, with xFP and points rebuilt for the league's PPR / TE premium.
- Z-scores are taken within the qualified pool at each position, clipped to +-3 and shrunk for small samples (z * g / (g + 4)).
- Composite = weighted z using `scoring_weights` (newest version), missing metrics renormalised; percentile within position; dynasty formats apply the age curve.
- Value percentile = FantasyCalc value within the top-N pool (QB 40 / RB 70 / WR 90 / TE 40, scaled by teams / 12).
- Gap = (P - V) - 8 x OP, where OP = clamp(z(points - xFP), -2, 2). Tags and quadrants follow the Phase 1 thresholds.
- Players with under 4 games are scored but forced to Hold (`low_sample`); low-usage players can only be Hold or Fade (`low_usage`); no FantasyCalc row means no tag (`no_value`); dynasty with no age is flagged `age_missing`.

Runs automatically after every `fantasycalc` and `nflverse` cron call, or manually: `npm run sync -- scores`.

## Phase 3: accounts, Sleeper linking, team dashboard

- Pages: `/login`, `/signup`, `/dashboard`, `/leagues/link`, `/leagues/[id]`. All forms are server actions (no client JS).
- `src/proxy.ts` refreshes the Supabase session cookie and sends signed-out visitors from `/dashboard` and `/leagues/*` to `/login`.
- Linking a league stores the league, every roster and pick ownership under the signed-in user (row level security). Rookie picks are generated for the next three drafts in dynasty leagues, with Sleeper's traded picks applied on top.
- After linking (or changing the format) the app fetches FantasyCalc values for that format and recomputes scores in the background. The 3-hour FantasyCalc rule still applies, so a brand-new format may show "values still loading" until the next window.
- Needs `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in `.env.local` and in Vercel. In Supabase > Authentication > URL Configuration, set the Site URL to the deployed address and add `<site>/auth/callback` (and `http://localhost:3000/auth/callback`) to Redirect URLs.

## Phase 4a: explorer

- `/explore` is public. It reads scores server-side with the service-role client (reference data only: scores, formats, player names) and caches for a few minutes.
- URL state drives everything: `f` (format id), `view` (buy/sell/core/fade/all), `pos`, `q`, `player`, `league`, `mine`.
- Signed-in users can pick one of their linked leagues to jump to its format and highlight / filter their own players.
- Needs `npm install recharts` and migration `0005_scored_formats.sql` (a view listing which formats have scores).

## Phase 4b: trade engine

`/leagues/[id]/trades` suggests swaps between your team and each other team in a linked league. Pure logic lives in `src/lib/trades` (tunable numbers in `config.ts`).

1. **Lineups**: each team's best starting lineup by FantasyCalc value, using the league's own roster slots (flex and Superflex included).
2. **Profiles**: position needs (well below the league), spare depth (valuable players outside the lineup) and an outlook (contender / middle / rebuilder) from lineup strength, plus standings in redraft. You can override your own outlook.
3. **Candidates**: you give Sell-tagged players and spare depth (never Elite Core or Buy-tagged players); you get Buy-tagged players, or players at positions you need.
4. **Filters**: 1-for-1 up to 2-for-2, within 10% on market value (extra pieces discounted 15%), and the other team must not come out worse by their own outlook (contenders weigh lineup now, rebuilders weigh age-adjusted value).
5. **Ranking**: production-vs-market edge, plus how much your lineup improves, plus partner benefit, minus unfairness. At most 3 ideas per partner and 12 overall.

Not modelled: keepers/contracts. `league_rosters.team_profile` and `strategy_auto` are not written; profiles are computed on each visit.

## Retro theme

The whole app wears a retro football look. The background (`src/components/FieldBackground.tsx` plus `src/components/field/`) is a low-resolution canvas of a field, crowd and two players throwing a ball back and forth, scaled up with `image-rendering: pixelated`. It runs at 30 fps, pauses to a still frame for visitors who prefer reduced motion, and sits behind everything (`pointer-events: none`).

- Fonts are self-hosted with `@fontsource/press-start-2p` (headings, buttons, badges) and `@fontsource/vt323` (body text). Run `npm install @fontsource/press-start-2p @fontsource/vt323`.
- All styling lives in `src/app/globals.css`: palette remaps, square corners, and the `.pixel-card`, `.pixel-btn`, `.pixel-btn-ghost`, `.pixel-input`, `.pixel-pill` and `.pixel-badge` classes. Shared pieces are in `src/components/ui.tsx`.
- Play timing is a pure function in `src/components/field/timeline.ts` (tested in `tests/field.test.ts`). To change the teams' colours, edit `TEAMS` in `scene.ts`.

## Phase 5a: picks, roster limits, monitoring

- **Draft picks as trade assets** (dynasty only). `src/lib/trades/picks.ts` turns each pick in `league_picks` into a trade chip valued by FantasyCalc. The original owner's projected draft slot comes from lineup strength (weakest lineup picks first), then the value is looked up by exact slot ("2026 Pick 1.05"), by tier ("2027 Mid 1st") or by plain round ("2028 2nd"), whichever FantasyCalc provides. Picks count toward future value, so rebuilders like receiving them and contenders are happier spending them. A trade that only swaps picks for picks is never suggested.
- **Roster limits**. The cap is the number of non-IR, non-taxi slots in the league's `roster_positions`. If a trade would push a team over, the engine releases that team's cheapest bench players (never lineup players or the ones just received), counts the loss in that team's value, and shows "Roster spots" on the idea. If nobody can be released, the trade is dropped.
- **Monitoring**. `/status` shows how fresh each data job is. `/api/health` returns the same as JSON: HTTP 200 when healthy or degraded, 503 when something is out of date, with no error text. Windows are in `src/lib/health.ts`. `.github/workflows/health.yml` calls it every 6 hours and fails (GitHub emails you) when the app reports 503; add a repository secret `APP_URL` such as `https://your-app.vercel.app`. A free uptime monitor pointed at `/api/health` also works.
- No new migration. If picks are missing from ideas, run this in the Supabase SQL editor to see how FantasyCalc names them:

```sql
select player_name, value from fc_values_latest where is_pick order by player_name limit 40;
```

## Phase 5b: waivers, trade finder, saved-idea tracking

- **Waiver pickups** (`/leagues/[id]/waivers`). Free agents are everyone with a score in the league's format who is not on any roster in the league. `src/lib/trades/waivers.ts` ranks them by what they add to your team by your outlook (lineup now vs future value), with a small credit for production the market underprices and for positions where you are weak. Each pickup is a Starter (enters your best lineup), Stash (production ahead of market value) or Depth. When your roster is full it names the cheapest releasable bench player and counts that loss. Tunables are in `WAIVER_CONFIG`.
- **Find a trade for a player** (a section on the trade ideas page, `?target=<sleeper id>`). `src/lib/trades/target.ts` packages one or two of your assets (players or picks) against the player you want, optionally with a throw-in from their roster to even the deal. Offers must be roughly fair, must not leave the other team worse off by their own outlook, and may cost you a little more than a normal idea (`FINDER_CONFIG`).
- **Saved-idea tracking**. Migration `0006_saved_trade_tracking.sql` adds `status` (idea, proposed, accepted, declined), `status_updated_at` and a `snapshot` of market values taken when you save. The saved list shows the status, lets you move it along, and flags open ideas as "No longer possible" (someone moved) or "Market moved" (a value changed by 15% or more, or the gap drifted 5 points). Saving now checks the deal against current rosters first.

## Phase 5c: dashboard, weekly digest, share cards

- **Dashboard** (`/dashboard`). One card per linked league, streamed in separately: your outlook and lineup rank, a "This week" digest, your top buy-low and sell-high players, and a count of open saved ideas (with how many need a look). Each card links to that league's trades and waivers.
- **This week digest** (`src/lib/digest.ts`, `src/lib/dashboardData.ts`). Value moves (12% or more on players worth 400+) come from FantasyCalc's own snapshot history, about a week back, or the oldest history available once it spans two days. New buy/sell flags need past tags, which nothing else keeps, so migration `0007_roster_snapshots.sql` stores a small per-league snapshot (at most about every 6 days, when you open the dashboard; kept 60 days). The first week shows value moves only, then flags too. Everything is in-app; there is no email.
- **Share cards** (`src/components/ShareCard.tsx`, `src/components/share/`). A "Share card" button on every suggested and saved trade draws a pixel-style PNG in your browser (nothing is uploaded) with Download, plus the system share sheet where the browser supports sharing files. It shows players, picks, values, the market gap and the other team's name, not your league name.

## Phase 5d: sound, touchdown, jerseys

- **Sound** (`src/lib/sfx.ts`, `src/components/PrefsProvider.tsx`). Four chiptune effects (button blip, confirm, touchdown fanfare, error buzz) are written as note lists and played with the Web Audio API, so there are no audio files. Sound starts **off**; the "Sound" button in the page footer turns it on and every button then blips. To start with sound on, change `DEFAULT_PREFS` in `src/lib/prefs.ts`.
- **Touchdown banner** (`src/components/Touchdown.tsx`). Saving a trade idea, or marking a saved idea accepted, redirects with `?celebrate=saved|accepted`; the trades page shows a pixel banner with falling confetti for about 2.5 seconds (click to dismiss), then removes the parameter so a reload does not repeat it. With reduced motion it is a static banner.
- **Jerseys** (`src/components/field/jerseys.ts`). The "Jerseys" footer button cycles the two players' colors through five sets. Add a set by adding one line to `JERSEYS`.
- Sound and jersey choices are stored only in your browser (localStorage). No migration this time.

## Phase 6: offers, player pages, trade block, rookies
- Dashboard: each league card shows the single best offer to make (`src/lib/trades/offer.ts`).
- `/players/[id]`: score, value history chart, game log, and which of your leagues roster the player. Linked from the explorer ("Full profile").
- Trade block (`/leagues/[id]/block`, migration `0008_trade_block.sql`): mark players to shop and see the best fair offer from each team (`src/lib/trades/shop.ts`).
- Rookie board (`/leagues/[id]/rookies`): rookies ranked by market value in your format, plus the likely best player left at each of your picks.

## Phase 7a: offer check
`/leagues/[id]/offers`: pick a team and both sides of a deal, get a grade (market value plus lineup and future effect by your outlook), whether they could plausibly accept, and up to three counters (`src/lib/trades/evaluate.ts`).

## Phase 7b: start/sit and injury report
`/leagues/[id]/lineup` ranks your lineup by expected and actual points per game with injury designations (`src/lib/trades/startsit.ts`), flags close calls, and suggests healthy replacements. The dashboard shows an injury report per league. The home page has a single Start button.

## Phase 7c: league mates and trade history
- `/leagues/[id]/teams`: every team ranked by trade fit (needs vs spare depth), with each team's best idea and a link to draft an offer (`src/lib/trades/mates.ts`).
- `/leagues/[id]/history`: accepted trades and whether the market has since moved for or against you (`src/lib/trades/history.ts`).

## Trade history from Sleeper
`/leagues/[id]/history` now pulls completed trades from Sleeper (this season plus up to two earlier ones) and judges each by today's market values, with "then" values when FantasyCalc history reaches back that far (`src/lib/trades/transactions.ts`, `transactionsLoad.ts`). No migration.

## Phase 7d: playoff outlook, installable app, trophy case
- `/leagues/[id]/outlook`: simulates the rest of the regular season from Sleeper's schedule and each team's lineup strength (`src/lib/outlook.ts`, `scheduleLoad.ts`). Only meaningful during the season.
- Installable: `src/app/manifest.ts` plus icons in `public/`. Open the site on your phone and use "Add to Home Screen". No push notifications.
- `/achievements`: trophy case badges computed from your activity (`src/lib/achievements.ts`).

## Scoreboard and cleanup
- The stadium scoreboard in the stands shows your record in each linked league (`src/components/StadiumBoard.tsx`, `BoardView.tsx`, `src/lib/board.ts`). Records update when you refresh a league from Sleeper.
- Cleanup: friendly error and not-found pages, tool pages link back to the Tools hub, shared `UUID` check in `src/lib/ids.ts`, unused code removed.

## Context: recent role, injuries and schedule
Market value alone lags real situations (a backup taking over a backfield, an injury, a brutal schedule). The app now adjusts how much a roster *wants* a player, while deal fairness still uses market value.

- **Role trend** (`src/lib/context/trend.ts`): expected points and snap share over the last 4 games, newest weighted most, against the season average. Labels: rising, steady, falling.
- **Schedule** (`defense.ts`, `schedule.ts`): points each defense allows to each position relative to average (shrunk early in the season), applied to the next 4 opponents. Weaker effect in dynasty.
- **Injuries and absences** (`adjust.ts`): Out/IR cut value heavily in redraft and lightly in dynasty; long absences without a designation are flagged.
- All weights live in `CONTEXT_CONFIG` (`adjust.ts`) and `TREND_CONFIG` (`trend.ts`). Multiplier is clamped to 0.5 to 1.3.
- Used by: trade ideas and targets, offer check, trade block, waivers, start/sit (this week's matchup too), and the player page.

Setup: run `supabase/migrations/0009_context.sql`, then `npm run sync -- nflverse --force` to fill the new tables. Until then everything works exactly as before (no context).
