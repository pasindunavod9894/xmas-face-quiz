#!/usr/bin/env node
// Load test: fake players (50 by default) join (spread over your teams; make at least one in /qr-generator), poll like real phones, type and submit answers.
//
//   node scripts/load-test.mjs --url https://your-app.vercel.app --password YOUR_HOST_PASSWORD
//
// Options:
//   --players 50     number of fake players (default 50)
//   --rounds 2       rounds to play (default 2; uses your faces in order)
//   --url            app address (default http://localhost:3000)
//   --password       host password (needed: the script creates a NEW game and drives it)
//
// It creates a brand-new game, so don't run it during the party.
// Afterwards, press "New game" in /admin to clear the bots.

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const BASE = (args.url ?? "http://localhost:3000").replace(/\/$/, "");
const PASSWORD = args.password ?? process.env.HOST_PASSWORD;
const PLAYERS = Number(args.players ?? 50);
const ROUNDS = Number(args.rounds ?? 2);
if (!PASSWORD) {
  console.error("Pass --password YOUR_HOST_PASSWORD");
  process.exit(1);
}

const timings = [];
const byPath = new Map(); // "/api/state" → [ms, …]
let errors = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function req(path, body, host = false) {
  const t0 = performance.now();
  try {
    const res = await fetch(BASE + path, {
      method: body ? "POST" : "GET",
      headers: { "Content-Type": "application/json", ...(host ? { "x-host-password": PASSWORD } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    const ms = performance.now() - t0;
    timings.push(ms);
    const key = path.split("?")[0];
    byPath.set(key, [...(byPath.get(key) ?? []), ms]);
    if (res.status >= 500) errors++;
    return { status: res.status, json };
  } catch (e) {
    errors++;
    return { status: 0, json: { error: String(e) } };
  }
}

const host = (action, extra = {}) => req("/api/admin/action", { action, ...extra }, true);
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

// Every player joins a team: spread the bots over the teams made in /qr-generator.
let teamCodes = null;

async function bot(i, code, stop) {
  const name = `Bot ${i + 1}`;
  teamCodes ??= req("/api/teams").then((r) => (r.json.teams ?? []).map((t) => t.code));
  const teams = await teamCodes;
  if (teams.length === 0) {
    if (i === 0) console.log("No teams yet: create at least one in /qr-generator first.");
    return;
  }
  const j = await req("/api/join", { code, name, team: teams[i % teams.length] });
  if (j.status !== 200) {
    console.log(`${name} could not join: ${j.json.error}`);
    return;
  }
  const token = j.json.token;
  let answeredRound = null;
  await sleep(Math.random() * 3000);
  while (!stop.done) {
    const s = await req(`/api/state?code=${code}&token=${token}`);
    const st = s.json;
    if (st.phase === "typing" && st.round && st.round.id !== answeredRound) {
      answeredRound = st.round.id;
      const n = st.round.letterCount;
      const typed = Array.from({ length: n }, () => LETTERS[Math.floor(Math.random() * 26)]);
      // a couple of draft saves, then submit at a random moment
      setTimeout(() => req("/api/answer", { code, token, roundId: st.round.id, letters: typed, final: false }), 1000);
      setTimeout(
        () => req("/api/answer", { code, token, roundId: st.round.id, letters: typed, final: true }),
        2000 + Math.random() * 20000,
      );
    }
    await sleep(3000 + Math.random() * 400);
  }
}

function pct(p, list = timings) {
  const s = [...list].sort((a, b) => a - b);
  return s.length ? Math.round(s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]) : 0;
}

const created = await host("new-game", { roundSeconds: 30 });
if (created.status !== 200) {
  console.error("Could not create a game:", created.json.error);
  process.exit(1);
}
const code = created.json.code;
console.log(`Game ${code} created at ${BASE}. Joining ${PLAYERS} bots…`);
const stop = { done: false };
const bots = Array.from({ length: PLAYERS }, (_, i) => bot(i, code, stop));
await sleep(5000);

for (let r = 1; r <= ROUNDS; r++) {
  const start = await host("start-round");
  if (start.status !== 200) {
    console.log("Could not start round:", start.json.error);
    break;
  }
  console.log(`Round ${r} started`);
  await sleep(3000 + 30000 + 4000);
  const scr = await req(`/api/screen?code=${code}`);
  console.log(`Round ${r}: phase=${scr.json.phase}, players=${scr.json.players?.length}, answered=${scr.json.round?.answered}`);
}
await host("final");
stop.done = true;
await Promise.all(bots);

console.log("\nRequests:", timings.length, " server errors:", errors);
console.log(`Response time p50=${pct(50)} ms  p95=${pct(95)} ms  max=${pct(100)} ms`);
for (const [path, list] of [...byPath].sort()) {
  console.log(`  ${path.padEnd(22)} ${String(list.length).padStart(5)} requests  p50=${pct(50, list)} ms  p95=${pct(95, list)} ms  max=${pct(100, list)} ms`);
}
console.log(errors === 0 && pct(95) < 1500 ? `PASS: ready for ${PLAYERS} players` : "CHECK: slow responses or errors above");
