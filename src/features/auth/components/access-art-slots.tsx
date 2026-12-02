import { getAccessArt } from "@/features/auth/server/access-art";
import type { UiLang } from "@/shared/i18n/ui-text";
import { AccessArtFill, AccessBackdrop, AccessPanel } from "./access-frame";

/**
 * The frame's pictured parts, each reading the game once the catalogue has
 * answered (one game per request, `getAccessArt`). Each goes behind a
 * Suspense boundary whose fallback is the same part without a picture, so
 * nothing waits for the catalogue. Apart from `access-frame.tsx`, which
 * draws them and has no server reads of its own.
 */

/** The page behind the card, once the catalogue has answered. */
export async function AccessBackdropArt() {
  return <AccessBackdrop art={await getAccessArt()} />;
}

/** The panel, once the catalogue has answered. */
export async function AccessPanelArt({ lang }: { lang: UiLang }) {
  return <AccessPanel art={await getAccessArt()} lang={lang} />;
}

/** The welcome dialog's background, still, once the catalogue has answered. */
export async function WelcomeArt() {
  return <AccessArtFill art={await getAccessArt()} still />;
}
