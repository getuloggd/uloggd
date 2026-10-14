"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Gamepad2, SearchX } from "lucide-react";
import { LoadError } from "@/components/ui/load-error";
import type { ArcadeOwnerView, Eligibility } from "@/features/arcade/contracts";
import { portalPrimary } from "@/features/developers/components/portal/portal-ui";
import { arcadePortalHref } from "@/features/arcade/arcade-links";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { useArcadePortal } from "./arcade-portal-data";
import { ArcadePageSkeleton, type ArcadePage } from "./arcade-skeletons";

/**
 * An Arcade page's frame in the portal: the heading the other app pages
 * have (`AppScreen`), the page's own skeleton while the Arcade state is
 * read, and the two answers that are not the page: an app that is not the
 * reader's, and (on every page but the overview) an app where Arcade is not
 * on yet, which points at the overview, where it is turned on. Each page
 * comes in with the portal's rise itself: the portal keeps the section
 * mounted across its pages (`portalFrameKey`), so its frame does not.
 */
export function ArcadeScreen(props: ArcadeScreenProps) {
  return (
    <div className="animate-[portal-in_240ms_cubic-bezier(0.2,0.8,0.2,1)_both] motion-reduce:animate-none">
      <ArcadeScreenBody {...props} />
    </div>
  );
}

type ArcadeScreenProps = {
  lang: UiLang;
  page: ArcadePage;
  title: string;
  lead: string;
  children: (data: {
    eligibility: Eligibility;
    app: ArcadeOwnerView | null;
  }) => ReactNode;
};

function ArcadeScreenBody({
  lang,
  page,
  title,
  lead,
  children,
}: ArcadeScreenProps) {
  const { appId, state, reload } = useArcadePortal();

  if (state.phase === "loading") return <ArcadePageSkeleton page={page} />;
  if (state.phase === "missing")
    return (
      <div className="flex flex-col items-center gap-4 rounded-16 border border-dashed border-line-strong px-6 py-16 text-center">
        <SearchX size={32} className="text-muted" aria-hidden />
        <h1 className="text-20 font-semibold text-fg">
          {tri(
            lang,
            "Aplicativo não encontrado",
            "Application not found",
            "Aplicación no encontrada",
          )}
        </h1>
        <p className="max-w-[420px] text-14 leading-relaxed text-dim">
          {tri(
            lang,
            "Ele não existe, ou não é seu.",
            "It does not exist, or it is not yours.",
            "No existe, o no es tuya.",
          )}
        </p>
        <Link
          className={portalPrimary}
          href={`/${lang}/developers/applications`}
          data-ui
        >
          {tri(
            lang,
            "Ver meus aplicativos",
            "See my applications",
            "Ver mis aplicaciones",
          )}
        </Link>
      </div>
    );

  return (
    <div className="flex flex-col gap-6" data-arcade-page={page}>
      <header className="flex max-w-[720px] flex-col gap-2">
        <h1 className="text-[clamp(1.5rem,3vw,2rem)] leading-[1.1] font-[740] tracking-[-0.035em] text-fg">
          {title}
        </h1>
        <p className="text-15 leading-relaxed text-dim">{lead}</p>
      </header>
      {state.phase === "failed" ? (
        <LoadError
          lang={lang}
          message={state.message}
          onRetry={() => void reload()}
        />
      ) : page !== "overview" && !state.app ? (
        <div className="flex flex-col items-start gap-3 rounded-16 border border-dashed border-line-strong p-6">
          <Gamepad2 size={24} className="text-muted" aria-hidden />
          <p className="max-w-[520px] text-14 leading-relaxed text-dim">
            {tri(
              lang,
              "O Arcade ainda não está ativado neste aplicativo. Ative na visão geral do Arcade, onde estão os requisitos.",
              "Arcade is not enabled on this application yet. Enable it in the Arcade overview, where the requirements are.",
              "Arcade aún no está activado en esta aplicación. Actívalo en la visión general de Arcade, donde están los requisitos.",
            )}
          </p>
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
        </div>
      ) : (
        children({ eligibility: state.eligibility, app: state.app })
      )}
    </div>
  );
}
