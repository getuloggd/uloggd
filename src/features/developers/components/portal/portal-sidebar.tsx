"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import {
  AppWindow,
  BookOpen,
  Braces,
  Check,
  ChevronDown,
  ChevronsUpDown,
  House,
  KeyRound,
  LayoutGrid,
  Library,
  Settings2,
  ShieldCheck,
} from "lucide-react";
import * as DropdownMenu from "@/components/ui/dropdown-menu";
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
        "flex min-h-10 flex-none items-center gap-3 rounded-10 px-3 text-14 no-underline transition-colors duration-(--motion-quick) focus-visible:outline-2 focus-visible:outline-brand-bright",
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

/** A heading that folds its links away, open by default. */
function Section({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(true);
  return (
    <div className="flex flex-col border-b border-line pb-2 last:border-b-0">
      <button
        type="button"
        className="flex min-h-11 cursor-pointer items-center gap-3 rounded-10 px-3 text-14 font-semibold text-fg transition-colors duration-(--motion-quick) hover:bg-quiet-hover"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        data-ui
      >
        <Icon size={18} aria-hidden />
        <span className="flex-1 text-left">{title}</span>
        <ChevronDown
          size={16}
          className={cn(
            "text-muted transition-transform duration-(--motion-quick)",
            open && "rotate-180",
          )}
          aria-hidden
        />
      </button>
      {/* Folds by its own height: the grid row animates from 0 to auto. */}
      <div
        className={cn(
          "grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none",
          open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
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
 * the portal's apps are organised. A row of links on a phone.
 */
export function PortalSidebar({ lang }: { lang: UiLang }) {
  const pathname = usePathname();
  const t = (pt: string, en: string, es: string) => tri(lang, pt, en, es);
  const home = `/${lang}/developers/home`;
  const list = `/${lang}/developers/applications`;
  const appId = pathname.split("/")[4];
  const inApp = pathname.startsWith(`${list}/`) && UUID.test(appId ?? "");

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
  return (
    <nav
      className="flex flex-col gap-3"
      aria-label={t("Aplicativo", "Application", "Aplicación")}
    >
      <NavLink href={list} icon={LayoutGrid} active={false}>
        {t("Aplicativos", "Applications", "Aplicaciones")}
      </NavLink>
      <AppSwitcher lang={lang} appId={appId} />
      <div className="flex flex-col gap-2">
        <Section
          icon={Settings2}
          title={t("Visão geral", "Overview", "Visión general")}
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
        <Section icon={Library} title={t("Recursos", "Resources", "Recursos")}>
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
        </Section>
      </div>
    </nav>
  );
}
