# Guess the Eyes – Christmas Party Quiz Plan

> Project folder: `xmas-face-quiz` · Plan snapshot from 5 Dec 2026 (v2: individual players type the name, 50 players).
> Live, editable version of this plan: https://claude.ai/artifact/1WNMpAwAy7XHkXAPijJier
> Status: plan under review. No code yet.

## The game in one minute

Everyone plays on their own phone. The big screen shows a QR code; players scan it, type their name and wait in the lobby. When the host starts a round, a face appears on the big screen and every phone shows empty letter boxes, one per letter of the person's name. Players have 30 seconds to type it. In the last 15 seconds some boxes fill in with hint letters. At zero every answer is locked in, scored for correctness and speed, and the leaderboard updates.

What changed from the first plan:

- **Individual players instead of 5 teams**, so the whole party can play. Design target: 50 players.
- **Typing the name in letter boxes** replaces the face-strip puzzle. No photo slicing, no drag and drop, no eye alignment.
- **One 30-second phase per round** instead of 30 s looking plus 60 s building.

Open question: does the big screen show only the eyes (the original idea) or the whole photo? This plan assumes the eyes crop, with a per-face switch to show the full photo.

## How a round plays

A round takes 30 seconds plus the results screen, and the host presses just two buttons: Start round and Next.

```mermaid
flowchart LR
  L["Lobby<br/>Screen: QR and player list<br/>Phones: scan, enter name"] -->|"host: Start round"| T["Type · first 15 s<br/>Screen: eyes and countdown<br/>Phones: type the name"]
  T --> H["Hints · last 15 s<br/>Letters at 15, 10 and 5 s<br/>Phones: keep typing"]
  H -->|"time up"| R["Results<br/>Screen: answer, fastest 5<br/>Phones: points and rank"]
  R -->|"host: Next"| D{"More faces?"}
  D -->|"yes: Start round"| T
  D -->|"no"| F["Final leaderboard<br/>Screen: top 10, confetti<br/>Tie for 1st: sudden death"]
```

Hint letters appear at 15, 10 and 5 seconds left, on every phone and the big screen at the same moment. Phones never reload: they follow the game from server timestamps, so a player who refreshes lands back in the right second of the round.

## Name boxes and hints

Each phone gets the shape of the name, never the name itself: one box per letter, a gap between words, and punctuation already filled in.

| Official answer | What the phone shows |
| --- | --- |
| Leonardo DiCaprio | 8 boxes, gap, 8 boxes |
| Shah Rukh Khan | 4 boxes, gap, 4 boxes, gap, 4 boxes |
| Jay-Z | 3 boxes, a fixed "-", 1 box |
| J.K. Rowling | 1 box, ".", 1 box, ".", gap, 7 boxes |

**Matching rules**

