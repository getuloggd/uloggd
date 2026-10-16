"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import {
  AppWindow,
  BookOpen,
  Braces,
  Check,
  ChevronDown,
  ChevronsUpDown,
  Gamepad2,
  House,
  KeyRound,
  LayoutGrid,
  Library,
  Settings2,
  ShieldCheck,
} from "lucide-react";
import * as DropdownMenu from "@/components/ui/dropdown-menu";
import { docsHref } from "@/features/docs/docs-links";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { AppIcon } from "./app-icon";
import { usePortalData } from "./portal-data";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function NavLink({
  href,
  icon: Icon,
  active,
  nested = false,
  children,
}: {
  href: string;
  icon?: LucideIcon;
  active: boolean;
  nested?: boolean;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex min-h-10 flex-none items-center gap-3 rounded-10 px-3 text-14 no-underline transition-colors duration-(--motion-quick) focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-bright",
        nested ? "pl-10 font-medium" : "font-semibold",
        active
          ? "bg-hover text-fg hover:text-fg"
          : "text-dim hover:bg-quiet-hover hover:text-fg",
      )}
      data-ui
    >
      {Icon && <Icon size={18} aria-hidden />}
      {children}
    </Link>
  );
}

/** `md`: where the sidebar stands beside the page rather than above it. */
const BESIDE = "(min-width: 48rem)";

