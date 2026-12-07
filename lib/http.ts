import { timingSafeEqual } from "node:crypto";

export function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export function fail(message: string, status = 400, extra: Record<string, unknown> = {}) {
  return json({ error: message, ...extra }, status);
}

/** Wrap a handler so unexpected errors become a JSON 500 instead of an HTML page. */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      console.error(e);
      return fail(e instanceof Error ? e.message : "Something went wrong", 500);
    }
  };
}

/** Host password check for /api/admin/*. Returns an error Response, or null when allowed. */
export function requireHost(req: Request): Response | null {
  const expected = process.env.HOST_PASSWORD;
  if (!expected) return fail("HOST_PASSWORD is not set on the server", 500);
  const given = req.headers.get("x-host-password") ?? "";
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return fail("Wrong host password", 401);
  return null;
}
