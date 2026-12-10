// Plays full games through the real API routes, with an in-memory database and a fake clock.
// Run with: npm test
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { createMockDb } from "../lib/mockdb";

const mock = createMockDb();
(globalThis as Record<string, unknown>).__xfqTestDb = mock.client;
process.env.HOST_PASSWORD = "pw";

let clock = Date.parse("2026-12-20T18:00:00Z");
Date.now = () => clock;
const tick = (ms: number) => (clock += ms);

type Routes = {
  join: (r: Request) => Promise<Response>;
  answer: (r: Request) => Promise<Response>;
  state: (r: Request) => Promise<Response>;
  screen: (r: Request) => Promise<Response>;
  action: (r: Request) => Promise<Response>;
  overview: (r: Request) => Promise<Response>;
  teams: { GET: (r: Request) => Promise<Response>; POST: (r: Request) => Promise<Response>; DELETE: (r: Request) => Promise<Response> };
  publicTeams: () => Promise<Response>;
};
let R: Routes;

before(async () => {
  R = {
    join: (await import("../app/api/join/route")).POST,
    answer: (await import("../app/api/answer/route")).POST,
    state: (await import("../app/api/state/route")).GET,
    screen: (await import("../app/api/screen/route")).GET,
    action: (await import("../app/api/admin/action/route")).POST,
    overview: (await import("../app/api/admin/overview/route")).GET,
    teams: await import("../app/api/admin/teams/route"),
    publicTeams: (await import("../app/api/teams/route")).GET,
  };
});

async function call(fn: (r: Request) => Promise<Response>, path: string, body?: unknown, host = false) {
  const res = await fn(
    new Request(`http://test${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { "Content-Type": "application/json", ...(host ? { "x-host-password": "pw" } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
  return { status: res.status, json: await res.json() };
}

const host = (action: string, extra: Record<string, unknown> = {}) => call(R.action, "/api/admin/action", { action, ...extra }, true);
const letters = (s: string) => Array.from(s.replace(/[^A-Za-z]/g, "").toUpperCase());

let code = "";
let team = ""; // every player joins a team
const tokens: Record<string, string> = {};
const state = (name: string) => call(R.state, `/api/state?code=${code}&token=${tokens[name]}`);
const answer = (name: string, roundId: string, typed: string[], final: boolean) =>
  call(R.answer, "/api/answer", { code, token: tokens[name], roundId, letters: typed, final });

function addFace(answer: string, sort: number) {
  mock.tables.faces.push({
    id: `face-${sort}`,
    answer,
    image_path: `${sort}.jpg`,
    image_url: `https://example.test/${sort}.jpg`,
    img_w: 800,
    img_h: 1000,
    eyes_crop: { x: 0.1, y: 0.3, w: 0.8, h: 0.15 },
    show_full_photo: false,
    sort_order: sort,
    created_at: new Date(clock + sort).toISOString(),
  });
}

test("host password is required", async () => {
  const res = await call(R.action, "/api/admin/action", { action: "new-game" });
  assert.equal(res.status, 401);
});

