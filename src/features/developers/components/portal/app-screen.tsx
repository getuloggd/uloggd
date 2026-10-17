"use client";

import Link from "next/link";
import { useEffect, type ReactNode } from "react";
import { SearchX } from "lucide-react";
import { emptyStateClass } from "@/components/shared/empty-state";
import { IconTile, PageHeader } from "@/components/shared/page-sections";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import type { DeveloperAppDetail } from "@/features/developers/app-types";
import { usePortalData } from "./portal-data";
import { portalCard, portalPrimary } from "./portal-ui";

/** Which of an app's pages is waiting, for the shape its placeholder takes. */
export type AppPageShape = "general" | "permissions" | "keys";

function Field({ tall = false }: { tall?: boolean }) {
  return (
    <span className="flex flex-col gap-2">
      <span className="flex h-[1.5em] items-center text-12">
        <span className="skeleton-block h-3 w-24 rounded-4" />
      </span>
      <span
        className={
          tall
            ? "skeleton-block h-20 w-full rounded-10"
            : "skeleton-block h-11 w-full rounded-10"
        }
      />
    </span>
  );
}

/**
 * The page under its heading while the app is on its way, in the shape the
 * page takes: the general page's icon column and fields, the permissions'
 * table, the keys' form and list. The heading is the page's own, drawn at
 * once, since it does not depend on the app.
 */
export function AppPageSkeleton({ shape }: { shape: AppPageShape }) {
  if (shape === "general")
    return (
      <div className="flex flex-col gap-8" aria-busy="true" aria-hidden>
        <div className="grid gap-8 md:grid-cols-[minmax(0,200px)_minmax(0,1fr)] lg:grid-cols-[minmax(0,232px)_minmax(0,1fr)] lg:gap-12">
          <span className="flex flex-col items-start gap-4">
            <span className="flex h-[1.5em] items-center text-12">
              <span className="skeleton-block h-3 w-12 rounded-4" />
            </span>
            <span className="skeleton-block size-32 rounded-[22%]" />
            <span className="skeleton-block h-9 w-24 rounded-10" />
            <span className="flex w-40 flex-col gap-2">
              {[0, 1, 2, 3].map((index) => (
                <span key={index} className="skeleton-block h-3 rounded-4" />
              ))}
            </span>
          </span>
          <span className="flex flex-col gap-6">
            <Field />
            <Field tall />
            <Field />
          </span>
        </div>
        <span className="flex justify-end border-t border-line pt-5">
          <span className="skeleton-block h-10 w-40 rounded-10" />
        </span>
      </div>
    );
  return (
    <div
      className={`${portalCard} flex flex-col gap-5 p-5 sm:p-6`}
      aria-busy="true"
      aria-hidden
    >
      <span className="flex flex-col gap-2">
        <span className="skeleton-block h-4.5 w-40 rounded-6" />
        <span className="skeleton-block h-3.5 w-[min(420px,90%)] rounded-4" />
      </span>
      {shape === "keys" ? (
        <span className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_200px]">
          <Field />
          <Field />
        </span>
      ) : (
        <span className="flex flex-col gap-3">
          {[0, 1, 2, 3, 4].map((index) => (
            <span
              key={index}
              className="skeleton-block h-10 w-full rounded-8"
            />
          ))}
        </span>
      )}
      <span className="flex justify-end border-t border-line pt-5">
        <span className="skeleton-block h-10 w-36 rounded-10" />
      </span>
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
  shape = "general",
  children,
}: {
  lang: UiLang;
  appId: string;
  title: string;
  lead: string;
  shape?: AppPageShape;
  children: (app: DeveloperAppDetail) => ReactNode;
}) {
  const { details, loadApp } = usePortalData();
  const app = details[appId];
  useEffect(() => {
    void loadApp(appId);
  }, [appId, loadApp]);

  if (app === "missing") return <AppNotFound lang={lang} />;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={title} lead={lead} />
      {app ? children(app) : <AppPageSkeleton shape={shape} />}
    </div>
  );
}

/**
 * An app page whose app is not the reader's, or does not exist: the site's
 * page-level empty state (`emptyStateClass`), drawn here with its own
 * elements because its title is the page's title, an h1, which `EmptyState`
 * does not draw. The Arcade pages answer the same way (`ArcadeScreen`).
 */
export function AppNotFound({ lang }: { lang: UiLang }) {
  return (
    <div className={emptyStateClass()}>
      <IconTile icon={SearchX} size="lg" />
      <div className="flex min-w-0 flex-col gap-1.5">
        <h1 className="m-0 text-17 font-semibold text-balance text-fg">
          {tri(
            lang,
            "Aplicativo não encontrado",
            "Application not found",
            "Aplicación no encontrada",
          )}
        </h1>
        <p className="m-0 max-w-[420px] text-14 leading-relaxed text-pretty text-dim">
          {tri(
            lang,
            "Ele não existe, ou não é seu.",
            "It does not exist, or it is not yours.",
            "No existe, o no es tuya.",
          )}
        </p>
      </div>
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
}
