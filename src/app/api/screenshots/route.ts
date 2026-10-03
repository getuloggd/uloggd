import {
  scheduleMediaCleanup,
  rollbackMedia,
} from "@/server/media/media-cleanup";
import {
  processUserImage,
  IMAGE_MIME_TYPES,
  MAX_IMAGE_INPUT_BYTES,
  type ProcessedUserImage,
} from "@/server/media/user-image";
import { uploadImage } from "@/integrations/square/square-blob";
import { createClient } from "@/integrations/supabase/server";
import { createAdminClient } from "@/integrations/supabase/admin";
import { VISIBILITIES } from "@/server/api/enums";
import { isCommentScope } from "@/features/privacy/comment-scope";
import type { Visibility } from "@/features/privacy/visibility";
import { ImageProcessingBusyError } from "@/server/media/image-processing";
import { sameOrigin } from "@/server/api/same-origin";
import { classifyPublishedImage } from "@/server/media/server-image-screening";
import { contentKey } from "@/shared/utils/public-id";

export const runtime = "nodejs";

const acceptedTypes = IMAGE_MIME_TYPES;
const maxInputBytes = MAX_IMAGE_INPUT_BYTES;
const maxDescription = 2200;

export async function POST(request: Request) {
  if (!sameOrigin(request))
    return Response.json({ error: "invalid_origin" }, { status: 403 });

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });

  const input = await request.formData();
  const image = input.get("image");
  // A screenshot draft already holds its processed, screened image. Publishing
  // one sends the draft's id instead of the file and the stored image is used
  // as it is; a new file sent alongside still wins, for a draft whose picture
  // was swapped at the last moment.
  const draftKey = contentKey(String(input.get("draft") ?? ""));
  const fromDraft =
    draftKey && !(image instanceof File)
      ? (
          await supabase
            .from("drafts")
            .select(
              "id,kind,image_url,image_width,image_height,image_sensitive_detected",
            )
            .eq(draftKey[0], draftKey[1])
            .maybeSingle()
        ).data
      : null;
  if (
    draftKey &&
    !(image instanceof File) &&
    (!fromDraft?.image_url || fromDraft.kind !== "screenshot")
  )
    return Response.json({ error: "invalid_input" }, { status: 400 });
  const gameId = Number(input.get("gameId"));
  const gameSlug = String(input.get("gameSlug") ?? "").trim();
  const description = String(input.get("description") ?? "").trim();
  const visibility = String(input.get("visibility") ?? "PUBLIC");
  const spoilers = input.get("spoilers") === "true";
  const authorSensitive = input.get("sensitive") === "true";
  const browserDetected = input.get("sensitiveAuto") === "true";
  const commentsScope = String(input.get("commentsScope") ?? "EVERYONE");

  if (
    (!fromDraft &&
      (!(image instanceof File) ||
        !acceptedTypes.has(image.type) ||
        image.size <= 0 ||
        image.size > maxInputBytes)) ||
    !Number.isSafeInteger(gameId) ||
    gameId <= 0 ||
    !/^[a-z0-9-]{1,80}$/.test(gameSlug) ||
    description.length > maxDescription ||
    !VISIBILITIES.includes(visibility as Visibility) ||
    !isCommentScope(commentsScope)
  ) {
    return Response.json({ error: "invalid_input" }, { status: 400 });
  }

  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count, error: countError } = await supabase
    .from("screenshots")
    .select("id", { count: "exact", head: true })
    .eq("profile_id", user.id)
    .gte("created_at", oneHourAgo);
  if (countError) {
    console.error("[screenshots] rate-limit query failed", countError);
    return Response.json({ error: "service_unavailable" }, { status: 503 });
  }
  if ((count ?? 0) >= 20)
    return Response.json({ error: "rate_limited" }, { status: 429 });

  let width: number;
  let height: number;
  let serverDetected: boolean;
  let uploaded: { key: string };
  if (fromDraft?.image_url) {
    // Processed, screened and stored when the draft was saved.
    width = Number(fromDraft.image_width);
    height = Number(fromDraft.image_height);
    serverDetected = Boolean(fromDraft.image_sensitive_detected);
    uploaded = { key: fromDraft.image_url };
  } else {
    if (!(image instanceof File))
      return Response.json({ error: "invalid_input" }, { status: 400 });
    let optimized: ProcessedUserImage;
    try {
      optimized = await processUserImage(
        Buffer.from(await image.arrayBuffer()),
        "screenshot",
        image.type,
      );
    } catch {
      return Response.json({ error: "invalid_image" }, { status: 400 });
    }
    ({ width, height } = optimized);
    try {
      serverDetected = (await classifyPublishedImage(optimized.buffer))
        .sensitive;
    } catch (error) {
      if (error instanceof ImageProcessingBusyError)
        return Response.json({ error: "busy" }, { status: 503 });
      return Response.json({ error: "screening_unavailable" }, { status: 503 });
    }
    try {
      uploaded = await uploadImage(optimized, user.id, "screenshot");
    } catch {
      return Response.json({ error: "upload_failed" }, { status: 502 });
    }
  }

  const id = crypto.randomUUID();

  const { data: screenshot, error: insertError } = await createAdminClient()
    .from("screenshots")
    .insert({
      id,
      profile_id: user.id,
      igdb_id: gameId,
      game_slug: gameSlug,
      image_url: uploaded.key,
      remote_id: null,
      description: description || null,
      contains_spoilers: spoilers,
      sensitive: authorSensitive || browserDetected || serverDetected,
      sensitive_detected: browserDetected || serverDetected,
      visibility,
      comments_scope: commentsScope,
      width,
      height,
    })
    .select("public_id")
    .single();

  if (insertError || !screenshot) {
    console.error("[screenshots] database insert failed", insertError);
    // A draft's image stays with the draft; only a fresh upload is undone.
    if (!fromDraft) await rollbackMedia(uploaded.key, user.id);
    return Response.json({ error: "publish_failed" }, { status: 500 });
  }
  // Published, so the draft is done. The image is the screenshot's now, and
  // the deletion queue keeps anything a screenshot still points at.
  if (fromDraft) {
    await supabase.from("drafts").delete().eq("id", fromDraft.id);
    scheduleMediaCleanup();
  }
  return Response.json({ id: screenshot.public_id }, { status: 201 });
}

export async function DELETE(request: Request) {
  if (!sameOrigin(request))
    return Response.json({ error: "invalid_origin" }, { status: 403 });
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  const id = new URL(request.url).searchParams.get("id");
  if (!id || !/^[0-9a-f-]{36}$/i.test(id))
    return Response.json({ error: "invalid_input" }, { status: 400 });
  const { data: shot } = await supabase
    .from("screenshots")
    .select("id,profile_id,image_url")
    .eq("id", id)
    .maybeSingle();
  if (!shot || shot.profile_id !== user.id)
    return Response.json({ error: "not_found" }, { status: 404 });
  const { error: deleteError } = await supabase
    .from("screenshots")
    .delete()
    .eq("id", id)
    .eq("profile_id", user.id);
  if (deleteError)
    return Response.json({ error: "delete_failed" }, { status: 500 });
  scheduleMediaCleanup();
  return new Response(null, { status: 204 });
}
