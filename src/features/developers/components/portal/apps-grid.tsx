"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import { Check, ChevronDown, LayoutGrid, Grid2x2, Plus } from "lucide-react";
import * as DropdownMenu from "@/components/ui/dropdown-menu";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { AppIcon } from "./app-icon";
import { usePortalData } from "./portal-data";
import { NewAppDialog } from "./new-app-dialog";
import { portalPrimary, portalSecondary } from "./portal-ui";

type Sort = "updated" | "created" | "name";
type Size = "small" | "large";
const SIZE_KEY = "uloggd-portal-grid";
const SIZE_EVENT = "uloggd-portal-grid";

/**
 * The grid size remembered on this browser, read from storage without a
 * second render and without a server/client mismatch: the server (and a
 * browser that refuses storage) draws the small grid.
 */
function readSize(): Size {
  try {
    return localStorage.getItem(SIZE_KEY) === "large" ? "large" : "small";
  } catch {
    return "small";
  }
}
function subscribeSize(changed: () => void) {
  window.addEventListener("storage", changed);
  window.addEventListener(SIZE_EVENT, changed);
  return () => {
    window.removeEventListener("storage", changed);
    window.removeEventListener(SIZE_EVENT, changed);
  };
}

/**
 * "Aplicativos": every app the account has, as a grid of icons, in the
 * order and size the reader chose. The size is remembered on this browser.
 */
export function AppsGrid({ lang }: { lang: UiLang }) {
  const { apps: loaded } = usePortalData();
  const apps = useMemo(() => loaded ?? [], [loaded]);
  const t = (pt: string, en: string, es: string) => tri(lang, pt, en, es);
  const [sort, setSort] = useState<Sort>("updated");
  const size = useSyncExternalStore(subscribeSize, readSize, () => "small");
  function chooseSize(next: Size) {
    try {
      localStorage.setItem(SIZE_KEY, next);
    } catch {}
    window.dispatchEvent(new Event(SIZE_EVENT));
  }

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

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex max-w-[640px] flex-col gap-2">
          <h1 className="text-[clamp(1.75rem,3.4vw,2.25rem)] leading-[1.1] font-[740] tracking-[-0.035em] text-fg">
            {t("Aplicativos", "Applications", "Aplicaciones")}
          </h1>
          <p className="text-15 leading-relaxed text-dim">
            {t(
              "Crie aplicativos para levar o uloggd a bots, sites, overlays e ferramentas suas.",
              "Make apps that take uloggd to your bots, sites, overlays and tools.",
              "Crea aplicaciones que lleven uloggd a tus bots, sitios, overlays y herramientas.",
            )}
          </p>
        </div>
        <NewAppDialog lang={lang} appCount={apps.length}>
          <button
            type="button"
            className={cn(portalPrimary, "flex-none")}
            data-ui
          >
            <Plus size={16} aria-hidden />
            {t("Novo aplicativo", "New application", "Nueva aplicación")}
          </button>
        </NewAppDialog>
      </header>

      {loaded === null ? (
        <ul
          className="grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-3"
          aria-busy="true"
        >
          {Array.from({ length: 6 }, (_, index) => (
            <li
              key={index}
              className="flex flex-col items-center gap-3 rounded-14 border border-line bg-panel p-3"
            >
              <span className="skeleton-block aspect-square w-full max-w-[104px] rounded-[22%]" />
              <span className="skeleton-block h-3 w-20 rounded-4" />
            </li>
          ))}
        </ul>
      ) : apps.length === 0 ? (
        <div className="flex flex-col items-center gap-4 rounded-16 border border-dashed border-line-strong px-6 py-16 text-center">
          <span className="grid size-14 place-items-center rounded-16 bg-brand-wash text-brand-bright">
            <LayoutGrid size={26} aria-hidden />
          </span>
          <div className="flex flex-col gap-1.5">
            <h2 className="text-17 font-semibold text-fg">
              {t(
                "Nenhum aplicativo ainda",
                "No apps yet",
                "Aún no hay aplicaciones",
              )}
            </h2>
            <p className="max-w-[420px] text-14 leading-relaxed text-dim">
              {t(
                "Um aplicativo guarda as chaves e as permissões da sua integração.",
                "An app holds your integration's keys and permissions.",
                "Una aplicación guarda las llaves y los permisos de tu integración.",
              )}
            </p>
          </div>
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
        </div>
      ) : (
        <section className="flex flex-col gap-5" aria-labelledby="apps-mine">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="apps-mine" className="text-17 font-semibold text-fg">
              {t("Meus aplicativos", "My applications", "Mis aplicaciones")}{" "}
              <span className="text-muted tabular-nums">
                · {apps.length}/10
              </span>
            </h2>
            <div className="flex items-center gap-2">
              <DropdownMenu.Root>
                <DropdownMenu.Trigger asChild>
                  <button
                    type="button"
                    className={cn(portalSecondary, "min-h-9 px-3")}
                    data-ui
                  >
                    {sorts.find((one) => one.id === sort)?.label}
                    <ChevronDown size={14} aria-hidden />
                  </button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                  <DropdownMenu.Content
                    className="p-1.5"
                    align="end"
                    sideOffset={6}
                  >
                    <DropdownMenu.Label>
                      {t("Ordenar por", "Sort by", "Ordenar por")}
                    </DropdownMenu.Label>
                    {sorts.map((one) => (
                      <DropdownMenu.Item
                        key={one.id}
                        className="grid grid-cols-[1fr_16px] gap-3"
                        onSelect={() => setSort(one.id)}
                      >
                        <span>{one.label}</span>
                        {sort === one.id && (
                          <Check
                            size={15}
                            className="text-brand-bright"
                            aria-hidden
                          />
                        )}
                      </DropdownMenu.Item>
                    ))}
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>
              <div
                className="flex rounded-10 border border-line bg-panel p-0.5"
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
                    className={cn(
                      "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-8 px-2.5 text-12 font-semibold transition-colors duration-(--motion-quick)",
                      size === id
                        ? "bg-hover text-fg"
                        : "text-muted hover:text-fg",
                    )}
                    onClick={() => chooseSize(id)}
                    data-ui
                  >
                    <Icon size={14} aria-hidden />
                    <span className="max-sm:sr-only">{label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
          <ul
            className={cn(
              "grid gap-3",
              size === "small"
                ? "grid-cols-[repeat(auto-fill,minmax(132px,1fr))]"
                : "grid-cols-[repeat(auto-fill,minmax(220px,1fr))]",
            )}
          >
            {ordered.map((app, index) => (
              <li
                key={app.id}
                className="animate-[portal-card-in_260ms_cubic-bezier(0.2,0.8,0.2,1)_both] motion-reduce:animate-none"
                style={{ animationDelay: `${Math.min(index, 12) * 35}ms` }}
              >
                <Link
                  className="flex h-full flex-col items-center gap-3 rounded-14 border border-line bg-panel p-3 text-center text-fg no-underline transition-[background-color,border-color,transform] duration-(--motion-quick) hover:border-brand/40 hover:bg-hover hover:text-fg focus-visible:outline-2 focus-visible:outline-brand-bright active:scale-[0.99]"
                  href={`/${lang}/developers/applications/${app.id}`}
                  data-ui
                >
                  <AppIcon
                    name={app.name}
                    iconUrl={app.icon_url}
                    size={size === "small" ? 104 : 168}
                    className="aspect-square h-auto w-full max-w-[168px]"
                  />
                  <span className="w-full truncate text-13 font-semibold">
                    {app.name}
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