function subscribeBeside(listener: () => void) {
  const query = window.matchMedia(BESIDE);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

/** The server draws the sidebar beside the page; a phone says otherwise. */
function useSidebarBeside() {
  return useSyncExternalStore(
    subscribeBeside,
    () => window.matchMedia(BESIDE).matches,
    () => true,
  );
}

/** Which of the sidebar's sections the reader folded or opened. */
type SectionId = "app" | "arcade" | "resources";
const FOLDS_KEY = "uloggd-portal-sections";
const FOLDS_EVENT = "uloggd-portal-sections";

/**
 * The reader's folds as stored, as one string so the snapshot is stable;
 * nothing (the server's answer, and a browser that refuses storage) leaves
 * every section to its default.
 */
function readFolds() {
  try {
    return localStorage.getItem(FOLDS_KEY) ?? "";
  } catch {
    return "";
  }
}
function subscribeFolds(changed: () => void) {
  window.addEventListener("storage", changed);
  window.addEventListener(FOLDS_EVENT, changed);
  return () => {
    window.removeEventListener("storage", changed);
    window.removeEventListener(FOLDS_EVENT, changed);
  };
}
function parseFolds(raw: string): Partial<Record<SectionId, boolean>> {
  try {
    const value: unknown = raw ? JSON.parse(raw) : {};
    if (!value || typeof value !== "object") return {};
    const folds: Partial<Record<SectionId, boolean>> = {};
    for (const id of ["app", "arcade", "resources"] as const) {
      const open = (value as Record<string, unknown>)[id];
      if (typeof open === "boolean") folds[id] = open;
    }
    return folds;
  } catch {
    return {};
  }
}
function storeFold(id: SectionId, open: boolean) {
  try {
    localStorage.setItem(
      FOLDS_KEY,
      JSON.stringify({ ...parseFolds(readFolds()), [id]: open }),
    );
  } catch {}
  window.dispatchEvent(new Event(FOLDS_EVENT));
}

function subscribeNothing() {
  return () => {};
}

/**
 * True on the server and while the browser hydrates what the server drew;
 * false once the client renders on its own (after hydration, and on a client
 * navigation, where the stored folds are read before the first render).
 */
function useHydrating() {
  return useSyncExternalStore(
    subscribeNothing,
    () => false,
    () => true,
  );
}

/**
 * The folds the reader kept, written on `<html>` before the sections are
 * painted. The server cannot read this browser's storage, so it draws every
 * section by its default; this runs as the parser reaches it, ahead of the
 * sections, and names the folded ones in `data-portal-folded`, which the
 * sections' `FOLDED_FIRST` classes read from `md` (the only width where a
 * kept fold applies) until hydration hands over to the same storage.
 */
const FOLDS_BOOTSTRAP = `(()=>{try{const f=JSON.parse(localStorage.getItem(${JSON.stringify(FOLDS_KEY)})||"{}");document.documentElement.dataset.portalFolded=["app","arcade","resources"].filter(k=>f&&f[k]===false).join(" ")}catch{}})()`;

/**
 * A section the reader folded, drawn folded from `md` before hydration. One
 * string per section, written out, so Tailwind finds every class.
 */
const FOLDED_FIRST: Record<SectionId, { rows: string; chevron: string }> = {
  app: {
    rows: "md:[[data-portal-folded~=app]_&]:invisible md:[[data-portal-folded~=app]_&]:grid-rows-[0fr] md:[[data-portal-folded~=app]_&]:opacity-0",
    chevron: "md:[[data-portal-folded~=app]_&]:rotate-0",
  },
  arcade: {
    rows: "md:[[data-portal-folded~=arcade]_&]:invisible md:[[data-portal-folded~=arcade]_&]:grid-rows-[0fr] md:[[data-portal-folded~=arcade]_&]:opacity-0",
    chevron: "md:[[data-portal-folded~=arcade]_&]:rotate-0",
  },
  resources: {
    rows: "md:[[data-portal-folded~=resources]_&]:invisible md:[[data-portal-folded~=resources]_&]:grid-rows-[0fr] md:[[data-portal-folded~=resources]_&]:opacity-0",
    chevron: "md:[[data-portal-folded~=resources]_&]:rotate-0",
  },
};

/**
 * A heading that folds its links away. Beside the page, it keeps the open
 * state its reader last gave it, on this browser; until they choose, it is
 * open. On a phone, where the sidebar sits above the page, only the section
 * holding the current page starts open, or the sections' links pushed the
 * page itself below the fold, and a fold there lasts the visit.
 *
 * CSS draws the first paint of a full load, so nothing moves when the
 * script hydrates: the width by media queries (the script only sets
 * `aria-expanded` and `inert` to match), and a fold the reader kept by
 * `FOLDED_FIRST`, from the attribute `FOLDS_BOOTSTRAP` wrote before the
 * sections were parsed. After hydration the stored folds are React's own
 * state and those classes go. A kept fold never animates; the animation is
 * for the reader's clicks.
 */
function Section({
  id,
  icon: Icon,
  title,
  current,
  children,
}: {
  id: SectionId;
  icon: LucideIcon;
  title: string;
  /** Whether the page being read is one of this section's links. */
  current: boolean;
  children: ReactNode;
}) {
  const [choice, setChoice] = useState<boolean | null>(null);
  const beside = useSidebarBeside();
  const kept = parseFolds(
    useSyncExternalStore(subscribeFolds, readFolds, () => ""),
  )[id];
  const remembered = beside ? kept : undefined;
  const open = choice ?? remembered ?? (current || beside);
  const byWidth = choice === null && remembered === undefined && !current;
  const foldedFirst = useHydrating() ? FOLDED_FIRST[id] : null;
  return (
    <div
      className="flex flex-col border-b border-line pb-2 last:border-b-0"
      data-portal-section={id}
    >
      <button
        type="button"
        className="flex min-h-11 cursor-pointer items-center gap-3 rounded-10 px-3 text-14 font-semibold text-fg transition-colors duration-(--motion-quick) hover:bg-quiet-hover"
        aria-expanded={open}
        onClick={() => {
          setChoice(!open);
          if (beside) storeFold(id, !open);
        }}
        data-ui
      >
        <Icon size={18} aria-hidden />
        <span className="flex-1 text-left">{title}</span>
        <ChevronDown
          size={16}
          className={cn(
            "text-muted transition-transform duration-(--motion-quick)",
            byWidth ? "md:rotate-180" : open && "rotate-180",
            foldedFirst?.chevron,
          )}
          aria-hidden
        />
      </button>
      {/* Folds by its own height: the grid row animates from 0 to auto. */}
      <div
        className={cn(
          "grid",
          choice !== null &&
            "transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none",
          byWidth
            ? "invisible grid-rows-[0fr] opacity-0 md:visible md:grid-rows-[1fr] md:opacity-100"
            : open
              ? "grid-rows-[1fr] opacity-100"
              : "grid-rows-[0fr] opacity-0",
          foldedFirst?.rows,
        )}
      >
        <div
          className="flex min-h-0 flex-col gap-0.5 overflow-hidden"
          inert={!open}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

/** The app being looked at, and the way to any other. */
function AppSwitcher({ lang, appId }: { lang: UiLang; appId: string }) {
  const router = useRouter();
  const { apps, details } = usePortalData();
  const detail = details[appId];
  const current =
    apps?.find((app) => app.id === appId) ??
    (detail && detail !== "missing" ? detail : null);
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className="flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-12 border border-line bg-panel px-3 text-left transition-colors duration-(--motion-quick) hover:border-line-strong hover:bg-hover"
          aria-label={tri(
            lang,
            "Trocar de aplicativo",
            "Switch application",
            "Cambiar de aplicación",
          )}
          data-ui
        >
          {current ? (
            <AppIcon name={current.name} iconUrl={current.icon_url} size={28} />
          ) : (
            <span className="skeleton-block size-7 rounded-8" />
          )}
          <span className="min-w-0 flex-1 truncate text-14 font-semibold text-fg">
            {current?.name ?? ""}
          </span>
          <ChevronsUpDown
            size={16}
            className="flex-none text-muted"
            aria-hidden
          />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="min-w-(--anchor-width) p-1.5"
          align="start"
          sideOffset={6}
        >
          {(apps ?? []).map((app) => (
            <DropdownMenu.Item
              key={app.id}
              className="grid grid-cols-[24px_1fr_16px] items-center gap-2.5"
              onSelect={() =>
                router.push(`/${lang}/developers/applications/${app.id}`)
              }
            >
              <AppIcon name={app.name} iconUrl={app.icon_url} size={24} />
              <span className="truncate">{app.name}</span>
              {app.id === appId && (
                <Check size={15} className="text-brand-bright" aria-hidden />
              )}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/**
 * The portal's navigation. On its own pages, Início and Aplicativos; inside
 * an app, the app (switchable) and its pages, folded into sections the way
 * the portal's apps are organised: its settings, its Arcade game, and the
 * documentation. On a phone, the portal's own pages are a row of links, and
 * an app's sections start folded but for the current page's.
 */
export function PortalSidebar({ lang }: { lang: UiLang }) {
  const pathname = usePathname();
  const t = (pt: string, en: string, es: string) => tri(lang, pt, en, es);
  const home = `/${lang}/developers/home`;
  const list = `/${lang}/developers/applications`;
  const appId = pathname.split("/")[4];
  const inApp = pathname.startsWith(`${list}/`) && UUID.test(appId ?? "");
  const hydrating = useHydrating();

  if (!inApp)
    return (
      <nav
        className="flex gap-1 overflow-x-auto md:flex-col"
        aria-label="Portal"
      >
        <NavLink href={home} icon={House} active={pathname === home}>
          {t("Início", "Home", "Inicio")}
        </NavLink>
        <NavLink href={list} icon={AppWindow} active={pathname === list}>
          {t("Aplicativos", "Applications", "Aplicaciones")}
        </NavLink>
      </nav>
    );

  const base = `${list}/${appId}`;
  const docs = `/${lang}/developers/docs`;
  const arcade = pathname.startsWith(`${base}/arcade`);
  return (
    <nav
      className="flex flex-col gap-3"
      aria-label={t("Aplicativo", "Application", "Aplicación")}
    >
      <NavLink href={list} icon={LayoutGrid} active={false}>
        {t("Aplicativos", "Applications", "Aplicaciones")}
      </NavLink>
      <AppSwitcher lang={lang} appId={appId} />
      {/* Only in the server's HTML, where the parser runs it before the
          sections below; a script React creates later would never run. */}
      {hydrating && (
        <script
          id="uloggd-portal-folds"
          dangerouslySetInnerHTML={{ __html: FOLDS_BOOTSTRAP }}
        />
      )}
      <div className="flex flex-col gap-2">
        <Section
          id="app"
          icon={Settings2}
          title={t("Visão geral", "Overview", "Visión general")}
          current={!arcade}
        >
          <NavLink href={base} nested active={pathname === base}>
            {t(
              "Informações gerais",
              "General information",
              "Información general",
            )}
          </NavLink>
          <NavLink
            href={`${base}/permissions`}
            nested
            active={pathname === `${base}/permissions`}
          >
            {t("Permissões", "Permissions", "Permisos")}
          </NavLink>
          <NavLink
            href={`${base}/keys`}
            nested
            active={pathname === `${base}/keys`}
          >
            {t("Chaves", "Keys", "Llaves")}
          </NavLink>
        </Section>
        <Section id="arcade" icon={Gamepad2} title="Arcade" current={arcade}>
          <NavLink
            href={`${base}/arcade`}
            nested
            active={pathname === `${base}/arcade`}
          >
            {t("Visão geral", "Overview", "Visión general")}
          </NavLink>
          <NavLink
            href={`${base}/arcade/listing`}
            nested
            active={pathname === `${base}/arcade/listing`}
          >
            {t("Página da loja", "Store page", "Página de la tienda")}
          </NavLink>
          <NavLink
            href={`${base}/arcade/releases`}
            nested
            active={pathname === `${base}/arcade/releases`}
          >
            {t("Lançamentos", "Releases", "Lanzamientos")}
          </NavLink>
          <NavLink
            href={`${base}/arcade/players`}
            nested
            active={pathname === `${base}/arcade/players`}
          >
            {t("Dados dos jogadores", "Player data", "Datos de los jugadores")}
          </NavLink>
          <NavLink
            href={`${base}/arcade/override`}
            nested
            active={pathname === `${base}/arcade/override`}
          >
            {t(
              "URL de desenvolvimento",
              "Development URL",
              "URL de desarrollo",
            )}
          </NavLink>
        </Section>
        {/* Its links leave for the documentation: never the section of the
            page being read. */}
        <Section
          id="resources"
          icon={Library}
          title={t("Recursos", "Resources", "Recursos")}
          current={false}
        >
          <NavLink href={docs} icon={BookOpen} active={false}>
            {t("Documentação", "Documentation", "Documentación")}
          </NavLink>
          <NavLink href={`${docs}/scopes`} icon={ShieldCheck} active={false}>
            {t("Escopos", "Scopes", "Permisos")}
          </NavLink>
          <NavLink
            href={`${docs}/authentication`}
            icon={KeyRound}
            active={false}
          >
            {t("Autenticação", "Authentication", "Autenticación")}
          </NavLink>
          <NavLink
            href={`${docs}/resources/identity`}
            icon={Braces}
            active={false}
          >
            {t("Referência da API", "API reference", "Referencia de la API")}
          </NavLink>
          <NavLink
            href={docsHref(lang, "arcade")}
            icon={Gamepad2}
            active={false}
          >
            {t("Guia do Arcade", "Arcade guide", "Guía de Arcade")}
          </NavLink>
        </Section>
      </div>
    </nav>
  );
}
