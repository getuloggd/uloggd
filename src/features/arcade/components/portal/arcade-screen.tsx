"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { BookOpen, Gamepad2 } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { LoadError } from "@/components/ui/load-error";
import type { ArcadeOwnerView, Eligibility } from "@/features/arcade/contracts";
import {
  portalLead,
  portalPrimary,
  portalTitle,
} from "@/features/developers/components/portal/portal-ui";
import { AppNotFound } from "@/features/developers/components/portal/app-screen";
import { arcadePortalHref } from "@/features/arcade/arcade-links";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { useArcadePortal } from "./arcade-portal-data";
import { ArcadePageSkeleton, type ArcadePage } from "./arcade-skeletons";

type ArcadeScreenProps = {
  lang: UiLang;
  page: ArcadePage;
  title: string;
  lead: string;
  guide?: string;
  children: (data: {
    eligibility: Eligibility;
    app: ArcadeOwnerView | null;
  }) => ReactNode;
};

/**
 * An Arcade page's frame in the portal: the heading the other app pages
 * have (`AppScreen`), the page's own skeleton while the Arcade state is
 * read, and the two answers that are not the page: an app that is not the
 * reader's, and (on every page but the overview) an app where Arcade is not
 * on yet, which points at the overview, where it is turned on. `guide` is
 * the page's section of the Arcade guide (`arcadeGuideHref`).
 */
export function ArcadeScreen({
  lang,
  page,
  title,
  lead,
  guide,
  children,
}: ArcadeScreenProps) {
  const { appId, state, reload } = useArcadePortal();

  if (state.phase === "loading") return <ArcadePageSkeleton page={page} />;
  if (state.phase === "missing") return <AppNotFound lang={lang} />;

  return (
    <div className="flex flex-col gap-6" data-arcade-page={page}>
      <ArcadeHeading lang={lang} title={title} lead={lead} guide={guide} />
      {state.phase === "failed" ? (
        <LoadError
          lang={lang}
          message={state.message}
          onRetry={() => void reload()}
        />
      ) : page !== "overview" && !state.app ? (
        <EmptyState
          icon={Gamepad2}
          title={tri(
            lang,
            "O Arcade ainda não está ativado neste aplicativo",
            "Arcade is not enabled on this application yet",
            "Arcade aún no está activado en esta aplicación",
          )}
          lead={tri(
            lang,
            "Ative na visão geral do Arcade, onde estão os requisitos.",
            "Enable it in the Arcade overview, where the requirements are.",
            "Actívalo en la visión general de Arcade, donde están los requisitos.",
          )}
          action={
            <Link
              className={portalPrimary}
              href={arcadePortalHref(lang, appId)}
              data-ui
            >
              {tri(
                lang,
                "Ir para a visão geral",
                "Go to the overview",
                "Ir a la visión general",
              )}
            </Link>
          }
        />
      ) : (
        children({ eligibility: state.eligibility, app: state.app })
      )}
    </div>
  );
}

/**
 * The page's title and lead, in the site's page heading (`portalTitle` and
 * `portalLead` are `PageHeader`'s two), and its guide when it has one: one link, below the lead on
 * a phone, and from `md` right after the title's text, where it is no taller
 * than the title's line, so the lead does not move. The title's column is
 * only as wide as the title, so the link stays beside it rather than at the
 * far side of the heading's 720px. The skeleton's heading
 * (`arcade-skeletons.tsx`) draws the same rows.
 */
export function ArcadeHeading({
  lang,
  title,
  lead,
  guide,
}: {
  lang: UiLang;
  title: string;
  lead: string;
  guide?: string;
}) {
  return (
    <header className="grid max-w-[720px] gap-2 md:grid-cols-[minmax(0,max-content)_1fr] md:gap-x-4">
      <h1 className={portalTitle}>{title}</h1>
      <p className={cn(portalLead, "md:col-span-2")}>{lead}</p>
      {guide && (
        <Link
          href={guide}
          className="inline-flex h-8 items-center gap-1.5 justify-self-start text-13 font-semibold text-brand-bright no-underline hover:underline md:col-start-2 md:row-start-1 md:h-6 md:self-center"
          data-ui
          data-arcade-guide
        >
          <BookOpen size={15} aria-hidden />
          {tri(lang, "Guia", "Guide", "Guía")}
        </Link>
      )}
    </header>
  );
}
