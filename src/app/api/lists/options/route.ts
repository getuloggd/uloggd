import { getAuthUser } from "@/server/auth/session";
import { readOwnerListOptions } from "@/features/lists/server/list-options";
import { settleDatabase } from "@/server/db/settle-database";

/** Lightweight owner-only choices for contextual add-to-list dialogs. */
export async function GET(request: Request) {
  const user = await getAuthUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });

  const gameId = Number(new URL(request.url).searchParams.get("gameId"));
  if (!Number.isSafeInteger(gameId) || gameId <= 0)
    return Response.json({ error: "invalid_game" }, { status: 400 });

  const { data: lists, error } = await settleDatabase(
    readOwnerListOptions(user, gameId),
  );
  if (error)
    return Response.json({ error: "service_unavailable" }, { status: 503 });
  return Response.json(
    { lists },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
