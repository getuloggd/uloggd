"use client";

import { Camera, LoaderCircle } from "lucide-react";
import { useRef, useState } from "react";
import { api, settle } from "@/shared/api/api-client";
import { viewerFetch } from "@/shared/api/viewer-fetch";
import { prepareImageUpload } from "@/features/media/prepare-image-upload";
import type { OpenSession, PlayEvent } from "@/features/play/play-session";
import { requestMineralCheck } from "@/features/wallet/mineral-check";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * A shot taken during a session, in one press. A picture only: a clip is
 * trimmed and compressed in the gallery's own form, which is no place to be
 * in the middle of playing.
 *
 * The picture is a real uloggd shot: its own page, its own visibility,
 * spoiler and sensitive marks, likes, comments and moderation. There is no
 * second place images live. The playlog only points at it, through a SHOT
 * event, which is why this is a file picker and not an editor: everything the
 * gallery's form asks can still be answered afterwards on the shot's own
 * page, and asking here would be a form in the middle of playing.
 *
 * The visibility it starts at is the session's, because somebody who opened a
 * private session does not expect its pictures to be public.
 */
export function PlaySessionShot({
  session,
  lang,
  onAdded,
  onFailed,
}: {
  session: OpenSession;
  lang: UiLang;
  onAdded: (event: PlayEvent) => void;
  onFailed?: (message: string) => void;
}) {
  const input = useRef<HTMLInputElement | null>(null);
  const [pending, setPending] = useState(false);

  async function send(file: File) {
    if (pending) return;
    setPending(true);
    const fail = () =>
      onFailed?.(
        tri(
          lang,
          "Não deu para enviar o shot.",
          "The shot could not be sent.",
          "No se pudo enviar el shot.",
        ),
      );
    try {
      const body = new FormData();
      body.set(
        "image",
        await prepareImageUpload(file, { name: "screenshot.webp" }),
      );
      body.set("gameId", String(session.igdb_id));
      body.set("gameSlug", session.game_slug);
      body.set("description", "");
      body.set("visibility", session.visibility);
      body.set("spoilers", "false");
      body.set("sensitive", "false");
      body.set("sensitiveAuto", "false");
      body.set("commentsScope", "EVERYONE");
      const response = await viewerFetch("/api/screenshots", {
        method: "POST",
        body,
      });
      const payload = (await response.json()) as { id?: string };
      if (!response.ok || !payload.id) throw new Error("upload");

      const { data, error } = await settle(
        api.post<{ data: PlayEvent }>(
          `/journal/sessions/${session.id}/events`,
          { kind: "SHOT", screenshot_public_id: payload.id },
        ),
      );
      if (error || !data) throw new Error("event");
      requestMineralCheck();
      onAdded(data);
    } catch {
      fail();
    } finally {
      setPending(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={pending}
        aria-label={tri(
          lang,
          "Shot desta sessão",
          "Shot of this session",
          "Shot de esta sesión",
        )}
      >
        {pending ? (
          <LoaderCircle size={13} className="spin" aria-hidden />
        ) : (
          <Camera size={13} aria-hidden />
        )}
      </button>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        onChange={(change) => {
          const file = change.target.files?.[0];
          if (file) void send(file);
        }}
      />
    </>
  );
}
