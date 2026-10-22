"use client";

import Link from "next/link";
import { useMemo, useSyncExternalStore } from "react";
import {
  ArrowDownAZ,
  CalendarPlus,
  ChevronDown,
  History,
  Gamepad2,
  Grid2x2,
  LayoutGrid,
  Plus,
  type LucideIcon,
} from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import {
  PageHeader,
  primaryActionClass,
} from "@/components/shared/page-sections";
import { selectTriggerClass } from "@/components/ui/field";
import * as Select from "@/components/ui/select";
import { LoadError } from "@/components/ui/load-error";
import type { StatusPillTone } from "@/components/ui/status-pill";
import type { ArcadeOwnerSummary } from "@/features/arcade/contracts";
import type { DeveloperApp } from "@/features/developers/app-types";
import {
  arcadeStatusLabel,
  arcadeStatusTone,
} from "@/features/arcade/components/moderation/arcade-labels";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { AppIcon } from "./app-icon";
import { usePortalData } from "./portal-data";
import { NewAppDialog } from "./new-app-dialog";
import { portalPrimary } from "./portal-ui";

type Sort = "updated" | "created" | "name";

/** The mark of each order in the sort select. */
const SORT_ICONS: Record<Sort, LucideIcon> = {
  updated: History,
  created: CalendarPlus,
  name: ArrowDownAZ,
};
type Size = "small" | "large";
const SIZE_KEY = "uloggd-portal-grid";
const SORT_KEY = "uloggd-portal-sort";
const CHOICE_EVENT = "uloggd-portal-grid";

/**
 * A choice remembered on this browser, read from storage without a second
 * render and without a server/client mismatch: the server (and a browser
 * that refuses storage) draws the default.
 */
function readSize(): Size {
  try {
    return localStorage.getItem(SIZE_KEY) === "large" ? "large" : "small";
  } catch {
    return "small";
  }
}
function readSort(): Sort {
  try {
    const sort = localStorage.getItem(SORT_KEY);
    return sort === "created" || sort === "name" ? sort : "updated";
  } catch {
    return "updated";
  }
}
function subscribeChoice(changed: () => void) {
  window.addEventListener("storage", changed);
  window.addEventListener(CHOICE_EVENT, changed);
  return () => {
    window.removeEventListener("storage", changed);
    window.removeEventListener(CHOICE_EVENT, changed);
  };
}
function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {}
  window.dispatchEvent(new Event(CHOICE_EVENT));
}

const DOT: Record<NonNullable<StatusPillTone>, string> = {
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
  brand: "bg-brand-bright",
  neutral: "bg-muted",
};

/** Where an app's game stands on Arcade, in words: a blocked game keeps `listed` but is not on the air. */
function arcadeStateWords(lang: UiLang, arcade: ArcadeOwnerSummary) {
  return arcade.notice === "flagged"
    ? tri(lang, "Bloqueado", "Blocked", "Bloqueado")
    : arcadeStatusLabel(arcade.status, lang);
}

/**
 * Where an app's game stands on Arcade, on its tile: the game pad at the
 * icon's corner and a dot in the state's colour. A screen reader hears it
 * after the app's name (`ArcadeTileState`), not as part of the picture.
 */
export function ArcadeTileBadge({
  arcade,
  large,
}: {
  arcade: ArcadeOwnerSummary;
  large: boolean;
}) {
  const tone =
    arcade.notice === "flagged"
      ? "danger"
      : (arcadeStatusTone(arcade.status) ?? "neutral");
  return (
    <span
      className={cn(
        "absolute top-1.5 right-1.5 grid place-items-center rounded-full border border-line bg-panel text-fg",
        large ? "size-6" : "size-5",
      )}
      data-arcade-badge={arcade.status}
      aria-hidden
    >
      <Gamepad2 size={large ? 14 : 12} />
      <span
        className={cn(
          "absolute -right-0.5 -bottom-0.5 size-2 rounded-full ring-2 ring-panel",
          DOT[tone],
        )}
      />
    </span>
  );
}

/**
 * The badge in words, inside the tile's name so the link reads "Neon Run,
 * Arcade: No ar": the app first, then its game's state.
 */
export function ArcadeTileState({
  lang,
  arcade,
}: {
  lang: UiLang;
  arcade: ArcadeOwnerSummary;
}) {
  return (
    <span className="sr-only">{`, Arcade: ${arcadeStateWords(lang, arcade)}`}</span>
  );
}

/**
 * "Aplicativos": every app the account has, as a grid of icons, in the
 * order and size the reader chose. Both are remembered on this browser.
 */
