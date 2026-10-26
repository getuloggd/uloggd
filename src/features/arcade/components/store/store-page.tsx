import Image from "next/image";
import Link from "next/link";
import {
  ExternalLink,
  Globe,
  LogIn,
  Mail,
  MonitorSmartphone,
  Play,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import {
  primaryActionClass,
  secondaryActionClass,
  sectionTitleClass,
} from "@/components/shared/page-sections";
import { eyebrowClass } from "@/components/ui/eyebrow";
import {
  arcadePlayHref,
  arcadeStoreHref,
} from "@/features/arcade/arcade-links";
import { arcadeCountryName } from "@/features/arcade/consent";
import type { AppPage } from "@/features/arcade/contracts";
import {
  arcadeCapabilityWords,
  arcadeNothingRequested,
  arcadeScopeWords,
} from "@/features/arcade/scopes";
import { getMediaUrl } from "@/features/media/media-url";
import { arcadeTagLabel } from "@/features/arcade/tags";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { ArcadeIcon } from "../common/arcade-icon";
import { ArcadePlayAnchor } from "../common/play-anchor";
import { ArcadeRatingBadge, arcadeRatingText } from "../common/rating-badge";
import {
  ARCADE_EXTERNAL_REL,
  arcadeAsciiHost,
  arcadeExternalLink,
} from "../common/urls";
import { arcadeColumnClass } from "./directory";
import { StoreReport } from "./store-report";
import { StoreReviewed } from "./store-reviewed";
import {
  arcadeDescription,
  arcadeOrientationLabel,
  arcadePlatformLabel,
} from "./store-words";

/** The store page as the API answers it; `app_id` names the game in a report. */
export type StoreApp = AppPage & { app_id?: string };

const cardClass =
  "flex min-w-0 flex-col gap-3 rounded-12 border border-line bg-panel p-4 sm:p-5";
/**
 * A card's title is the site's section title (`sectionTitleClass`, 17px and
 * 18px from 621px), as the game page titles its own "Sobre o jogo"; this is
 * its line's size while the page loads.
 */
const cardTitleLine = "text-17 sm:text-18";
const linkClass =
  "inline-flex min-w-0 items-center gap-1.5 font-semibold text-brand-bright underline decoration-(--underline-quiet) underline-offset-3 hover:decoration-current";

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 gap-0.5">
      <dt className={eyebrowClass}>{label}</dt>
      <dd className="m-0 text-13 text-fg">{children}</dd>
    </div>
  );
}

/** A link to the developer's site: https only, its host in ASCII beside it. */
function DeveloperLink({
  href,
  label,
}: {
  href: string | null;
  label: string;
}) {
  const link = arcadeExternalLink(href);
  if (!link) return null;
  return (
    <li className="min-w-0">
      <a
        href={link.href}
        target="_blank"
        rel={ARCADE_EXTERNAL_REL}
        className={cn(linkClass, "text-13")}
        data-ui
      >
        <span className="min-w-0 wrap-anywhere">
          {label}
          <span className="font-normal text-muted"> ({link.host})</span>
        </span>
        <ExternalLink size={13} aria-hidden className="flex-none" />
      </a>
    </li>
  );
}

function Permission({
  icon: Icon,
  title,
  detail,
}: {
  icon: LucideIcon;
  title: string;
  detail: string;
}) {
  return (
    <li className="flex min-w-0 items-start gap-3 rounded-10 border border-edge bg-raised px-3 py-2.5">
      <Icon
        size={16}
        aria-hidden
        className="mt-0.5 flex-none text-brand-bright"
      />
      <span className="grid min-w-0 gap-0.5">
        <strong className="text-13 font-[620] text-fg">{title}</strong>
        {detail && (
          <span className="text-12 leading-snug text-dim">{detail}</span>
        )}
      </span>
    </li>
  );
}

/**
 * A game's store page (`arcade.md` 2.1), drawn only from the approved
 * listing snapshot the API answers, never from the developer's app.
 *
 * Everything a developer typed is shown as text: the description keeps its
 * line breaks and nothing else, links are https only with their host in
 * ASCII, and the host the game runs on is said in words next to what that
 * means for the player's IP address. Jogar is a plain anchor, because the
 * player is entered by a full load.
 */
