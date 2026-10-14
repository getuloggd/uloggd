import { notFound } from "next/navigation";
import { PlayerDocumentGuard } from "@/features/arcade/components/player/player-document-guard";
import { hasLocale } from "@/shared/i18n/dictionaries";

/**
 * The frame of an Arcade player page (`arcade.md` 4.1): the live player, a
 * reviewer's play and an owner's test. Like Profile Studio's, it is outside
 * the site's shell: no sidebar, header, footer or floating create button,
 * and no `next/link` anywhere inside, because each player document carries a
 * `frame-src` built for one game and is entered and left only by full loads.
 * `PlayerDocumentGuard` turns any same-origin link the root layout still
 * draws (the cookie notice, the context menu) into one.
 *
 * The frame is exactly the window and reaches its edges, so it goes without
 * the scrollbar gutter the site keeps; while the cookie notice is up it lifts
 * the player above it (`--bottom-notice`), so the notice never covers the
 * game's lower edge.
 */
export default async function PlayerLayout({
  children,
  params,
}: LayoutProps<"/[lang]">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return (
    <div className="flex h-dvh min-h-0 flex-col overflow-hidden bg-page pb-[var(--bottom-notice,0px)] [html:has(&)]:[scrollbar-gutter:auto]">
      <PlayerDocumentGuard />
      {children}
    </div>
  );
}
