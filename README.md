# Guess the Who · Christmas Party Quiz

Run by the **Cater Care Team**.

Everyone plays on their own phone, in teams. Each team has its own QR code (made in `/qr-generator`): members scan
their team's code and enter their name.
Each round shows a famous person's **eyes** on the big screen. Players have **30 seconds** to type the name
into letter boxes on their phone (30 s by default; the host can set 10 to 120 s). Hint letters drop in twice: when **45%** and
**70%** of the time has gone (at 13.5 s and 21 s in a 30 s round, 27 s and 42 s in a 60 s round).
Faster correct answers score more, and the leaderboard updates after every round, with an **Individual** tab
(name – team) and a **Team** tab (each round: team points ÷ members who answered, so team size doesn't matter).

Built with **Next.js 16** and **Supabase** (database + live updates + photo storage), deployed on **Vercel**.
Designed for about **50 players** on Supabase's free plan. The full plan is in [`PLAN.md`](PLAN.md).

| Page | Who | What |
| --- | --- | --- |
| `/` | Laptop on the projector | Lobby (players by team), the eyes + countdown + hint boxes, results, top-10 leaderboards, final podium |
| `/join` | Players' phones | Opened from a team QR (`/join?team=CODE`): enter a name. Without a QR: pick the team from a list. Every player is in a team |
| `/play` | Players' phones | Letter boxes, timer, Submit; results and rank |
| `/admin` | Host (password) | Start rounds, end early, final leaderboard, sudden death, players, faces setup |
| `/qr-generator` | Host (password) | Create teams, get each team's QR code: download as PNG, or print them all |

---

## 1. Try it right now (no Supabase needed)

```bash
npm install
npm run demo
```

Open http://localhost:3000/admin (password `demo`), add a couple of photos in **Faces**, create a team or two in
http://localhost:3000/qr-generator, press **Create game**, then open http://localhost:3000 for the big screen and
http://localhost:3000/join on a phone (same Wi-Fi, use your
Mac's IP address instead of `localhost`). Demo mode keeps everything in memory: it is wiped when you stop it.

## 2. Set up Supabase (free, about 10 minutes)

1. Sign up at [supabase.com](https://supabase.com) and create a **new project** (free plan, any region close to you).
2. Open **SQL Editor → New query**, paste the whole of [`supabase/schema.sql`](supabase/schema.sql) and press **Run**.
   This creates the tables, turns on live updates for game state, and creates the public `faces` photo bucket.
3. Open **Project Settings → API** (or the **Connect** button) and copy the **Project URL**, the **anon public** key
   and the **service_role** key.
4. In this folder, copy `.env.example` to `.env.local` and paste the three values, plus a host password of your choice:

```bash
cp .env.example .env.local
```

Keep the service_role key secret: it only lives in `.env.local` and in Vercel's settings, never in the browser.

## 3. Run it locally with Supabase

```bash
npm install
npm run dev
```

Same pages as above, now saved in Supabase.

## 4. Deploy to Vercel

1. Push this folder to a GitHub repo (`.env.local` is ignored by git, so your keys stay private).
2. In [vercel.com](https://vercel.com) → **Add New → Project**, import the repo (framework: Next.js, defaults are fine).
3. Under **Environment Variables**, add the same four values as in `.env.local`:
   `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `HOST_PASSWORD`.
4. **Deploy**. Every push to GitHub redeploys automatically.
5. Open `https://your-app.vercel.app/admin`, add the faces, then check everything with the load test (below).

## 5. Running the party

1. **Teams:** open `/qr-generator` **on the live site address** (QR codes made on `localhost` don't work on phones),
   type each team's name and press **Create QR code**. Print them (**Print all**) or send each team its PNG.
   Team codes keep working across games, so you only do this once. Renaming a team keeps its QR code;
   deleting a team makes its QR code stop working (only possible while the team has no players in the current game).
2. **Faces:** in `/admin → Faces`, upload each photo, type the **official spelling** (the boxes follow it exactly,
   so pick the common one: "Messi" vs "Lionel Messi"), and drag a box around the eyes. Keep one spare face at the end
   for a possible sudden-death tie-break. Untick nothing else: the defaults match the plan.
3. **On the night:** open `/` on the projector laptop (full screen with F11 / ⌃⌘F), open `/admin` on your phone,
   press **Create game**. Players scan their team's QR code.
4. Press **Start round** → 3-2-1 → 30 seconds of typing → results appear on their own. Press **Start round** again
   for the next face. **End round now** stops a round early.
5. After the last face press **Show final leaderboard**. If two or more players tie for 1st, a **Sudden death** button
   appears: one extra face, only the tied players answer, first correct answer wins.

Host tools during the game (`/admin → Players`): **Rename** a joke name, **Remove** a player, or **Reset device**
when someone's phone dies (they rejoin from another phone with the same name and keep their score).
On the results list, **Accept** marks a disputed answer as correct and recalculates the scores.

## Rules

- **Points:** correct = 100 + 900 × (seconds left ÷ 30), measured on the server to the millisecond.
  28 s left = 940 · 16 s = 580 · 8 s = 340 · auto-submitted at 0 s = 100 · fully wrong = 1 (a point for trying) · nothing typed = 0.
- **Partly right:** points × (letters typed right ÷ letters to type). Hint letters the player could see when they locked in don't count. Switch off in `/admin`.
- **Matching:** case and accents ignored (BEYONCE = Beyoncé); hyphens, apostrophes and dots are pre-filled.
- **Hints:** 40% of the letters (rounded down, at least 1, at least 2 always hidden), in two waves at 45% and 70% of
  the round: first the first letter of each word, then the rest.
  An answer made only of hint letters counts as no answer.
- **Submit is final.** Whatever is typed when time runs out is submitted automatically.
- **Team ranking, round by round:** each round, a team scores its points ÷ the members who **answered that round**
  (typed at least one letter, right or wrong). Members who sit a round out don't count in that round, so team size,
  late arrivals and early leavers don't matter. The team score is the sum over all rounds (sudden death excluded).
  Ties: more correct answers per answering member, summed the same way; otherwise shared.
- **Big screen:** shows the top 10. It switches between the Individual and Team tabs every 12 s; click a tab to stay on it.
  The host page shows everyone.
- **Ranking:** points → more correct answers → less total time on correct answers → fastest single correct answer →
  otherwise the rank is shared (shown as "=3rd"); a tie for 1st can be settled with sudden death.

## Checks

```bash
npm test                     # 18 tests: name boxes, hints, scoring, tie-breaks, teams, and full games through the API
npm run build                # production build
node scripts/load-test.mjs --url https://your-app.vercel.app --password YOUR_HOST_PASSWORD
```

The load test creates a new game with 50 bots and plays 2 rounds (it needs at least 2 faces), then prints response
times. Press **New game** in `/admin` afterwards to clear the bots. Don't run it during the party.

## Project layout

```
app/                    pages (/, /join, /play, /admin, /qr-generator) and API routes (app/api/*)
components/             Screen (big screen), Play (phone), Join, Admin, QrGenerator, Boxes, Visuals
lib/brand.ts            app name and host team name
lib/name.ts             name → letter boxes, hint planning, typed-answer checks
lib/scoring.ts          points, individual and team leaderboards, tie-breaks
lib/game.ts             server-side game state, scoring rounds, what each screen sees
lib/useGame.ts          live sync: Supabase Realtime + polling + server-corrected clock
supabase/schema.sql     database setup (run once in Supabase)
scripts/load-test.mjs   50-player load test
tests/                  unit tests and full-game tests (in-memory database)
```

## Good to know

- **Upgrading an existing Supabase project:** run [`supabase/schema.sql`](supabase/schema.sql) again. It adds the
  `teams` table and the `players.team_id` column, and leaves your faces and old games alone.
- Every player must be in a team: nobody can join until at least one team exists, and a team cannot be deleted
  while it has players in the current game.

- Supabase pauses free projects after about a week with no activity. Open the dashboard and play a test game the
  day before the party.
- Sound effects from the plan (ticking clock, chimes) are not built yet.
- `npm run lint` passes with no warnings, including React's strict hook rules.
