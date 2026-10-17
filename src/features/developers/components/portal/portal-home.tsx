"use client";

import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import {
  ArrowRight,
  BookOpen,
  Braces,
  ChevronRight,
  Gamepad2,
  KeyRound,
  Package,
  Plus,
  ShieldCheck,
} from "lucide-react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { RelativeTime } from "@/components/shared/relative-time";
import { IconTile, PageHeader } from "@/components/shared/page-sections";
import { LoadError } from "@/components/ui/load-error";
import { statusPillClass } from "@/components/ui/status-pill";
import type { DeveloperApp } from "@/features/developers/app-types";
import type { ArcadeOwnerSummary } from "@/features/arcade/contracts";
import {
  arcadeStatusLabel,
  arcadeStatusTone,
} from "@/features/arcade/components/moderation/arcade-labels";
import { arcadeNextStep } from "@/features/arcade/components/portal/next-step";
import { docsHref } from "@/features/docs/docs-links";
import { AppIcon } from "./app-icon";
import { usePortalData, type PortalAccount } from "./portal-data";
import { NewAppDialog } from "./new-app-dialog";
import {
  portalCard,
  portalPrimary,
  portalSecondary,
  portalSectionTitle,
} from "./portal-ui";

/** A row of the home's lists: an outline on the page, lit on hover. */
const row = cn(
  portalCard,
  "flex min-w-0 items-center gap-4 p-4 text-fg no-underline transition-colors duration-(--motion-quick) hover:border-line-strong hover:bg-quiet-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-bright",
);

/** An Arcade game's state as a pill: a blocked game is never "No ar". */
export function ArcadeStatePill({
  lang,
  arcade,
}: {
  lang: UiLang;
  arcade: ArcadeOwnerSummary;
}) {
  const flagged = arcade.notice === "flagged";
  return (
    <span
      className={statusPillClass({
        tone: flagged ? "danger" : arcadeStatusTone(arcade.status),
      })}
      data-arcade-status={arcade.status}
      data-arcade-flagged={flagged || undefined}
    >
      {flagged
        ? tri(lang, "Bloqueado", "Blocked", "Bloqueado")
        : arcadeStatusLabel(arcade.status, lang)}
    </span>
  );
}

/**
 * One app's game on Arcade, on the home: where it stands and the one thing
 * to do next, with the way there. The button goes beside the sentence only
 * when the row itself is wide enough (a container query: two rows share a
 * line from `lg`, and the sidebar takes its part from `md`); otherwise it
 * takes the row's width under it.
 */
export function ArcadeGameRow({
  lang,
  app,
  arcade,
}: {
  lang: UiLang;
  app: Pick<DeveloperApp, "id" | "name" | "icon_url">;
  arcade: ArcadeOwnerSummary;
}) {
  const step = arcadeNextStep(arcade);
  const [pt, en, es] = step.text;
  const [labelPt, labelEn, labelEs] = step.action.label;
  return (
    <li
      className={cn(portalCard, "@container/row min-w-0")}
      data-arcade-row={app.id}
      data-next-step={step.key}
    >
      <div className="flex min-w-0 flex-col gap-3 p-4 @min-[30rem]/row:flex-row @min-[30rem]/row:items-center @min-[30rem]/row:gap-4">
        <div className="flex min-w-0 flex-1 items-start gap-3.5">
          <AppIcon name={app.name} iconUrl={app.icon_url} size={44} />
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <span className="min-w-0 truncate text-15 font-semibold text-fg">
                {app.name}
              </span>
              <ArcadeStatePill lang={lang} arcade={arcade} />
            </span>
            <p className="text-13 leading-relaxed text-pretty text-dim">
              {tri(lang, pt, en, es)}
            </p>
          </div>
        </div>
        <Link
          className={cn(
            portalSecondary,
            "w-full flex-none @min-[30rem]/row:w-auto",
          )}
          href={step.action.href(lang, app.id)}
          data-next-step-action={step.action.place}
          data-ui
        >
          {tri(lang, labelPt, labelEn, labelEs)}
        </Link>
      </div>
    </li>
  );
}

