import { z } from "zod";
import { backloggdAvatarProxyPath } from "@/integrations/backloggd//avatar";
import { backloggdImportMetadata } from "@/integrations/backloggd//metadata";
import {
  BackloggdImportError,
  collectAndValidateBackloggdGames,
} from "@/features/imports/server/backloggd-import";
import { normalizeBackloggdUsername } from "@/integrations/backloggd//parser";
import { getAuthUser } from "@/server/auth/session";
import {
  reserveBackloggdImport,
  existingImportedGameIds,
  updateBackloggdImport,
} from "@/features/imports/server/import-records";
import { sameOrigin } from "@/server/api/same-origin";
import { staleViewer } from "@/server/api/stale-viewer";

export const runtime = "nodejs";

const inputSchema = z.object({ profile: z.string().trim().min(1).max(200) });

async function readInput(request: Request) {
  const length = Number(request.headers.get("content-length"));
  if (Number.isFinite(length) && length > 4_096) return null;
  const text = await request.text();
  if (text.length > 4_096) return null;
  try {
    return inputSchema.safeParse(JSON.parse(text));
  } catch {
    return null;
  }
}

function errorStatus(error: BackloggdImportError) {
  if (error.code === "profile_not_found") return 404;
  if (error.code === "profile_private") return 403;
  if (error.code === "source_too_large") return 413;
  if (error.code === "source_timeout") return 504;
  if (
    error.code === "partner_access_required" ||
    error.code === "partner_configuration_invalid"
  )
    return 503;
  return 502;
}

function failedImportResponse(
  error: string,
  status: number,
  reference: string,
) {
  return Response.json(
    { error, reference },
    {
      status,
      headers: {
        "Cache-Control": "private, no-store",
        "X-Import-Reference": reference,
      },
    },
  );
}

export async function POST(request: Request) {
  if (!sameOrigin(request))
    return Response.json({ error: "invalid_origin" }, { status: 403 });
  const parsed = await readInput(request);
  if (!parsed?.success)
    return Response.json({ error: "invalid_profile" }, { status: 400 });
  const username = normalizeBackloggdUsername(parsed.data.profile);
  if (!username)
    return Response.json({ error: "invalid_profile" }, { status: 400 });

  const user = await getAuthUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  const stale = staleViewer(request, user.id);
  if (stale) return stale;

  const now = Date.now();
  const importId = crypto.randomUUID();
  const { data: reserved, error: reserveError } = await reserveBackloggdImport(
    user,
    importId,
    username,
    now,
  );
  if (reserveError)
    return Response.json({ error: "service_unavailable" }, { status: 503 });
  if (!reserved)
    return Response.json(
      { error: "rate_limited" },
      { status: 429, headers: { "Retry-After": "600" } },
    );
  const startedAt = Date.now();
  try {
    const result = await collectAndValidateBackloggdGames(username);
    const sourceOrder = new Map(
      result.sourceGames.map((game, index) => [game.slug, index]),
    );
    const validated = [...result.validatedGames].sort(
      (a, b) =>
        (sourceOrder.get(a.slug) ?? Number.MAX_SAFE_INTEGER) -
        (sourceOrder.get(b.slug) ?? Number.MAX_SAFE_INTEGER),
    );
    const existing = await existingImportedGameIds(
      user,
      validated.map((game) => game.id),
    );
    const expiresAt = new Date(now + 30 * 60 * 1_000).toISOString();
    const sourceBySlug = new Map(
      result.sourceGames.map((game) => [game.slug, game]),
    );
    const metadataBySlug = new Map(
      validated.map((game) => [
        game.slug,
        backloggdImportMetadata(sourceBySlug.get(game.slug)!),
      ]),
    );
    const items = validated.map((game) => {
      const metadata = metadataBySlug.get(game.slug)!;
      return {
        igdb_id: game.id,
        game_slug: game.slug,
        status: metadata.status,
        playing: metadata.playing,
        backlog: metadata.backlog,
        wishlist: metadata.wishlist,
        quick_rating: metadata.quickRating,
      };
    });
    const { error: updateError } = await updateBackloggdImport(user, importId, {
      status: "PREVIEWED",
      sourceCount: result.sourceGames.length,
      validatedCount: validated.length,
      items,
      errorCode: null,
      expiresAt,
    });
    if (updateError) throw updateError;

    const games = validated.slice(0, 48).map((game) => {
      const metadata = metadataBySlug.get(game.slug)!;
      return {
        id: game.id,
        name: game.name,
        slug: game.slug,
        coverUrl: game.coverUrl,
        releaseYear: game.releaseYear,
        alreadySaved: existing.has(game.id),
        status: metadata.status,
        playing: metadata.playing,
        backlog: metadata.backlog,
        wishlist: metadata.wishlist,
        personalRating: metadata.quickRating,
      };
    });
    const newGames = validated.filter((game) => !existing.has(game.id));
    const readyRatedCount = newGames.filter(
      (game) => (metadataBySlug.get(game.slug)?.quickRating ?? null) !== null,
    ).length;
    return Response.json(
      {
        importId,
        sourceUsername: username,
        sourceDisplayName: result.sourceDisplayName,
        sourceAvatarUrl: backloggdAvatarProxyPath(result.sourceAvatarUrl),
        sourcePageCount: result.sourcePageCount,
        discoveredCount: result.sourceGames.length,
        validatedCount: validated.length,
        existingCount: existing.size,
        readyCount: validated.length - existing.size,
        readyRatedCount,
        skippedCount: result.unmatchedGames.length,
        games,
        previewedCount: games.length,
        expiresAt,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    const code =
      error instanceof BackloggdImportError
        ? error.code
        : "catalog_unavailable";
    const { error: failureUpdateError } = await updateBackloggdImport(
      user,
      importId,
      { status: "FAILED", errorCode: code, items: [] },
    );
    const diagnostic = {
      importId,
      code,
      sourceUsername: username,
      host: new URL(request.url).host,
      vercelRequestId: request.headers.get("x-vercel-id"),
      stage:
        error instanceof BackloggdImportError
          ? (error.context?.stage ?? null)
          : "catalog_validation",
      upstreamStatus:
        error instanceof BackloggdImportError
          ? (error.context?.upstreamStatus ?? null)
          : null,
      durationMs: Date.now() - startedAt,
      failurePersisted: !failureUpdateError,
    };
    if (error instanceof BackloggdImportError)
      console.warn("[backloggd-import] preview rejected", diagnostic);
    else console.error("[backloggd-import] preview failed", diagnostic, error);
    return failedImportResponse(
      code,
      error instanceof BackloggdImportError ? errorStatus(error) : 502,
      importId,
    );
  }
}
