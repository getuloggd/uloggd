import { VideoOff } from "lucide-react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import type { VideoFailure } from "./video-player-model";

/**
 * What a clip that cannot be played says in its player's place: no longer
 * available (with the clip page's mark), or not playable in this browser,
 * since the clip is there (`clipFailure` tells the two apart). Over the
 * whole of its frame, in the page's colours. A plain component, so a server
 * page and the browser draw the same one.
 */
export function ClipFailed({ why, lang }: { why: VideoFailure; lang: UiLang }) {
  return (
    <div
      className="absolute inset-0 grid place-content-center justify-items-center gap-2 p-6 text-center text-12 text-muted"
      data-clip-failed={why}
    >
      {why === "gone" && <VideoOff size={22} aria-hidden />}
      <p className="m-0 max-w-80">
        {why === "gone"
          ? tri(
              lang,
              "Este clip não está mais disponível.",
              "This clip is no longer available.",
              "Este clip ya no está disponible.",
            )
          : tri(
              lang,
              "Este navegador não consegue tocar este clip. Tente em outro navegador ou atualize este.",
              "This browser cannot play this clip. Try another browser, or update this one.",
              "Este navegador no puede reproducir este clip. Prueba otro navegador o actualiza este.",
            )}
      </p>
    </div>
  );
}