test("full game: join, rounds, hints, scoring, ties, sudden death", async () => {
  addFace("Leonardo DiCaprio", 0);
  addFace("Jay-Z", 1);
  addFace("Lionel Messi", 2); // spare face, used for sudden death

  // Nobody can join before the host makes a team
  assert.equal((await call(R.join, "/api/join", { name: "Ann" })).status, 400);
  assert.equal((await call(R.teams.POST, "/api/admin/teams", { name: "Elves" }, true)).status, 200);
  team = (await call(R.teams.GET, "/api/admin/teams", undefined, true)).json.teams[0].code;

  const created = await host("new-game");
  assert.equal(created.status, 200);
  code = created.json.code;
  assert.match(code, /^[A-Z]{4}$/);

  // --- joining
  for (const name of ["Ann", "Ben", "Cat"]) {
    const r = await call(R.join, "/api/join", { code, team, name });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    tokens[name] = r.json.token;
  }
  const dup = await call(R.join, "/api/join", { code, team, name: "  ann " });
  assert.equal(dup.status, 409);
  assert.equal(dup.json.suggestion, "ann 2");
  const tooShort = await call(R.join, "/api/join", { code, team, name: "A" });
  assert.equal(tooShort.status, 400);
  const badCode = await call(R.join, "/api/join", { code: "ZZZZ", team, name: "Dan" });
  assert.equal(badCode.status, 404);
  // Same phone joining again with its own token is fine
  const again = await call(R.join, "/api/join", { code, team, name: "Ann", token: tokens.Ann });
  assert.equal(again.status, 200);

  let s = await state("Ann");
  assert.equal(s.json.phase, "lobby");
  assert.equal(s.json.me.name, "Ann");

  // --- round 1: Leonardo DiCaprio (16 letters, 6 hints)
  assert.equal((await host("start-round")).status, 200);
  s = await state("Ann");
  assert.equal(s.json.phase, "ready");
  const r1 = s.json.round.id;
  assert.equal(s.json.round.letterCount, 16);
  const early = await answer("Ann", r1, letters("Leonardo DiCaprio"), true);
  assert.equal(early.status, 409, "no answers before the round starts");
  const busy = await host("start-round");
  assert.equal(busy.status, 400, "cannot start a round while one is running");

  tick(3000 + 2000); // typing, 28 s left
  s = await state("Ann");
  assert.equal(s.json.phase, "typing");
  assert.deepEqual(s.json.round.hints, {});
  assert.ok(!JSON.stringify(s.json).includes("LEONARDO"), "answer never sent before the end");
  assert.ok(!JSON.stringify(s.json).includes("Leonardo"), "answer never sent before the end");

  assert.equal((await answer("Ann", r1, letters("Leonardo DiCaprio"), true)).status, 200);
  assert.equal((await answer("Ben", r1, letters("Leonardo DiCaprio"), true)).status, 200);
  // Changing after submit is ignored
  const change = await answer("Ann", r1, letters("Leonardo XiCaprio"), true);
  assert.equal(change.json.locked, true);
  // Cat drafts a one-letter typo and never presses Submit
  assert.equal((await answer("Cat", r1, letters("Leonardo DiCaprii"), false)).status, 200);

  tick(13000); // 15 s gone: the first hint wave came at 13.5 s (45% of 30 s)
  s = await state("Cat");
  assert.deepEqual(s.json.round.hints, { 0: "L", 8: "D" });
  assert.deepEqual(s.json.round.hintAt.map((at: number) => at - s.json.round.startedAt), [13500, 21000]);
  assert.equal(s.json.myAnswer.submitted, false);
  tick(5000); // 20 s gone: the second wave (21 s, 70%) is not out yet
  assert.equal(Object.keys((await state("Cat")).json.round.hints).length, 2);
  tick(5000); // 25 s gone: all hints out
  const allHints = (await state("Cat")).json.round.hints as Record<string, string>;
  assert.equal(Object.keys(allHints).length, 6);

  tick(5000 + 500); // time is up, inside the 2 s grace
  s = await state("Ann");
  assert.equal(s.json.phase, "closing");
  tick(2000);
  const late = await answer("Cat", r1, letters("Leonardo DiCaprio"), true);
  assert.equal(late.status, 409, "too late after the grace period");

  s = await state("Ann");
  assert.equal(s.json.phase, "results");
  assert.equal(s.json.results.answer, "Leonardo DiCaprio");
  assert.equal(s.json.results.result, "correct");
  assert.equal(s.json.results.points, 940);
  const cat = (await state("Cat")).json.results;
  // Draft counts with 0 s left (full = 100) and all 6 hints given. The typo is in the last box:
  // if that box became a hint, the other 10 are all right (correct); otherwise 9 of 10 (partial credit).
  const typoIsHint = "15" in allHints;
  assert.equal(cat.result, typoIsHint ? "correct" : "close");
  assert.equal(cat.points, typoIsHint ? 100 : 90);

  const scr = await call(R.screen, `/api/screen?code=${code}`);
  assert.equal(scr.json.phase, "results");
  assert.equal(scr.json.results.correctCount, 3);
  assert.equal(scr.json.results.fastest[0].points, 940);
  assert.deepEqual(scr.json.leaderboard.map((r: { name: string; rank: number }) => [r.name, r.rank]), [
    ["Ann", 1],
    ["Ben", 1],
    ["Cat", 3],
  ]);

  // --- round 2: Jay-Z, Ann and Ben answer at exactly the same moment; Cat answers wrong
  assert.equal((await host("start-round")).status, 200);
  s = await state("Ben");
  const r2 = s.json.round.id;
  assert.notEqual(r2, r1);
  assert.equal(s.json.round.letterCount, 4);
  tick(3000 + 10000);
  await answer("Ann", r2, letters("JayZ"), true);
  await answer("Ben", r2, letters("JayZ"), true);
  await answer("Cat", r2, letters("JayX"), true);
  // Host ends the round early instead of waiting
  assert.equal((await host("end-round")).status, 200);
  tick(2100);
  const b2 = (await state("Ben")).json.results;
  assert.equal(b2.result, "correct");
  assert.equal(b2.points, 700);
  const c2 = (await state("Cat")).json.results;
  assert.equal(c2.result, "close", "short names get partial credit too");
  assert.equal(c2.points, 525, "3 of 4 letters right = 700 × 3/4");

  // Host accepts Cat's round-2 answer (e.g. a disputed spelling) — then undoes it
  let ov = await call(R.overview, "/api/admin/overview", undefined, true);
  const catAnswer = ov.json.answers.find((a: { playerName: string }) => a.playerName === "Cat");
  await host("accept", { answerId: catAnswer.id });
  assert.equal((await state("Cat")).json.results.points, 700);
  await host("accept", { answerId: catAnswer.id });
  assert.equal((await state("Cat")).json.results.points, 525);

  // --- final: Ann and Ben are tied on every tie-break → shared 1st, sudden death
  assert.equal((await host("final")).status, 200);
  ov = await call(R.overview, "/api/admin/overview", undefined, true);
  assert.equal(ov.json.phase, "final");
  assert.deepEqual(ov.json.tiedForFirst.map((p: { name: string }) => p.name).sort(), ["Ann", "Ben"]);
  assert.equal(ov.json.leaderboard[0].points, 1640);

  assert.equal((await host("sudden-death")).status, 200);
  const sd = (await state("Ann")).json.round;
  assert.equal(sd.suddenDeath, true);
  assert.equal((await state("Cat")).json.round.canAnswer, false);
  tick(3000 + 4000);
  const catTry = await answer("Cat", sd.id, letters("Lionel Messi"), true);
  assert.equal(catTry.status, 403, "only tied players answer in sudden death");
  await answer("Ben", sd.id, letters("Lionel Messi"), true);
  tick(1500);
  await answer("Ann", sd.id, letters("Lionel Messi"), true);
  tick(30000);
  await host("final");
  const fin = await call(R.screen, `/api/screen?code=${code}`);
  assert.equal(fin.json.phase, "final");
  assert.deepEqual(fin.json.leaderboard.map((r: { name: string; rank: number; points: number }) => [r.name, r.rank, r.points]), [
    ["Ben", 1, 1640],
    ["Ann", 2, 1640],
    ["Cat", 3, (typoIsHint ? 100 : 90) + 525],
  ]);
  assert.equal((await state("Ben")).json.results.rank, 1);
  const noFaces = await host("start-round");
  assert.equal(noFaces.status, 400);
});

