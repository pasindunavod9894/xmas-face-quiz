// GET /api/admin/overview — everything the host page shows. Needs the x-host-password header.
import { adminState } from "@/lib/game";
import { handle, json, requireHost } from "@/lib/http";

export const GET = handle(async (req: Request) => {
  const denied = requireHost(req);
  if (denied) return denied;
  return json(await adminState());
});
