// Shapes shared by API routes and pages.
import type { Pattern } from "./name";
import type { LeaderRow, Result, TeamRow } from "./scoring";

export type Crop = { x: number; y: number; w: number; h: number };

/**
 * lobby    – waiting for the first round
 * ready    – round created, 3-2-1 before typing starts
 * typing   – 30 seconds to type
 * closing  – time is up, last answers arriving (2 s)
 * results  – round scored, results visible
 * final    – game over, final leaderboard
 */
export type Phase = "lobby" | "ready" | "typing" | "closing" | "results" | "final";

export type RoundInfo = {
  id: string;
  number: number; // 1-based round number (sudden death rounds show "Sudden death")
  // The total number of rounds is never sent to phones or the big screen: the host can end the game at any round.
  pattern: Pattern;
  letterCount: number;
  startedAt: number;
  endsAt: number;
  hints: Record<number, string>;
  hintAt: number[]; // when each hint wave appears (server time, ms)
  suddenDeath: boolean;
};

export type PlayerState = {
  serverNow: number;
  phase: Phase;
  session: { id: string; code: string; roundSeconds: number } | null;
  me: { id: string; name: string; team: string | null; kicked: boolean } | null;
  round: (RoundInfo & { canAnswer: boolean; eligibleNames: string[] }) | null;
  myAnswer: { letters: string[]; submitted: boolean } | null;
  results: {
    answer: string;
    result: Result | null;
    points: number;
    typedText: string | null;
    rank: number | null;
    totalPoints: number;
    playerCount: number;
    teamRank: number | null;
    teamCount: number;
  } | null;
  error?: string;
};

export type ScreenState = {
  serverNow: number;
  phase: Phase;
  session: { id: string; code: string; roundSeconds: number } | null;
  players: { id: string; name: string; team: string | null }[];
  /** Every team's name, oldest first (the lobby shows teams nobody has joined yet, too). */
  teams: string[];
  round:
    | (RoundInfo & {
        imageUrl: string | null;
        imgW: number;
        imgH: number;
        crop: Crop;
        showFull: boolean;
        answered: number;
        eligibleNames: string[];
      })
    | null;
  results: {
    answer: string;
    answeredCount: number;
    correctCount: number;
    fastest: { name: string; team: string | null; seconds: number; points: number; result: Result }[];
  } | null;
  leaderboard: (LeaderRow & { prevRank: number | null })[];
  teamBoard: (TeamRow & { prevRank: number | null })[];
  error?: string;
};

export type AdminFace = {
  id: string;
  answer: string;
  image_url: string;
  img_w: number;
  img_h: number;
  eyes_crop: Crop;
  show_full_photo: boolean;
  sort_order: number;
};

export type AdminState = {
  serverNow: number;
  phase: Phase;
  session: {
    id: string;
    code: string;
    roundSeconds: number;
    closeRule: boolean;
    roundIndex: number;
  } | null;
  faces: AdminFace[];
  usedFaceIds: string[];
  nextFace: { id: string; answer: string } | null;
  players: { id: string; name: string; team: string | null; kicked: boolean; hasDevice: boolean }[];
  round: { id: string; answer: string; suddenDeath: boolean; endsAt: number; startedAt: number } | null;
  answers: {
    id: string;
    playerName: string;
    team: string | null;
    typedText: string;
    result: Result | null;
    points: number;
    accepted: boolean;
    secondsLeft: number | null;
  }[];
  leaderboard: LeaderRow[];
  teamBoard: TeamRow[];
  teamCount: number; // teams made in /qr-generator (players cannot join until there is one)
  tiedForFirst: { id: string; name: string }[];
};

export type TeamInfo = { id: string; name: string; code: string };