export function ArcadeStorePage({
  app,
  lang,
  signedIn,
  contactEmail,
}: {
  app: StoreApp;
  lang: UiLang;
  signedIn: boolean;
  contactEmail: string;
}) {
  const host = arcadeAsciiHost(app.host);
  const description = arcadeDescription(app.description, lang);
  // An email address or an https page; anything else is shown as text.
  const contact = app.privacy_contact.trim();
  const contactIsEmail = /^[^\s@<>"?&]+@[^\s@<>"?&]+\.[^\s@<>"?&]+$/.test(
    contact,
  );
  const contactPage = contactIsEmail ? null : arcadeExternalLink(contact);
  const permissions = [
    ...app.scopes.map((scope) => ({
      key: `scope:${scope}`,
      icon: ShieldCheck,
      ...arcadeScopeWords(scope, lang),
    })),
    ...app.capabilities.map((capability) => ({
      key: `capability:${capability}`,
      icon: MonitorSmartphone,
      ...arcadeCapabilityWords(capability, lang),
    })),
  ];

  return (
    <main className={arcadeColumnClass}>
      <header className="flex min-w-0 flex-col gap-5">
        {app.cover_url && (
          <div className="relative aspect-video w-full overflow-hidden rounded-16 border border-line bg-raised sm:aspect-[21/8]">
            <Image
              src={getMediaUrl(app.cover_url)}
              alt=""
              fill
              priority
              sizes="(min-width: 1024px) 80vw, 100vw"
              className="object-cover"
            />
          </div>
        )}
        <div className="flex min-w-0 flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <ArcadeIcon src={app.icon_url} size={64} />
            <div className="grid min-w-0 gap-1.5">
              <h1 className="m-0 text-[clamp(1.5rem,3.2vw,2.25rem)] leading-[1.1] font-[740] tracking-[-0.035em] wrap-anywhere text-fg">
                {app.name}
              </h1>
              <p className="m-0 text-14 leading-snug text-pretty wrap-anywhere text-dim sm:text-15">
                {app.tagline}
              </p>
              {/* No dot between the rating and who made it: on a phone the
                  line wraps there, and the dot was left hanging at the end
                  of the first line. The wider gap and "por" separate them. */}
              <p className="m-0 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-12 text-muted">
                <span className="flex min-w-0 items-center gap-2">
                  <ArcadeRatingBadge
                    rating={app.age_rating}
                    lang={lang}
                    size={22}
                    decorative
                  />
                  <span className="min-w-0">
                    {arcadeRatingText(app.age_rating, lang)}
                  </span>
                </span>
                <span className="min-w-0 wrap-anywhere">
                  {tri(lang, "por ", "by ", "por ")}
                  {app.controller_name}
                </span>
              </p>
            </div>
          </div>
          <div className="flex flex-none flex-col gap-2 sm:flex-row">
            {signedIn ? (
              <ArcadePlayAnchor
                href={arcadePlayHref(lang, app.slug)}
                className={cn(primaryActionClass, "w-full px-6 sm:w-auto")}
                data-arcade-play
              >
                <Play size={16} aria-hidden />
                {tri(lang, "Jogar", "Play", "Jugar")}
              </ArcadePlayAnchor>
            ) : (
              <Link
                href={`/${lang}/login?next=${encodeURIComponent(arcadeStoreHref(lang, app.slug))}`}
                className={cn(primaryActionClass, "w-full px-6 sm:w-auto")}
                data-ui
              >
                <LogIn size={16} aria-hidden />
                {tri(
                  lang,
                  "Entrar para jogar",
                  "Sign in to play",
                  "Inicia sesión para jugar",
                )}
              </Link>
            )}
          </div>
        </div>
      </header>

      <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(300px,360px)] lg:items-start">
        <div className="flex min-w-0 flex-col gap-6">
          {app.screenshots.length > 0 && (
            <section
              className="flex min-w-0 flex-col gap-3"
              aria-labelledby="arcade-shots-title"
            >
              <h2 id="arcade-shots-title" className={sectionTitleClass}>
                {tri(lang, "Imagens", "Screenshots", "Imágenes")}
              </h2>
              <ul className="m-0 flex min-w-0 list-none snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain p-0 pb-1 [scrollbar-width:thin]">
                {app.screenshots.map((shot, index) => (
                  <li
                    key={shot}
                    className="relative aspect-video w-[min(82%,440px)] flex-none snap-start overflow-hidden rounded-12 border border-line bg-raised"
                  >
                    <Image
                      src={getMediaUrl(shot)}
                      alt={tri(
                        lang,
                        `Imagem ${index + 1} de ${app.name}`,
                        `Screenshot ${index + 1} of ${app.name}`,
                        `Imagen ${index + 1} de ${app.name}`,
                      )}
                      fill
                      sizes="440px"
                      className="object-cover"
                    />
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className={cardClass} aria-labelledby="arcade-about-title">
            <h2 id="arcade-about-title" className={sectionTitleClass}>
              {tri(lang, "Sobre o jogo", "About the game", "Sobre el juego")}
            </h2>
            {description && (
              <p className="m-0 text-14 leading-relaxed whitespace-pre-line wrap-anywhere text-dim">
                {description}
              </p>
            )}
            {app.tags.length > 0 && (
              <ul
                className="m-0 flex list-none flex-wrap gap-1.5 p-0"
                aria-label={tri(lang, "Etiquetas", "Tags", "Etiquetas")}
              >
                {app.tags.map((tag) => (
                  <li
                    key={tag}
                    className="max-w-full truncate rounded-full border border-line bg-raised px-2.5 py-1 text-11 font-semibold text-dim"
                  >
                    {arcadeTagLabel(tag, lang)}
                  </li>
                ))}
              </ul>
            )}
            <dl className="m-0 grid gap-3 border-t border-line pt-3 sm:grid-cols-3">
              <Fact
                label={tri(lang, "Plataformas", "Platforms", "Plataformas")}
              >
                {app.platforms
                  .map((platform) => arcadePlatformLabel(platform, lang))
                  .join(", ")}
              </Fact>
              <Fact label={tri(lang, "Tela", "Screen", "Pantalla")}>
                {arcadeOrientationLabel(app.orientation, lang)}
              </Fact>
              <Fact
                label={tri(
                  lang,
                  "Classificação",
                  "Age rating",
                  "Clasificación",
                )}
              >
                {app.age_rating === "L" ? "L" : `${app.age_rating}+`}
              </Fact>
            </dl>
          </section>
        </div>

        <aside className="flex min-w-0 flex-col gap-4">
          <section className={cardClass} aria-labelledby="arcade-who-title">
            <h2 id="arcade-who-title" className={sectionTitleClass}>
              {tri(
                lang,
                "Quem é responsável",
                "Who is responsible",
                "Quién es responsable",
              )}
            </h2>
            <p className="m-0 grid gap-0.5 text-13">
              <strong className="font-[620] wrap-anywhere text-fg">
                {app.controller_name}
              </strong>
              <span className="text-dim">
                {arcadeCountryName(app.controller_country, lang)}
              </span>
            </p>
            {contact && (
              <p className="m-0 flex min-w-0 items-start gap-2 text-12 text-dim">
                <Mail size={14} aria-hidden className="mt-0.5 flex-none" />
                <span className="min-w-0 wrap-anywhere">
                  {tri(
                    lang,
                    "Contato de privacidade: ",
                    "Privacy contact: ",
                    "Contacto de privacidad: ",
                  )}
                  {contactIsEmail ? (
                    <a href={`mailto:${contact}`} className={linkClass} data-ui>
                      {contact}
                    </a>
                  ) : contactPage ? (
                    <a
                      href={contactPage.href}
                      target="_blank"
                      rel={ARCADE_EXTERNAL_REL}
                      className={linkClass}
                      data-ui
                    >
                      {contactPage.host}
                    </a>
                  ) : (
                    contact
                  )}
                </span>
              </p>
            )}
            <ul className="m-0 grid list-none gap-1.5 p-0">
              <DeveloperLink
                href={app.privacy_url}
                label={tri(
                  lang,
                  "Política de privacidade",
                  "Privacy policy",
                  "Política de privacidad",
                )}
              />
              <DeveloperLink
                href={app.terms_url}
                label={tri(lang, "Termos", "Terms", "Términos")}
              />
              <DeveloperLink
                href={app.support_url}
                label={tri(lang, "Suporte", "Support", "Soporte")}
              />
            </ul>
            <div className="flex min-w-0 flex-col gap-1.5 rounded-10 border border-edge bg-raised px-3 py-2.5">
              <p className="m-0 flex min-w-0 items-center gap-2 text-13 text-fg">
                <Globe
                  size={15}
                  aria-hidden
                  className="flex-none text-brand-bright"
                />
                <span className="min-w-0 wrap-anywhere">
                  {tri(lang, "Hospedado por ", "Hosted by ", "Alojado en ")}
                  <strong className="font-[650]" data-arcade-store-host>
                    {host}
                  </strong>
                </span>
              </p>
              <p className="m-0 text-12 leading-snug text-dim">
                {tri(
                  lang,
                  "Ao jogar, seu navegador se conecta ao servidor do desenvolvedor, que recebe seu endereço IP.",
                  "When you play, your browser connects to the developer's server, which receives your IP address.",
                  "Al jugar, tu navegador se conecta al servidor del desarrollador, que recibe tu dirección IP.",
                )}
              </p>
            </div>
          </section>

          <section className={cardClass} aria-labelledby="arcade-asks-title">
            <h2 id="arcade-asks-title" className={sectionTitleClass}>
              {tri(
                lang,
                "O que este jogo pode pedir",
                "What this game can ask for",
                "Lo que este juego puede pedir",
              )}
            </h2>
            {permissions.length > 0 ? (
              <ul className="m-0 grid list-none gap-2 p-0">
                {permissions.map(({ key, ...words }) => (
                  <Permission key={key} {...words} />
                ))}
              </ul>
            ) : (
              <p className="m-0 text-13 leading-relaxed text-dim">
                {arcadeNothingRequested(lang)}
              </p>
            )}
            <StoreReviewed value={app.reviewed_at} lang={lang} />
          </section>

          <section className={cardClass} aria-labelledby="arcade-report-title">
            <h2 id="arcade-report-title" className={sectionTitleClass}>
              {tri(
                lang,
                "Algo errado com este jogo?",
                "Something wrong with this game?",
                "¿Algo mal con este juego?",
              )}
            </h2>
            {signedIn && app.app_id ? (
              <>
                <p className="m-0 text-12 leading-snug text-dim">
                  {tri(
                    lang,
                    "Se ele pedir sua senha, mandar você rodar algo ou instalar um programa, ou não for o que diz, denuncie.",
                    "If it asks for your password, tells you to run something or install a program, or is not what it says, report it.",
                    "Si te pide la contraseña, te manda ejecutar algo o instalar un programa, o no es lo que dice, denúncialo.",
                  )}
                </p>
                <StoreReport
                  lang={lang}
                  appId={app.app_id}
                  name={app.name}
                  className={cn(secondaryActionClass, "self-start")}
                />
              </>
            ) : (
              <p className="m-0 text-12 leading-snug text-dim">
                {signedIn
                  ? tri(
                      lang,
                      "Para denunciar este jogo, escreva para ",
                      "To report this game, write to ",
                      "Para denunciar este juego, escribe a ",
                    )
                  : tri(
                      lang,
                      "Para denunciar este jogo, entre na sua conta ou escreva para ",
                      "To report this game, sign in or write to ",
                      "Para denunciar este juego, inicia sesión o escribe a ",
                    )}
                <a
                  href={`mailto:${contactEmail}`}
                  className={linkClass}
                  data-ui
                >
                  {contactEmail}
                </a>
                .
              </p>
            )}
          </section>
        </aside>
      </div>
    </main>
  );
}

/**
 * One line of text, waiting: a box as tall as the line (the site's 1.5, or
 * the `line` given) at the text's own size, with the bar inside it.
 */
function LineSkeleton({
  text,
  bar,
  line,
}: {
  text: string;
  bar: string;
  line?: string;
}) {
  return (
    <span className={cn("flex h-[1.5em] items-center", text, line)}>
      <span className={cn("skeleton-block max-w-full", bar)} />
    </span>
  );
}

/**
 * A store page while it loads, as the smallest page a game can have: no
 * cover and no screenshots, which are optional and drawn only when a game
 * has them, so a placeholder for them made every page without them jump up
 * by the cover's height when it landed. Then the identity row with Jogar,
 * "Sobre o jogo" and the three cards beside it, every line in a box of its
 * own height.
 */
export function ArcadeStoreSkeleton() {
  return (
    <main className={arcadeColumnClass} aria-busy="true" aria-hidden>
      <span className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <span className="flex min-w-0 items-start gap-4">
          <span className="skeleton-block size-16 flex-none rounded-[22%]" />
          <span className="grid min-w-0 gap-1.5">
            <LineSkeleton
              text="text-[clamp(1.5rem,3.2vw,2.25rem)]"
              line="h-[1.1em]"
              bar="h-[0.8em] w-56 rounded-8"
            />
            <LineSkeleton
              text="text-14 sm:text-15"
              line="h-[1.375em]"
              bar="h-3.5 w-64"
            />
            {/* The rating and who made it, which share a line from 621px
                and wrap to two on a phone. */}
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="flex items-center gap-2">
                <span className="skeleton-block size-5.5 flex-none rounded-4" />
                <span className="skeleton-block h-3 w-36" />
              </span>
              <LineSkeleton text="text-12" bar="h-3 w-28" />
            </span>
          </span>
        </span>
        <span className="skeleton-block h-11 w-full flex-none rounded-10 sm:w-32" />
      </span>
      <span className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(300px,360px)] lg:items-start">
        <span className={cardClass}>
          <LineSkeleton text={cardTitleLine} bar="h-4 w-32" />
          <span className="block">
            <LineSkeleton
              text="text-14"
              line="h-[1.625em]"
              bar="h-3.5 w-full"
            />
            <LineSkeleton
              text="text-14"
              line="h-[1.625em]"
              bar="h-3.5 w-[72%]"
            />
          </span>
          {/* Platforms, screen and age rating: stacked on a phone, side by
              side from 621px, each label's line in the label's own class. */}
          <span className="grid gap-3 border-t border-line pt-3 sm:grid-cols-3">
            {["w-36", "w-28", "w-8"].map((width) => (
              <span key={width} className="grid gap-0.5">
                <LineSkeleton text={eyebrowClass} bar="h-2.5 w-20" />
                <LineSkeleton text="text-13" bar={cn("h-3.5", width)} />
              </span>
            ))}
          </span>
        </span>
        <span className="flex flex-col gap-4">
          <span className={cardClass}>
            <LineSkeleton text={cardTitleLine} bar="h-4 w-40" />
            <span className="grid gap-0.5">
              <LineSkeleton text="text-13" bar="h-3.5 w-32" />
              <LineSkeleton text="text-13" bar="h-3 w-16" />
            </span>
            <span className="block">
              <LineSkeleton text="text-12" bar="h-3 w-36" />
              <LineSkeleton text="text-12" bar="h-3 w-48" />
            </span>
            <span className="grid gap-1.5">
              <LineSkeleton text="text-13" bar="h-3.5 w-52" />
              <LineSkeleton text="text-13" bar="h-3.5 w-40" />
            </span>
            <span className="skeleton-block h-20 w-full rounded-10" />
          </span>
          <span className={cardClass}>
            <LineSkeleton text={cardTitleLine} bar="h-4 w-48" />
            <span className="block">
              <LineSkeleton
                text="text-13"
                line="h-[1.625em]"
                bar="h-3.5 w-full"
              />
              <LineSkeleton
                text="text-13"
                line="h-[1.625em]"
                bar="h-3.5 w-[60%]"
              />
            </span>
            <LineSkeleton text="text-11" bar="h-2.5 w-52" />
          </span>
          <span className={cardClass}>
            <LineSkeleton text={cardTitleLine} bar="h-4 w-44" />
            <span className="block">
              <LineSkeleton
                text="text-12"
                line="h-[1.375em]"
                bar="h-3 w-full"
              />
              <LineSkeleton
                text="text-12"
                line="h-[1.375em]"
                bar="h-3 w-[70%]"
              />
            </span>
            <span className="skeleton-block h-11 w-32 rounded-10" />
          </span>
        </span>
      </span>
    </main>
  );
}