/**
 * The part of the home the apps list decides, while the list is on its way,
 * drawn by the route's `loading.tsx` and by the page itself, so the two
 * cannot drift: the apps to pick up again, under their heading's 36px row,
 * as an account with one app or two has them (one card on a phone and a
 * tablet, where each app is a row of its own; two side by side from `lg`,
 * where one or two make the same row). Nothing is kept for the Arcade
 * section: most accounts have no game, and it appears only once the list
 * says there is one. The guides under it are static, so they are drawn at
 * once rather than waited for (`PortalGuides`).
 */
export function PortalHomeSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-hidden>
      <span className="flex h-9 items-center">
        <span className="skeleton-block h-4.5 w-52 rounded-6" />
      </span>
      <span className="grid gap-3 lg:grid-cols-2">
        {[0, 1].map((index) => (
          <span
            key={index}
            className={cn(
              portalCard,
              "items-center gap-4 p-4",
              index === 0 ? "flex" : "hidden lg:flex",
            )}
          >
            <span className="skeleton-block size-14 flex-none rounded-[22%]" />
            <span className="flex min-w-0 flex-1 flex-col gap-2">
              <span className="skeleton-block h-4 w-32 max-w-full rounded-4" />
              <span className="skeleton-block h-3 w-48 max-w-full rounded-4" />
            </span>
          </span>
        ))}
      </span>
    </div>
  );
}

/**
 * The ways into the documentation, the home's last section. Static links
 * that need nothing read, so the page draws them from the first paint
 * whatever the apps list is doing, and the route's wait state draws the
 * same section in the same place.
 */
