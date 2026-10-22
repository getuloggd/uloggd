import { notFound } from "next/navigation";
import { Suspense } from "react";
import {
  AccessBackdrop,
  AccessPanel,
} from "@/features/auth/components/access-frame";
import {
  AccessBackdropArt,
  AccessPanelArt,
} from "@/features/auth/components/access-art-slots";
import {
  accessCardClass,
  accessColumnClass,
  accessFormWidthClass,
  accessPageClass,
} from "@/features/auth/components/auth-ui";
import { hasLocale } from "@/shared/i18n/dictionaries";

/**
 * The frame of the sign-in pages: signing in (with creating an account and
 * a forgotten password), setting a new password, the second factor and
 * choosing a username. Outside the site's shell, by the owner's decision of
 * 2026-10-21 ("literalmente só ele", as Bluesky does): no sidebar, header,
 * footer, floating create button or play-session bar, only one card over
 * its picture, blurred. The way out is the card's own: "Voltar ao site" on
 * the pages a visitor may leave (`AccessExitLink`), "Sair" on the ones an
 * account must finish.
 *
 * The frame is drawn here rather than by each page so it stays put going
 * from one step to the next, and the routes' `loading.tsx` draw only the
 * form's column. The game's picture streams in behind its own boundaries.
 * The sign-in and sign-out route handlers stay in `(platform)/auth`: a
 * route handler answers with a redirect and draws no frame, so the group it
 * sits in changes nothing about it.
 */
export default async function AccessLayout({
  children,
  params,
}: LayoutProps<"/[lang]">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return (
    <div className={accessPageClass}>
      <Suspense fallback={<AccessBackdrop art={null} />}>
        <AccessBackdropArt />
      </Suspense>
      <div className={accessCardClass}>
        <Suspense fallback={<AccessPanel art={null} lang={lang} />}>
          <AccessPanelArt lang={lang} />
        </Suspense>
        <div className={accessColumnClass}>
          <div className={accessFormWidthClass}>{children}</div>
        </div>
      </div>
    </div>
  );
}