- Only letters and digits are typed and checked. Case is ignored and accents are ignored, so BEYONCE matches Beyoncé.
- Hyphens, apostrophes and dots are shown as fixed characters, never typed (Jay-Z, O'Neal, J.K. Rowling).
- The boxes fix the length, so each face has one official spelling. Pick the most common one ("Messi" vs "Lionel Messi") when adding the face.

**Typing on the phone**

- Typing jumps to the next box, backspace goes back, and tapping any box jumps to it.
- The keyboard opens with autocorrect, autocomplete and auto-capitalise turned off.
- Long names wrap word by word onto new lines, and boxes shrink to fit the longest word (never below 28 px).

**Hints in the last 15 seconds**

The number of hint letters is 40% of the letters, rounded down, with at least 1 and at least 2 letters always left hidden. They arrive in three waves:

| Seconds left | What fills in |
| --- | --- |
| 15 | The first letter of each word (only as many as the hint budget allows) |
| 10 | Half of the remaining hint letters |
| 5 | The rest of the hint letters |

Example: Leonardo DiCaprio has 16 letters, so 6 hints. L and D appear at 15 s, 2 more letters at 10 s, the last 2 at 5 s, and 10 letters are never given away.

- The server picks the hint positions when the round starts, so every player gets the same letters at the same time.
- A hint box locks with a gold outline. If the player had typed a different letter there, it is replaced, since that letter was wrong anyway.
- **No cheating from the phone:** the phone asks the server for each wave's letters, and the server only answers once that moment has passed on its own clock. The full answer is checked on the server and never sent to phones before the round ends.

## Screens

The app has four pages. The home page runs on the projector, players only see the join and play pages, and the host drives everything from the admin page on a separate phone or laptop.

| Page | Who uses it | What it shows and does |
| --- | --- | --- |
| `/` (home) | Laptop on the projector | Lobby: a large QR code, the short join code and player names popping in as they join, with a count. During a round: the eyes, a countdown ring, the name boxes with hints filling in, and "37 of 52 answered". After a round: the answer, the fastest correct players, and the top 10 with up and down arrows. |
| `/join` | Each player's phone | Opened from the QR. Enter a display name (2–16 characters), then a "You're in, waiting for the host" screen. |
| `/play` | Each player's phone | The letter boxes, a timer bar and a Submit button. After the round: "Correct! +840, you're 4th of 52" or "It was Leonardo DiCaprio". |
| `/admin` | Host, behind a password | Game controls: Start round, Next, End round early, Show leaderboard, kick or rename a player, accept a disputed answer. Setup: upload photos, type the official spelling, drag a box around the eyes, set the round order. |

The host password is a Vercel environment variable. The QR links to `yourapp.vercel.app/join?code=XMAS`; the short code is printed under it for anyone whose camera struggles. Make the QR at least a third of the screen height so it scans from the back of the room.

## Architecture

One Next.js app on Vercel plus one free Supabase project covers everything: pages, game logic, database, live updates and photo storage.

```mermaid
flowchart LR
  subgraph Browsers["Browsers"]
    BS["Big screen<br/>laptop on the projector"]
    PP["Player phones<br/>join, type the name"]
    HO["Host<br/>admin page and setup"]
  end
  subgraph Vercel["Vercel · Next.js app"]
    PG["Pages<br/>/, /join, /play, /admin"]
    API["API routes<br/>join, start, save, reveal, scores"]
  end
  subgraph Supabase["Supabase · free plan"]
    DB[("Postgres<br/>players, rounds, answers")]
    RT["Realtime<br/>pushes changes live"]
    ST["Storage<br/>face photos"]
  end
  BS -->|"HTTPS"| PG
  PP --> API
  HO --> API
  API -->|"saves"| DB
  DB --> RT
  RT -.->|"live updates"| Browsers
  ST -.->|"photos"| Browsers
```

Phones and the big screen call the app's API routes to join, save and control the game. Supabase Realtime then pushes each change to every screen within a moment, without going back through Vercel.

Why this stack:

- **Next.js on Vercel:** one repo for all pages and the API routes, and every push to GitHub redeploys.
- **Supabase:** database, live updates and photo storage in one free project. The free plan allows 200 concurrent realtime connections and 100 messages per second ([Supabase docs](https://supabase.com/docs/guides/realtime/limits)); 50 players plus the big screen need about 52 connections, a quarter of the limit. Keystrokes are never broadcast: answers go to the API over plain requests, and Realtime only carries round events (start, end, next). Each event reaches every phone, so 50 players use half the free per-second allowance in one burst. The free plan is enough; Pro is only needed above about 80 players.
- **Why not Vercel's own WebSockets:** Vercel Functions can now hold WebSockets, but Next.js only gets an experimental helper and shared state across instances needs Redis on top ([Vercel guide](https://vercel.com/kb/guide/do-vercel-serverless-functions-support-websocket-connections)). Supabase is fewer moving parts for this.

## Data model

Five tables hold the whole game, and the leaderboard is a database view over them. The number of faces and players is just the number of rows.

| Table | Key fields | Notes |
| --- | --- | --- |
| `faces` | `id`, `answer` (official spelling), `image_url`, `eyes_crop` (x, y, width, height), `show_full_photo`, `sort_order` | Filled from `/admin`. Photos live in a storage bucket. |
| `sessions` | `id`, `join_code`, `status` (lobby, playing, finished), `round_index`, `round_started_at`, `round_ends_at`, `round_seconds` (30) | One row per party. The two timestamps drive every countdown. |
| `players` | `id`, `session_id`, `display_name`, `name_key` (lowercase, for duplicate checks), `device_token`, `joined_at`, `kicked` | `device_token` ties a player to one phone. |
| `rounds` | `id`, `session_id`, `round_index`, `face_id`, `started_at`, `ends_at`, `pattern` (word lengths and fixed punctuation), `hint_plan` (letter positions per wave) | Created when the host starts a round. |
| `answers` | `id`, `round_id`, `player_id`, `draft`, `final_text`, `submitted_at`, `ms_left`, `result` (correct, close, wrong, blank), `points` | One row per player per round (unique pair). |

The `leaderboard` view sums each player's answers and adds the tie-break columns from the Scoring section, so every screen reads the same ranking.

## Timing, sync and auto-submit

The server never runs a timer. When the host presses Start round, the server writes `round_started_at` and `round_ends_at` (30 s later), and every screen counts down from them on its own.

1. Phones and the big screen get the new round within a moment through Supabase Realtime, with a light status check every 3 s as a fallback.
2. Phone clocks drift, so each device asks the server for its time once on joining and corrects by the difference.
3. At 15, 10 and 5 s left, each phone fetches that wave's hint letters from the server.
4. While the player types, the phone saves a draft at most once a second.
5. Submit locks the answer. The server stamps `submitted_at` with its own clock, never the phone's, and works out `ms_left` from that.
6. At zero the phone locks the boxes and sends what is typed: that is the auto-submit, recorded with 0 s left. The server accepts it until 2 s after `round_ends_at`. If it never arrives, the last saved draft counts.
7. A player who refreshes or locks the screen rejoins from the token stored on the phone, with their draft and the remaining time restored.
8. A player who joins mid-round plays the current round with whatever time is left.

## Scoring and leaderboard

Correct answers score by speed, so two players who both get a face right are separated by who answered first. Hints need no separate penalty: they only appear in the last 15 seconds, when speed points are already low.

**Points per round**

Correct answer = 100 + 900 × (seconds left ÷ 30), rounded to a whole number. Seconds left is measured to the millisecond on the server.

| Answered correctly with | Points |
| --- | --- |
| 28 s left, no hints yet | 940 |
| 16 s left, just before the hints | 580 |
| 8 s left, after two hint waves | 340 |
| Auto-submitted at 0 s | 100 |
| Close: one wrong letter, names of 8+ letters only | Half the points above |
| Wrong or blank | 0 |

The "close" rule forgives a single typo on long names and can be switched off in `/admin`. It is shown in amber on the results screen.

**Ranking order**

1. Total points, highest first.
2. Tie: more correct answers ranks higher.
3. Still tied: lower total time spent on correct answers.
4. Still tied: the single fastest correct answer wins.
5. Still tied: players share the rank, shown as "=3rd". If the tie is for 1st place at the end, the host runs a sudden-death round: one extra face, only the tied players answer, and the first correct answer wins.

**Edge cases**

| Situation | Rule |
| --- | --- |
| Two players are correct in the same round | Both score; the faster one gets more points. |
| Two players submit in the same millisecond | Both get the same points; the ranking order separates them later. |
| Player changes their mind after Submit | Not allowed. Submit is final, which stops trial-and-error guessing. |
| Answer typed but not submitted at zero | Auto-submitted with 0 s left (100 points if correct). |
| Player misses a round (joined late, phone died) | That round scores 0; no other penalty. |
| Two players pick the same name | The second sees "Name taken" and a suggestion such as "Pasindu 2". |
| Same person joins on two phones | Blocked by the name check; the host can kick the extra player. |
| The official spelling was wrong | The host taps Accept on a player's answer on the results screen; points and ranks recalculate. |
| A player is kicked | They disappear from the leaderboard. |

After every round the big screen shows the answer, the percentage who got it, the 5 fastest correct players and the overall top 10. Each phone shows that player's points for the round and their current rank.

## Look and feel

The direction is a black-tie Christmas gala rather than cartoon Christmas, with one look across the big screen and the phones.

- **Palette:** deep midnight green background (#0B1F1A), warm gold accent (#D4AF37), ivory text (#F5F1E6). Player name chips as ornament baubles in five rotating colours: crimson, gold, emerald, ice blue, plum.
- **Type:** an elegant serif for titles and big numbers (Fraunces or Playfair Display) and a clean sans for everything else (DM Sans). Letter boxes use a bold monospaced face so every box is the same width.
- **Motion:** slow falling snow on the big screen, eyes fading in from black, a gold ring that drains around the countdown, hint letters flipping into their boxes, names sliding up and down the leaderboard, and confetti for the final winner.
- **Sound (optional):** a ticking clock for the last 10 seconds, a chime with each hint wave and a sleigh-bell sting on the answer reveal, played only from the big screen.
- **Phone layout:** timer bar at the top, letter boxes in the middle, keyboard below, with the boxes always above the keyboard and no scrolling. A hint letter arrives with a gold flash and a short buzz where supported.

Libraries: Tailwind CSS for styling, Motion (formerly Framer Motion) for animation, canvas-confetti for the winner, qrcode.react for the QR code.

## Build plan

The full version takes about 4–5 working days for one developer. A playable minimum (steps 1–5, with faces added straight into the database) takes about 3.

1. **Skeleton (half a day):** Next.js app, Supabase project and tables, host password, an empty app deployed to Vercel.
2. **Join and lobby (half a day):** QR on the home page, join page with name checks, players appearing live on the big screen.
3. **Round engine (1 day):** Start round, timestamps, countdowns, clock correction, hint plan and hint waves served by the server.
4. **Letter boxes on the phone (1 day):** name pattern, typing behaviour, draft saves, Submit, auto-submit, rejoin after refresh.
5. **Scoring and leaderboard (half a day):** matching rules, points, the ranking view with tie-breaks, round results and leaderboard screens.
6. **Admin and setup (half a day):** photo upload, official spelling, eyes crop, round order, kick, rename, accept answer.
7. **Polish (1 day):** snow, animations, sound, fonts, testing on iPhone and Android keyboards.
8. **Load test and rehearsal (half a day):** a script that joins 50 fake players and answers, then a real game with at least 10 phones on the venue's network.

## Deploying on Vercel

Deployment is a one-time setup of about 30 minutes; after that, every push to GitHub redeploys on its own.

1. Create a free Supabase project. In its SQL editor, run the schema for the five tables and the leaderboard view.
2. Turn on Realtime for the `sessions` and `rounds` tables, and create a public storage bucket named `faces`.
3. Create the app with `npx create-next-app@latest` and push it to a GitHub repo.
4. In Vercel, import the repo and add four environment variables: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (server only, never sent to browsers) and `HOST_PASSWORD`.
5. Deploy, then open `/admin` on the live URL and add the faces.
6. Optional: add a short custom domain, so the address under the QR code is easy to type.

Security rule: phones change data only through the app's API routes, which use the service key on the server. The key in the browser can only read game state.

## Party-day checklist and risks

Most things that can go wrong on the night have a quick fix, because the whole game state lives in the database rather than on any one device.

| Risk | Fix on the night |
| --- | --- |
| More players turn up than the 50 planned | Up to about 80 still fits the free plan; beyond that, switch Supabase to Pro for the month. |
| Venue Wi-Fi is weak | Players switch to mobile data; the play page is light. |
| A player's phone dies | The host taps Reset device on that player; they rejoin from another phone with the same name and keep their score. |
| Laptop sleeps or the tab closes | Reopen the home page; the game resumes where it was. |
| Supabase free project paused | Free projects pause after about a week of low activity ([Supabase docs](https://supabase.com/docs/guides/platform/pausing-projects)). Open the dashboard and run a test game the day before. |
| Rude or joke display names | The host renames or kicks the player from `/admin`. |
| Argument over a spelling | The host taps Accept on that answer; ranks recalculate. |

Before the party:

- [ ] Every face uploaded, official spelling double-checked, eyes crop set
- [ ] Load test with 50 fake players passed
- [ ] Rehearsal with at least 10 real phones on the venue's network
- [ ] QR scans from the back of the room
- [ ] Projector resolution and full screen (F11) tested
- [ ] Laptop sleep and power saving turned off
- [ ] Sound tested on the venue speakers
- [ ] Backup: printed eyes and an answer sheet in case the network fails completely