export function PortalGuides({ lang }: { lang: UiLang }) {
  const t = (pt: string, en: string, es: string) => tri(lang, pt, en, es);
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
      href: docsHref(lang, ""),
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
      href: docsHref(lang, "scopes"),
    },
    {
      icon: KeyRound,
      title: t("Autenticação", "Authentication", "Autenticación"),
      body: t(
        "O cabeçalho, o formato do token e o que cada recusa quer dizer.",
        "The header, the token's shape and what each refusal means.",
        "El encabezado, el formato del token y lo que significa cada rechazo.",
      ),
      href: docsHref(lang, "authentication"),
    },
    {
      icon: Braces,
      title: t("Referência da API", "API reference", "Referencia de la API"),
      body: t(
        "Todos os recursos e endpoints, com parâmetros e limites.",
        "Every resource and endpoint, with parameters and limits.",
        "Todos los recursos y endpoints, con parámetros y límites.",
      ),
      href: docsHref(lang, "resources/identity"),
    },
    {
      icon: Gamepad2,
      title: t(
        "Publique um jogo no Arcade",
        "Publish a game on Arcade",
        "Publica un juego en Arcade",
      ),
      body: t(
        "Hospedagem, o SDK, a identidade e a revisão, do primeiro build ao ar. Prévia só para convidados.",
        "Hosting, the SDK, identity and review, from the first build to live. Invite-only preview.",
        "Alojamiento, el SDK, la identidad y la revisión, del primer build a publicado. Vista previa solo con invitación.",
      ),
      href: docsHref(lang, "arcade"),
    },
    {
      icon: Package,
      title: t("O SDK do Arcade", "The Arcade SDK", "El SDK de Arcade"),
      body: t(
        "Cada comando, evento e erro do @uloggd/arcade-sdk, e o simulador para desenvolver offline.",
        "Every command, event and error of @uloggd/arcade-sdk, and the mock for offline development.",
        "Cada comando, evento y error de @uloggd/arcade-sdk, y el simulador para desarrollar sin conexión.",
      ),
      href: docsHref(lang, "arcade/sdk"),
    },
  ];

  return (
    <section className="flex flex-col gap-4" aria-labelledby="portal-guides">
      <h2 id="portal-guides" className={portalSectionTitle}>
        {t(
          "Para construir com o uloggd",
          "To build with uloggd",
          "Para construir con uloggd",
        )}
      </h2>
      {/* Two to a line wherever the page is wide enough for them: not
          from `md` to `lg`, where the sidebar takes its part. */}
      <ul className="grid gap-3 sm:grid-cols-2 md:grid-cols-1 lg:grid-cols-2">
        {guides.map((guide) => (
          <li key={guide.href} className="min-w-0">
            <Link
              className={cn(row, "h-full items-start gap-4 p-5")}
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
  );
}

/**
 * The portal's home: a welcome, the apps changed most recently, to pick up
 * where you left off, where each Arcade game stands and what it needs next,
 * and the ways into the documentation.
 */
export function PortalHome({ lang }: { lang: UiLang }) {
  const { me, apps, failed, reloadApps } = usePortalData();
  return (
    <PortalHomeView
      lang={lang}
      me={me}
      apps={apps}
      failed={failed}
      onRetry={() => void reloadApps()}
    />
  );
}

/** The home as drawn from what the portal read: `apps` is null while it is on its way. */
export function PortalHomeView({
  lang,
  me,
  apps: loaded,
  failed,
  onRetry,
}: {
  lang: UiLang;
  me: PortalAccount | null;
  apps: DeveloperApp[] | null;
  failed: boolean;
  onRetry: () => void;
}) {
  const apps = loaded ?? [];
  const name = me ? me.display_name || me.username || "" : "";
  const t = (pt: string, en: string, es: string) => tri(lang, pt, en, es);
  const recent = apps.slice(0, 4);
  const games = apps.flatMap((app) =>
    app.arcade ? [{ app, arcade: app.arcade }] : [],
  );
  const welcome = (
    <PageHeader
      title={
        <>
          {t("Boas-vindas", "Welcome", "Bienvenida")}
          {name ? `, ${name}` : ""}
        </>
      }
    />
  );

  // The guides need nothing read: only what the list decides waits for it.
  if (loaded === null && !failed)
    return (
      <div className="flex flex-col gap-10">
        {welcome}
        <PortalHomeSkeleton />
        <PortalGuides lang={lang} />
      </div>
    );

  return (
    <div className="flex flex-col gap-10">
      {welcome}

      <section className="flex flex-col gap-4" aria-labelledby="portal-recent">
        <div className="flex min-h-9 items-center justify-between gap-3">
          <h2 id="portal-recent" className={portalSectionTitle}>
            {t(
              "Continue de onde parou",
              "Pick up where you left off",
              "Continúa donde lo dejaste",
            )}
          </h2>
          {apps.length > 0 && (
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
              <li key={app.id} className="min-w-0">
                <Link
                  className={row}
                  href={`/${lang}/developers/applications/${app.id}`}
                  data-ui
                >
                  <AppIcon name={app.name} iconUrl={app.icon_url} size={56} />
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="truncate text-15 font-semibold">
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
                  </span>
                  <ChevronRight
                    size={18}
                    className="flex-none text-muted"
                    aria-hidden
                  />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Only once the list says there is a game: most accounts have none,
          so nothing is kept for it while the list is on its way. */}
      {games.length > 0 && (
        <section
          className="flex flex-col gap-4"
          aria-labelledby="portal-arcade"
          data-portal-arcade
        >
          <h2 id="portal-arcade" className={portalSectionTitle}>
            {t(
              "Seus jogos no Arcade",
              "Your Arcade games",
              "Tus juegos en Arcade",
            )}
          </h2>
          <ul className="grid gap-3 lg:grid-cols-2">
            {games.map(({ app, arcade }) => (
              <ArcadeGameRow
                key={app.id}
                lang={lang}
                app={app}
                arcade={arcade}
              />
            ))}
          </ul>
        </section>
      )}

      <PortalGuides lang={lang} />
    </div>
  );
}
