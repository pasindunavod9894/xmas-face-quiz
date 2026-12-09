# Issue: the leaderboard downloads too much data from Supabase

**Status:** fixed on 2026-12-09 (steps 1 and 2 below). Still to do: the load test against the live site.
**Found:** 2026-12-08, while checking whether the app copes with 50–100 players

## What was done

- **Step 1:** the leaderboards read answers through `getScoreAnswers()` in [lib/game.ts](lib/game.ts), which
  selects only `round_id, player_id, result, points, ms_left, submitted_at`. The typed letters are no longer
  downloaded for the leaderboard.
- **Step 2:** `loadBoards()` keeps each result for 2 s (`BOARD_CACHE_MS`), and requests that arrive while it is
  being worked out share it too. The cache key covers the rounds and when they were scored, the players (id,
  name, team), the teams and the round length. A newly scored round, a join, a removal or a rename therefore makes
  a fresh board straight away. Accept and the settings change call `clearBoardCache()`. Other Vercel instances
  catch up within 2 s.
- A test in `tests/game.flow.test.ts` checks that a second wave of phone checks doesn't read the leaderboard
  answers again, and that Accept and a new player show up at once.
- Step 3 (totals added up in the database) was not done: it isn't needed after steps 1 and 2.

The rest of this file is the original write-up.

## In short

While the results screen is showing, every phone rebuilds the whole leaderboard from scratch, about every
3 seconds. To do that it downloads **every answer from every round so far**, all columns included. With a
full party this can use up the Supabase free plan's **5 GB of data a month** in one game, and it keeps the
small free database busy with the same heavy query over and over.

## Expected load

The estimates assume 20 rounds and about 45 seconds on each results screen. One answer row is about 440 bytes
as JSON.

| Players | Data downloaded from Supabase per game | Share of the 5 GB monthly allowance | Leaderboard queries per second while results show |
| --- | --- | --- | --- |
| 50 | about 3.5 GB | about 70% | about 17 |
| 100 | about 14 GB | about 280%: **over the limit** | about 33 |

Data use grows with the **square** of the player count: twice the players means twice the answers per
download, and twice as many phones downloading. Leaving results up longer, running test games, the load test
and the face photos all count toward the same monthly allowance. So even 50 players can go over.

Everything else was checked and is fine at 100 players: Vercel requests, Realtime connections (about 105 of
200), and database connections (supabase-js goes through Supabase's HTTP API, which pools connections). See
"Related notes" for two smaller points.

## Cause

- [lib/game.ts](lib/game.ts) `loadLeaderboard()` (line ~212) loads all answers of all counted rounds through
  `getAnswers()` (line ~157), which runs `select("*")`. Every row comes with columns the leaderboard never
  uses: `draft`, `final` (the typed letters), timestamps and ids.
- Nothing is cached. Each request recomputes the board:
  - `playerState()`: every phone, every poll (3 s), during the results and final phases (line ~316)
  - `screenState()`: the big screen, every 1.5 s, **twice** per poll (current board and the board before
    this round, for the ▲▼ arrows) (lines ~415–418)
  - `adminState()`: the host page, every 2 s (line ~466)
- The leaderboard only actually changes when a round is scored, when the host presses Accept, or when the host
  changes the partial-credit setting. Almost every recomputation produces the same result.

## Proposed fix

1. **Download only the columns the leaderboard needs.** Add a lean query for the leaderboard:
   `select("round_id, player_id, result, points, ms_left, submitted_at")`. Keep `select("*")` for the places
   that need the typed letters (the host's answer list and the player's own answer). This makes the download
   about 4 times smaller.
2. **Keep each leaderboard on the server for a short time.** Cache the result of `loadLeaderboard()` in memory
   for about 2 s. Key it on the session id, the excluded round id, and each round's id + `scored_at`. Vercel
   reuses a warm server instance for many requests at once, so 50–100 phones share a handful of computations
   instead of each running its own.
   - Clear the cache after the `accept` and `settings` host actions, or accept that the board may be up to
     2 s behind (fine for a party).
3. Optional, bigger change: compute the totals in the database (a SQL view or function that returns one row
   per player) so only about 100 small rows ever leave Supabase.

Steps 1 and 2 together should cut database data and work by roughly 50 times: about 3.5 GB down to under
0.1 GB per game for 50 players.

## How to check the fix

1. `npm test`: all tests still pass. Add a test that a host Accept appears on the leaderboard (after the
   cache window, if the cache is not cleared on Accept).
2. Against the real deployment, **before the party, never during it**:
   ```bash
   node scripts/load-test.mjs --url https://your-app.vercel.app --password YOUR_HOST_PASSWORD --players 100 --rounds 3
   ```
   The load test creates a new game full of bots. Press **New game** in `/admin` afterwards.
3. Supabase dashboard → **Usage**: compare the egress for the load-test run before and after the fix.

## Related notes (not part of this fix)

- **Realtime messages:** each host button press sends one message to every open page. 100 players means
  about 105 messages at once, just over the free limit of 100 a second, so some pages may miss an occasional
  push. Phones still check in every 3 s, so the worst case is a 3-second delay. 50 players (about 55
  messages) is within the limit.
- **Vercel plan:** the free Hobby plan is for personal, non-commercial use only. A company event may need the
  Pro plan. Check Vercel's terms.