test("players: kick, reset device and rejoin keeps the score", async () => {
  const created = await host("new-game");
  code = created.json.code;
  for (const name of ["Dee", "Eli"]) tokens[name] = (await call(R.join, "/api/join", { code, team, name })).json.token;

  addFace("Kylie Minogue", 3);
  // The earlier game used faces 0–2; a new game starts again from the first face
  assert.equal((await host("start-round")).status, 200);
  let s = await state("Dee");
  const rid = s.json.round.id;
  tick(3000 + 1000);
  await answer("Dee", rid, letters("Leonardo DiCaprio"), true);
  tick(32000);
  assert.equal((await state("Dee")).json.results.points, 970);

  const ov = await call(R.overview, "/api/admin/overview", undefined, true);
  const dee = ov.json.players.find((p: { name: string }) => p.name === "Dee");
  const eli = ov.json.players.find((p: { name: string }) => p.name === "Eli");

  // Dee's phone dies: host resets her device, she rejoins from a new phone with the same name
  await host("reset-device", { playerId: dee.id });
  const rejoin = await call(R.join, "/api/join", { code, team, name: "dee" });
  assert.equal(rejoin.status, 200);
  assert.notEqual(rejoin.json.token, tokens.Dee);
  const old = await call(R.state, `/api/state?code=${code}&token=${tokens.Dee}`);
  assert.equal(old.json.me, null, "the dead phone's token no longer works");
  tokens.Dee = rejoin.json.token;
  assert.equal((await state("Dee")).json.results.totalPoints, 970);

  // Remove Eli: deleted from everything, his old phone is logged out, and he can join again as a new player
  await host("kick", { playerId: eli.id });
  const scr = await call(R.screen, `/api/screen?code=${code}`);
  assert.deepEqual(scr.json.leaderboard.map((r: { name: string }) => r.name), ["Dee"]);
  assert.equal(scr.json.players.length, 1);
  assert.equal((await call(R.overview, "/api/admin/overview", undefined, true)).json.players.length, 1);
  assert.equal((await state("Eli")).json.me, null, "his phone goes back to the join page");
  assert.ok(!mock.tables.answers.some((a) => a.player_id === eli.id), "his answers are deleted");
  const back = await call(R.join, "/api/join", { code, team, name: "Eli", token: tokens.Eli });
  assert.equal(back.status, 200);
  assert.notEqual(back.json.alreadyJoined, true);
  tokens.Eli = back.json.token;
  assert.equal((await state("Eli")).json.results.totalPoints, 0, "a fresh start");
  await host("kick", { playerId: (await state("Eli")).json.me.id });

  // Rename
  assert.equal((await host("rename", { playerId: dee.id, name: "Dee Dee" })).status, 200);
  assert.equal((await state("Dee")).json.me.name, "Dee Dee");
  s = await state("Dee");
  assert.equal(s.json.phase, "results");
});

