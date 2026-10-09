"use client";

import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import {
  ArrowRight,
  BookOpen,
  Braces,
  KeyRound,
  Plus,
  ShieldCheck,
} from "lucide-react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { RelativeTime } from "@/components/shared/relative-time";
import { IconTile } from "@/components/shared/page-sections";
import { AppIcon } from "./app-icon";
import { usePortalData } from "./portal-data";
import { NewAppDialog } from "./new-app-dialog";
import { portalCard, portalPrimary, portalSecondary } from "./portal-ui";

/**
 * The portal's home: a welcome, the apps changed most recently, to pick up
 * where you left off, and the ways into the documentation.
 */
export function PortalHome({ lang }: { lang: UiLang }) {
  const { me, apps: loaded } = usePortalData();
  const apps = loaded ?? [];
  const name = me ? me.display_name || me.username || "" : "";
  const t = (pt: string, en: string, es: string) => tri(lang, pt, en, es);
  const recent = apps.slice(0, 4);
  const docs = `/${lang}/developers/docs`;

  const guides: {
    icon: LucideIcon;
    title: string;
    body: string;
    href: string;
  }[] = [
    {
      icon: BookOpen,
      title: t(
        "Comece pela visão geral",
        "Start with the overview",
        "Empieza por la visión general",
      ),
      body: t(
        "O que uma chave pode fazer, a primeira requisição e o formato de toda resposta.",
        "What a key can do, the first request and the shape of every answer.",
        "Lo que puede hacer una llave, la primera petición y el formato de toda respuesta.",
      ),
      href: docs,
    },
    {
      icon: ShieldCheck,
      title: t(
        "Escolha as permissões certas",
        "Choose the right permissions",
        "Elige los permisos correctos",
      ),
      body: t(
        "Cada escopo, o que ele libera e por que pedir só o necessário.",
        "Each scope, what it opens and why to ask only for what you need.",
        "Cada permiso, lo que habilita y por qué pedir solo lo necesario.",
      ),
      href: `${docs}/scopes`,
    },
    {
      icon: KeyRound,
      title: t("Autenticação", "Authentication", "Autenticación"),
      body: t(
        "O cabeçalho, o formato do token e o que cada recusa quer dizer.",
        "The header, the token's shape and what each refusal means.",
        "El encabezado, el formato del token y lo que significa cada rechazo.",
      ),
      href: `${docs}/authentication`,
    },
    {
      icon: Braces,
      title: t("Referência da API", "API reference", "Referencia de la API"),
      body: t(
        "Todos os recursos e endpoints, com parâmetros e limites.",
        "Every resource and endpoint, with parameters and limits.",
        "Todos los recursos y endpoints, con parámetros y límites.",
      ),
      href: `${docs}/resources/identity`,
    },
  ];

  return (
    <div className="flex flex-col gap-12">
      <h1 className="text-[clamp(1.75rem,3.4vw,2.25rem)] leading-[1.1] font-[740] tracking-[-0.035em] text-fg">
        {t("Boas-vindas", "Welcome", "Bienvenida")}
        {name ? `, ${name}` : ""}
      </h1>

      <section className="flex flex-col gap-4" aria-labelledby="portal-recent">
        <div className="flex items-center justify-between gap-3">
          <h2
            id="portal-recent"
            className="text-20 font-[700] tracking-[-0.02em] text-fg"
          >
            {t(
              "Continue de onde parou",
              "Pick up where you left off",
              "Continúa donde lo dejaste",
            )}
          </h2>
          {loaded !== null && apps.length > 0 && (
            <Link
              className={cn(portalSecondary, "min-h-9 px-3")}
              href={`/${lang}/developers/applications`}
              data-ui
            >
              {t("Aplicativos", "Applications", "Aplicaciones")}
              <ArrowRight size={14} aria-hidden />
            </Link>
          )}
        </div>
        {loaded === null ? (
          <ul className="grid gap-3 lg:grid-cols-2" aria-busy="true">
            {[0, 1].map((index) => (
              <li
                key={index}
                className={cn(portalCard, "flex items-center gap-4 p-4")}
              >
                <span className="skeleton-block size-16 rounded-[22%]" />
                <span className="flex flex-1 flex-col gap-2">
                  <span className="skeleton-block h-4 w-32 rounded-4" />
                  <span className="skeleton-block h-3 w-48 rounded-4" />
                </span>
              </li>
            ))}
          </ul>
        ) : recent.length === 0 ? (
          <div
            className={cn(
              portalCard,
              "flex flex-col items-start gap-4 p-6 sm:flex-row sm:items-center sm:justify-between",
            )}
          >
            <p className="max-w-[520px] text-14 leading-relaxed text-dim">
              {t(
                "Você ainda não tem aplicativos. Um aplicativo guarda as chaves e as permissões da sua integração.",
                "You have no apps yet. An app holds your integration's keys and permissions.",
                "Aún no tienes aplicaciones. Una aplicación guarda las llaves y los permisos de tu integración.",
              )}
            </p>
            <NewAppDialog lang={lang} appCount={0}>
              <button
                type="button"
                className={cn(portalPrimary, "flex-none")}
                data-ui
              >
                <Plus size={16} aria-hidden />
                {t("Novo aplicativo", "New application", "Nueva aplicación")}
              </button>
            </NewAppDialog>
          </div>
        ) : (
          <ul className="grid gap-3 lg:grid-cols-2">
            {recent.map((app) => (
              <li
                key={app.id}
                className={cn(portalCard, "flex items-center gap-4 p-4")}
              >
                <AppIcon name={app.name} iconUrl={app.icon_url} size={64} />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="truncate text-15 font-semibold text-fg">
                    {app.name}
                  </span>
                  <span className="text-12 text-muted">
                    {t("Alterado ", "Changed ", "Cambiada ")}
                    <RelativeTime value={app.updated_at} lang={lang} />
                    {" · "}
                    {app.active_keys === 1
                      ? t("1 chave", "1 key", "1 llave")
                      : t(
                          `${app.active_keys} chaves`,
                          `${app.active_keys} keys`,
                          `${app.active_keys} llaves`,
                        )}
                  </span>
                </div>
                <Link
                  className={cn(portalPrimary, "flex-none")}
                  href={`/${lang}/developers/applications/${app.id}`}
                  data-ui
                >
                  {t("Abrir", "Open", "Abrir")}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-4" aria-labelledby="portal-guides">
        <h2
          id="portal-guides"
          className="text-20 font-[700] tracking-[-0.02em] text-fg"
        >
          {t(
            "Para construir com o uloggd",
            "To build with uloggd",
            "Para construir con uloggd",
          )}
        </h2>
        <ul className="grid gap-3 sm:grid-cols-2">
          {guides.map((guide) => (
            <li key={guide.href}>
              <Link
                className={cn(
                  portalCard,
                  "flex h-full gap-4 p-5 text-fg no-underline transition-colors duration-(--motion-quick) hover:border-brand/40 hover:bg-hover hover:text-fg focus-visible:outline-2 focus-visible:outline-brand-bright",
                )}
                href={guide.href}
                data-ui
              >
                <IconTile icon={guide.icon} />
                <span className="flex min-w-0 flex-col gap-1">
                  <span className="text-15 font-semibold">{guide.title}</span>
                  <span className="text-13 leading-relaxed text-dim">
                    {guide.body}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
