import "@/styles/globals.css";
import type { Metadata } from "next";
import { NotFoundView } from "@/components/shared/not-found-view";
import { fontVariables } from "@/shared/constants/fonts";
import { themeBootstrapScript } from "@/features/settings/theme";

/**
 * The 404 for a URL that matches no route at all.
 *
 * The site's layout lives under `[lang]`, so there is no layout above it to
 * draw a 404 in. The proxy covers the common case by rewriting an unknown first
 * segment to `/[lang]/not-found`, but it only checks the first segment: a dead
 * address under a real one, `/pt-BR/game/zelda/typo` or `/pt-BR/u/name/nothing`,
 * matched no page and got Next's own fallback, unstyled black text on white in
 * the middle of an otherwise dark site. This is the convention Next provides
 * for exactly this layout shape, and it has to bring its own document, styles,
 * fonts and theme because nothing above it will.
 */
export const metadata: Metadata = {
  title: "404",
  robots: { index: false, follow: false },
};

export default function GlobalNotFound() {
  return (
    <html lang="pt-BR" className={fontVariables} suppressHydrationWarning>
      <head>
        <script
          id="uloggd-theme-bootstrap"
          dangerouslySetInnerHTML={{ __html: themeBootstrapScript }}
        />
      </head>
      <body>
        {/* No sidebar here to sit beside, so the screen takes a column of its
            own in the middle of the window (its words and the search, 560px,
            with the screen's 24px either side); left in the window's whole
            width it was pinned to the left edge with the rest empty. */}
        <div className="mx-auto w-full max-w-152">
          <NotFoundView />
        </div>
      </body>
    </html>
  );
}