test("teams: join with a team QR code, team leaderboard uses averages", async () => {
  // Making teams needs the host password
  assert.equal((await call(R.teams.POST, "/api/admin/teams", { name: "Kitchen" })).status, 401);
  for (const name of ["Kitchen", "Front Desk"]) {
    assert.equal((await call(R.teams.POST, "/api/admin/teams", { name }, true)).status, 200);
  }
  assert.equal((await call(R.teams.POST, "/api/admin/teams", { name: " kitchen " }, true)).status, 400, "no duplicate team names");
  const list = (await call(R.teams.GET, "/api/admin/teams", undefined, true)).json.teams as { name: string; code: string }[];
  const kitchen = list.find((t) => t.name === "Kitchen")!.code;
  const desk = list.find((t) => t.name === "Front Desk")!.code;
  assert.match(kitchen, /^[A-Z]{6}$/);
  assert.equal(((await (await R.publicTeams()).json()).teams as unknown[]).length, 3);

  // Team QR codes outlive games: they join whatever game is running
  code = (await host("new-game")).json.code;
  const noTeam = await call(R.join, "/api/join", { name: "Gus" });
  assert.equal(noTeam.status, 400, "players must pick a team");
  const badTeam = await call(R.join, "/api/join", { team: "NOPE", name: "Gus" });
  assert.equal(badTeam.status, 404);
  for (const [name, team] of [["Gus", kitchen], ["Hal", kitchen], ["Ivy", desk]]) {
    const r = await call(R.join, "/api/join", { team, name });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.code, code);
    tokens[name] = r.json.token;
  }
  assert.equal((await state("Gus")).json.me.team, "Kitchen");
  // One player per phone: Gus's phone scanning the other team's QR with a new name gets Gus back
  const twice = await call(R.join, "/api/join", { team: desk, name: "Gus Again", token: tokens.Gus });
  assert.equal(twice.status, 200);
  assert.equal(twice.json.alreadyJoined, true);
  assert.equal(twice.json.name, "Gus");
  assert.equal(twice.json.team, "Kitchen");
  assert.equal(twice.json.token, tokens.Gus);
  const lobby = await call(R.screen, "/api/screen");
  assert.deepEqual(lobby.json.teams, ["Elves", "Kitchen", "Front Desk"]);
  assert.deepEqual(lobby.json.players.map((p: { team: string }) => p.team), ["Kitchen", "Kitchen", "Front Desk"]);

  // Jo joins Front Desk but never answers: left out of Front Desk's average
  tokens.Jo = (await call(R.join, "/api/join", { team: desk, name: "Jo" })).json.token;

  // One round: Gus and Ivy answer at the same moment, Hal answers wrong (counts, 0 points), Jo sits it out
  await host("start-round");
  const rid = (await state("Gus")).json.round.id;
  tick(3000 + 1000);
  await answer("Gus", rid, letters("Leonardo DiCaprio"), true);
  await answer("Ivy", rid, letters("Leonardo DiCaprio"), true);
  await answer("Hal", rid, letters("ZZZZZZZZ ZZZZZZZZ"), true);
  tick(32000);
  const scr = (await call(R.screen, "/api/screen")).json;
  assert.equal(scr.leaderboard[0].team !== null, true);
  const teamBoard = scr.teamBoard.map((t: { name: string; members: number; score: number; rank: number }) => [t.name, t.members, t.score, t.rank]);
  // Kitchen: (970 + 1 for trying) ÷ 2 who answered = 485.5. Front Desk: 970 ÷ 1 who answered (Jo did not) = 970.
  assert.deepEqual(teamBoard, [
    ["Front Desk", 2, 970, 1],
    ["Kitchen", 2, 485.5, 2],
  ]);
  // A team with players in the game cannot be deleted (players must always have a team)
  const kitchenId = (await call(R.teams.GET, "/api/admin/teams", undefined, true)).json.teams.find((t: { name: string }) => t.name === "Kitchen").id;
  const del = await R.teams.DELETE(new Request(`http://test/api/admin/teams?id=${kitchenId}`, { method: "DELETE", headers: { "x-host-password": "pw" } }));
  assert.equal(del.status, 400);

  const gus = (await state("Gus")).json.results;
  assert.equal(gus.teamRank, 2);
  assert.equal(gus.teamCount, 2);
});

