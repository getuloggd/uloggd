import type { NextRequest } from "next/server";
import { getAuthUser } from "@/server/auth/session";
import { asOwner } from "@/server/api/owner";
import { sameOrigin } from "@/server/api/same-origin";
import { staleViewer } from "@/server/api/stale-viewer";
import { settleDatabase } from "@/server/db/settle-database";

// Records a view. The client posts here on the game/profile/list pages; auth
// comes from the request cookies (server-side), so the RPC always runs as the
// signed-in viewer, no dependence on the browser session being warm yet.
export async function POST(request: NextRequest) {
  if (!sameOrigin(request))
    return Response.json({ ok: false }, { status: 403 });
  let body: {
    type?: "game" | "profile" | "list";
    gameIgdbId?: number;
    gameSlug?: string;
    profileId?: string;
    listId?: string;
  };
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false }, { status: 400 });
  }
  if (body.type !== "game" && body.type !== "profile" && body.type !== "list") {
    return Response.json({ ok: false }, { status: 400 });
  }

  const user = await getAuthUser();
  // Nobody signed in records a view as nobody; a tab still showing another
  // account than the active one does not record it for the active one.
  const stale = user ? staleViewer(request, user.id) : null;
  if (stale) return stale;
  const { error } = await settleDatabase(
    asOwner(
      user?.id ?? null,
      (client) =>
        client.query(
          "select public.record_content_view(p_type=>$1,p_game_igdb_id=>$2,p_game_slug=>$3,p_profile_id=>$4::uuid,p_list_id=>$5::uuid)",
          [
            body.type,
            body.gameIgdbId ?? null,
            body.gameSlug ?? null,
            body.profileId ?? null,
            body.listId ?? null,
          ],
        ),
      user?.mfaVerified,
    ),
  );
  if (error) {
    console.error("record_content_view failed", error);
    return Response.json({ ok: false }, { status: 500 });
  }
  return Response.json({ ok: true });
}
