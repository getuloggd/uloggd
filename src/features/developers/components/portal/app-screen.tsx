"use client";

import Link from "next/link";
import { useEffect, type ReactNode } from "react";
import { SearchX } from "lucide-react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import type { DeveloperAppDetail } from "@/features/developers/app-types";
import { usePortalData } from "./portal-data";
import { portalPrimary } from "./portal-ui";

/** Blocks the size of a form, while the app is on its way. */
export function FormSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <div className="flex flex-col gap-3">
        <span className="skeleton-block h-8 w-64 rounded-8" />
        <span className="skeleton-block h-4 w-96 max-w-full rounded-6" />
      </div>
      <div className="flex flex-col gap-5 rounded-16 border border-line bg-panel p-6">
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} className="flex flex-col gap-2">
            <span className="skeleton-block h-3 w-24 rounded-4" />
            <span className="skeleton-block h-11 w-full rounded-10" />
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * One of the reader's apps, for an app page: from what the portal already
 * read if it can, from the API otherwise. Another account's app, or none,
 * reads as not found, never as one that exists.
 */
export function AppScreen({
  lang,
  appId,
  title,
  lead,
  children,
}: {
  lang: UiLang;
  appId: string;
  title: string;
  lead: string;
  children: (app: DeveloperAppDetail) => ReactNode;
}) {
  const { details, loadApp } = usePortalData();
  const app = details[appId];
  useEffect(() => {
    void loadApp(appId);
  }, [appId, loadApp]);

  if (app === "missing")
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
  if (!app) return <FormSkeleton />;
  return (
    <div className="flex flex-col gap-6">
      <header className="flex max-w-[720px] flex-col gap-2">
        <h1 className="text-[clamp(1.5rem,3vw,2rem)] leading-[1.1] font-[740] tracking-[-0.035em] text-fg">
          {title}
        </h1>
        <p className="text-15 leading-relaxed text-dim">{lead}</p>
      </header>
      {children(app)}
    </div>
  );
}