test("leaderboard cache: phones share one calculation, Accept and new players show at once", async () => {
  // Count how often the answers table is read.
  const from = mock.client.from;
  let answerReads = 0;
  mock.client.from = (t: string) => {
    if (t === "answers") answerReads++;
    return from(t);
  };
  try {
    tick(5000); // let any earlier cached board expire
    answerReads = 0;
    for (const name of ["Gus", "Hal", "Ivy", "Jo"]) await state(name);
    const firstWave = answerReads;
    answerReads = 0;
    for (const name of ["Gus", "Hal", "Ivy", "Jo"]) await state(name);
    // Each phone still reads its own answer (1 read each); the leaderboard itself is not read again.
    assert.equal(answerReads, 4, `second wave read answers ${answerReads} times (first wave: ${firstWave})`);

    // Accept shows on the leaderboard straight away (the cache is cleared)
    const ov = (await call(R.overview, "/api/admin/overview", undefined, true)).json;
    const hal = ov.answers.find((a: { playerName: string }) => a.playerName === "Hal");
    assert.equal((await state("Hal")).json.results.totalPoints, 1, "a fully wrong answer gets 1 point for trying");
    await host("accept", { answerId: hal.id });
    assert.ok((await state("Hal")).json.results.totalPoints > 0, "accepted answer counts at once");
    await host("accept", { answerId: hal.id });
    assert.equal((await state("Hal")).json.results.totalPoints, 1);

    // A new player shows on the board at once (players are part of the cache key)
    tokens.Kim = (await call(R.join, "/api/join", { team: (await call(R.teams.GET, "/api/admin/teams", undefined, true)).json.teams[0].code, name: "Kim" })).json.token;
    const scr = (await call(R.screen, "/api/screen")).json;
    assert.ok(scr.leaderboard.some((r: { name: string }) => r.name === "Kim"));
  } finally {
    mock.client.from = from;
  }
});

test("scoring: phones arriving together when a round ends trigger one scoring write", async () => {
  const teamCode = (await call(R.teams.GET, "/api/admin/teams", undefined, true)).json.teams[0].code;
  code = (await host("new-game")).json.code;
  const names = ["P1", "P2", "P3", "P4", "P5"];
  for (const name of names) tokens[name] = (await call(R.join, "/api/join", { team: teamCode, name })).json.token;
  await host("start-round");
  const rid = (await state("P1")).json.round.id;
  tick(3000 + 2000);
  for (const name of names) await answer(name, rid, letters("Leonardo DiCaprio"), true);

  const from = mock.client.from;
  let scoringWrites = 0;
  mock.client.from = (t: string) => {
    const q = from(t);
    if (t === "answers") {
      const upsert = q.upsert;
      q.upsert = (...args: Parameters<typeof upsert>) => {
        scoringWrites++;
        return upsert(...args);
      };
    }
    return q;
  };
  try {
    tick(30000); // time is up and the grace period is over
    const replies = await Promise.all([...names.map((n) => state(n)), call(R.screen, "/api/screen"), ...names.map((n) => state(n))]);
    assert.equal(scoringWrites, 1, `scored ${scoringWrites} times`);
    for (const r of replies.slice(0, names.length)) assert.equal(r.json.results.result, "correct");
  } finally {
    mock.client.from = from;
  }
});