export function AppsGrid({ lang }: { lang: UiLang }) {
  const { apps, failed, reloadApps } = usePortalData();
  return (
    <AppsGridView
      lang={lang}
      apps={apps}
      failed={failed}
      onRetry={() => void reloadApps()}
    />
  );
}

/** The grid as drawn from what the portal read: null while it is on its way. */
export function AppsGridView({
  lang,
  apps: loaded,
  failed,
  onRetry,
}: {
  lang: UiLang;
  apps: DeveloperApp[] | null;
  failed: boolean;
  onRetry: () => void;
}) {
  const apps = useMemo(() => loaded ?? [], [loaded]);
  const t = (pt: string, en: string, es: string) => tri(lang, pt, en, es);
  const sort = useSyncExternalStore(subscribeChoice, readSort, () => "updated");
  const size = useSyncExternalStore(subscribeChoice, readSize, () => "small");

  const sorts: { id: Sort; label: string }[] = [
    {
      id: "updated",
      label: t("Alterados por último", "Last changed", "Cambiadas por último"),
    },
    {
      id: "created",
      label: t("Data de criação", "Date created", "Fecha de creación"),
    },
    { id: "name", label: t("Nome", "Name", "Nombre") },
  ];
  const ordered = useMemo(() => {
    const copy = [...apps];
    if (sort === "name")
      copy.sort((a, b) => a.name.localeCompare(b.name, lang));
    else if (sort === "created")
      copy.sort((a, b) => b.created_at.localeCompare(a.created_at));
    else copy.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    return copy;
  }, [apps, sort, lang]);
  const columns =
    size === "small"
      ? "grid-cols-[repeat(auto-fill,minmax(112px,1fr))]"
      : "grid-cols-[repeat(auto-fill,minmax(176px,1fr))]";

  return (
    <div className="flex flex-col gap-8">
      {/* The action at the top of the row, beside the title rather than
          under the lead's last line; the whole width on a phone. It is the
          page's call to action, so the site's 44px one (`primaryActionClass`)
          as on the other page headers, not the portal's 40px controls. */}
      <PageHeader
        title={t("Aplicativos", "Applications", "Aplicaciones")}
        lead={t(
          "Crie aplicativos para levar o uloggd a bots, sites, overlays e ferramentas suas.",
          "Make apps that take uloggd to your bots, sites, overlays and tools.",
          "Crea aplicaciones que lleven uloggd a tus bots, sitios, overlays y herramientas.",
        )}
        actions={
          <NewAppDialog lang={lang} appCount={apps.length}>
            <button
              type="button"
              className={cn(primaryActionClass, "w-full flex-none sm:w-auto")}
              data-ui
            >
              <Plus size={16} aria-hidden />
              {t("Novo aplicativo", "New application", "Nueva aplicación")}
            </button>
          </NewAppDialog>
        }
        className="sm:items-start"
      />

      {loaded === null && failed ? (
        <LoadError
          lang={lang}
          message={t(
            "Não deu para carregar seus aplicativos.",
            "Your apps could not be loaded.",
            "No se pudieron cargar tus aplicaciones.",
          )}
          onRetry={onRetry}
        />
      ) : loaded === null ? (
        <AppsGridSkeleton />
      ) : apps.length === 0 ? (
        <EmptyState
          icon={LayoutGrid}
          title={t(
            "Nenhum aplicativo ainda",
            "No apps yet",
            "Aún no hay aplicaciones",
          )}
          lead={t(
            "Um aplicativo guarda as chaves e as permissões da sua integração.",
            "An app holds your integration's keys and permissions.",
            "Una aplicación guarda las llaves y los permisos de tu integración.",
          )}
          action={
            <NewAppDialog lang={lang} appCount={0}>
              <button type="button" className={portalPrimary} data-ui>
                <Plus size={16} aria-hidden />
                {t(
                  "Criar o primeiro",
                  "Create the first one",
                  "Crear la primera",
                )}
              </button>
            </NewAppDialog>
          }
        />
      ) : (
        <section className="flex flex-col gap-5" aria-labelledby="apps-mine">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="apps-mine" className="text-17 font-semibold text-fg">
              {t("Meus aplicativos", "My applications", "Mis aplicaciones")}{" "}
              <span className="font-normal text-muted tabular-nums">
                · {apps.length}/10
              </span>
            </h2>
            <div className="flex min-w-0 items-center gap-2">
              {/* Said beside the menu only where the row has the room: the
                  menu's own name says it everywhere. */}
              <span className="text-12 font-semibold whitespace-nowrap text-muted max-lg:sr-only">
                {t("Ordenar por", "Sort by", "Ordenar por")}
              </span>
              {/* A select, the list every select draws: one of three fixed
                  orders, each with its own mark. */}
              <Select.Root
                value={sort}
                onValueChange={(next) => remember(SORT_KEY, String(next))}
              >
                <Select.Trigger
                  aria-label={t("Ordenar por", "Sort by", "Ordenar por")}
                  className={selectTriggerClass({ className: "min-w-0" })}
                  data-portal-sort={sort}
                  data-ui
                >
                  <Select.ValueIcon />
                  <Select.Value />
                  <Select.Icon>
                    <ChevronDown size={14} aria-hidden />
                  </Select.Icon>
                </Select.Trigger>
                <Select.Portal>
                  <Select.Content align="end">
                    <Select.Viewport>
                      {sorts.map((one) => {
                        const Mark = SORT_ICONS[one.id];
                        return (
                          <Select.Option
                            key={one.id}
                            value={one.id}
                            label={one.label}
                            icon={<Mark size={14} aria-hidden />}
                          />
                        );
                      })}
                    </Select.Viewport>
                  </Select.Content>
                </Select.Portal>
              </Select.Root>
              <div
                className="flex flex-none rounded-10 border border-line bg-raised p-0.5"
                role="group"
                aria-label={t("Tamanho", "Size", "Tamaño")}
              >
                {(
                  [
                    ["small", Grid2x2, t("Pequeno", "Small", "Pequeño")],
                    ["large", LayoutGrid, t("Grande", "Large", "Grande")],
                  ] as const
                ).map(([id, Icon, label]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={size === id}
                    aria-label={label}
                    className={cn(
                      "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-8 px-2.5 text-12 font-semibold transition-colors duration-(--motion-quick)",
                      size === id
                        ? "bg-panel text-fg"
                        : "text-muted hover:text-fg",
                    )}
                    onClick={() => remember(SIZE_KEY, id)}
                    data-portal-size={id}
                    data-ui
                  >
                    <Icon size={14} aria-hidden />
                    <span className="max-sm:hidden" aria-hidden>
                      {label}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
          <ul className={cn("grid gap-x-3 gap-y-5", columns)}>
            {ordered.map((app) => (
              <li key={app.id}>
                <Link
                  className="group flex h-full flex-col items-center gap-2.5 rounded-12 p-1.5 text-center text-fg no-underline transition-colors duration-(--motion-quick) hover:bg-quiet-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-bright"
                  href={`/${lang}/developers/applications/${app.id}`}
                  data-app-tile={app.id}
                  data-ui
                >
                  <span className="relative w-full">
                    <AppIcon
                      name={app.name}
                      iconUrl={app.icon_url}
                      size={size === "small" ? 112 : 176}
                      className="aspect-square h-auto w-full transition-transform duration-(--motion-quick) group-hover:scale-[1.02] motion-reduce:transition-none"
                    />
                    {app.arcade && (
                      <ArcadeTileBadge
                        arcade={app.arcade}
                        large={size === "large"}
                      />
                    )}
                  </span>
                  {/* Two lines, the card title's own (`cardTitleClass`), and
                      always the room for two, so a tile is as tall as every
                      other whatever its name: on one line a name was cut
                      after a word or two ("Ranking da tur...", 2026-10-22).
                      Positioned, so the screen-reader text (absolute) is
                      held by the cut instead of sitting past the end of a
                      long name and widening the page. */}
                  <span className="relative line-clamp-2 h-[2.5em] w-full px-1 text-13 leading-[1.25] font-semibold wrap-break-word">
                    {app.name}
                    {app.arcade && (
                      <ArcadeTileState lang={lang} arcade={app.arcade} />
                    )}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** The grid while the apps are on their way, in the small size's columns. */
export function AppsGridSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true" aria-hidden>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="flex h-[1.5em] items-center text-17">
          <span className="skeleton-block h-4.5 w-44 rounded-6" />
        </span>
        <span className="flex items-center gap-2">
          <span className="skeleton-block h-9 w-40 rounded-10" />
          <span className="skeleton-block h-9 w-20 rounded-10 sm:w-44" />
        </span>
      </div>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-x-3 gap-y-5">
        {Array.from({ length: 6 }, (_, index) => (
          <li key={index} className="flex flex-col items-center gap-2.5 p-1.5">
            <span className="skeleton-block aspect-square w-full rounded-[22%]" />
            {/* The name's room for two lines, a bar on the first. */}
            <span className="flex h-[2.5em] flex-col text-13 leading-[1.25]">
              <span className="flex h-[1.25em] items-center">
                <span className="skeleton-block h-3 w-20 rounded-4" />
              </span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
