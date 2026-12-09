// A tiny in-memory stand-in for the parts of supabase-js this app uses.
// Used by the tests, and by demo mode (npm run demo) to try the game without Supabase.
// Everything is lost when the server restarts.
import { randomUUID } from "node:crypto";

type Row = Record<string, unknown>;
type Res = { data: unknown; error: { message: string; code?: string } | null };

const DEFAULTS: Record<string, () => Row> = {
  faces: () => ({ img_w: 1000, img_h: 1000, eyes_crop: { x: 0.1, y: 0.28, w: 0.8, h: 0.2 }, show_full_photo: false, sort_order: 0 }),
  sessions: () => ({ phase: "lobby", round_index: -1, current_round_id: null, round_started_at: null, round_ends_at: null, round_seconds: 30, close_rule: true, active: true }),
  teams: () => ({}),
  players: () => ({ team_id: null, device_token: null, kicked: false, joined_at: new Date(Date.now()).toISOString() }),
  rounds: () => ({ sudden_death: false, eligible: null, scored_at: null }),
  answers: () => ({ draft: null, final: null, submitted_at: null, ms_left: null, result: null, points: 0, accepted: false }),
};
const UNIQUE: Record<string, string[][]> = {
  sessions: [["join_code"]],
  teams: [["code"], ["name_key"]],
  players: [["session_id", "name_key"]],
  answers: [["round_id", "player_id"]],
};

const clone = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

export function createMockDb() {
  const tables: Record<string, Row[]> = { faces: [], teams: [], sessions: [], players: [], rounds: [], answers: [] };
  let seq = 0;

  function violates(table: string, row: Row, ignore?: Row) {
    for (const cols of UNIQUE[table] ?? []) {
      if (tables[table].some((r) => r !== ignore && cols.every((c) => r[c] === row[c]))) return true;
    }
    return false;
  }

  function query(table: string) {
    let op: "select" | "insert" | "update" | "upsert" | "delete" | null = null;
    let returning = false;
    let mode: "many" | "single" | "maybe" = "many";
    let payload: Row | Row[] | null = null;
    let upsertOpts: { onConflict?: string; ignoreDuplicates?: boolean } = {};
    const filters: ((r: Row) => boolean)[] = [];
    const orders: { col: string; asc: boolean }[] = [];
    let limit = Infinity;

    const run = (): Res => {
      const rows = tables[table];
      const match = () => rows.filter((r) => filters.every((f) => f(r)));
      let out: Row[] = [];
      if (op === "select" || op === null) {
        out = match();
      } else if (op === "insert") {
        for (const p of Array.isArray(payload) ? payload : [payload!]) {
          const row: Row = { id: randomUUID(), created_at: new Date(Date.now() + seq++ / 1000).toISOString(), ...DEFAULTS[table](), ...clone(p) };
          if (violates(table, row)) return { data: null, error: { message: "duplicate key", code: "23505" } };
          rows.push(row);
          out.push(row);
        }
      } else if (op === "upsert") {
        const cols = (upsertOpts.onConflict ?? "id").split(",");
        for (const p of Array.isArray(payload) ? payload : [payload!]) {
          const existing = rows.find((r) => cols.every((c) => r[c] === p[c]));
          if (existing) {
            if (!upsertOpts.ignoreDuplicates) Object.assign(existing, clone(p));
          } else {
            const row: Row = { id: randomUUID(), created_at: new Date().toISOString(), ...DEFAULTS[table](), ...clone(p) };
            rows.push(row);
            out.push(row);
          }
        }
      } else if (op === "update") {
        for (const r of match()) {
          const next = { ...r, ...clone(payload as Row) };
          if (violates(table, next, r)) return { data: null, error: { message: "duplicate key", code: "23505" } };
          Object.assign(r, clone(payload as Row));
          out.push(r);
        }
      } else if (op === "delete") {
        const del = match();
        tables[table] = rows.filter((r) => !del.includes(r));
        out = del;
      }
      for (const o of [...orders].reverse()) {
        out = [...out].sort((a, b) => {
          const x = a[o.col] as string | number;
          const y = b[o.col] as string | number;
          return (x < y ? -1 : x > y ? 1 : 0) * (o.asc ? 1 : -1);
        });
      }
      out = out.slice(0, limit);
      const data = op === "select" || op === null || returning ? clone(out) : null;
      if (mode === "single") return out.length === 1 ? { data: clone(out[0]), error: null } : { data: null, error: { message: "not found" } };
      if (mode === "maybe") return { data: out.length ? clone(out[0]) : null, error: null };
      return { data, error: null };
    };

    const b = {
      select() {
        if (op === null) op = "select";
        else returning = true;
        return b;
      },
      insert(p: Row | Row[]) {
        op = "insert";
        payload = p;
        return b;
      },
      update(p: Row) {
        op = "update";
        payload = p;
        return b;
      },
      upsert(p: Row | Row[], o: { onConflict?: string; ignoreDuplicates?: boolean } = {}) {
        op = "upsert";
        payload = p;
        upsertOpts = o;
        return b;
      },
      delete() {
        op = "delete";
        return b;
      },
      eq(col: string, v: unknown) {
        filters.push((r) => r[col] === v);
        return b;
      },
      in(col: string, vs: unknown[]) {
        filters.push((r) => vs.includes(r[col]));
        return b;
      },
      is(col: string, v: null) {
        filters.push((r) => (r[col] ?? null) === v);
        return b;
      },
      order(col: string, o: { ascending?: boolean } = {}) {
        orders.push({ col, asc: o.ascending !== false });
        return b;
      },
      limit(n: number) {
        limit = n;
        return b;
      },
      single() {
        mode = "single";
        return b;
      },
      maybeSingle() {
        mode = "maybe";
        return b;
      },
      then(resolve: (r: Res) => unknown, reject?: (e: unknown) => unknown) {
        try {
          return Promise.resolve(run()).then(resolve, reject);
        } catch (e) {
          return reject ? reject(e) : Promise.reject(e);
        }
      },
    };
    return b;
  }

  const files = new Map<string, { body: Buffer; type: string }>();
  const client = {
    from: (t: string) => query(t),
    storage: {
      from: () => ({
        upload: async (path: string, body: ArrayBuffer, o: { contentType?: string } = {}) => {
          files.set(path, { body: Buffer.from(body), type: o.contentType ?? "image/jpeg" });
          return { data: {}, error: null };
        },
        getPublicUrl: (path: string) => ({ data: { publicUrl: `/api/demo-image?path=${encodeURIComponent(path)}` } }),
        remove: async (paths: string[]) => {
          paths.forEach((p) => files.delete(p));
          return { data: {}, error: null };
        },
      }),
    },
  };
  return { client, tables, files };
}
