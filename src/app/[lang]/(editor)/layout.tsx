import { notFound } from "next/navigation";
import { hasLocale } from "@/shared/i18n/dictionaries";

/**
 * The frame of a full-screen editor: Profile Studio, outside the site's
 * shell, the way the developer docs and portal are. No sidebar, header,
 * footer, floating create button or play-session bar; the editor's own top
 * bar is the only chrome, and leaving the editor is what brings the site's
 * shell back.
 *
 * The frame is exactly the window: the editor's panels and canvas scroll
 * inside it, so the page itself never does. It reaches the window's edges,
 * so it goes without the scrollbar gutter the site keeps. While the cookie
 * notice is up it lifts the editor above it (`--bottom-notice` is the room
 * the notice takes), so the notice never sits on the editor's bottom toolbar
 * or the end of its panels.
 */
export default async function EditorLayout({
  children,
  params,
}: LayoutProps<"/[lang]">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return (
    <div className="flex h-dvh min-h-0 flex-col overflow-y-auto bg-page pb-[var(--bottom-notice,0px)] [html:has(&)]:[scrollbar-gutter:auto]">
      {children}
    </div>
  );
}
