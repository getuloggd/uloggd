"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ArrowUpRight,
  Ban,
  Check,
  Gamepad2,
  LoaderCircle,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import { RelativeTime } from "@/components/shared/relative-time";
import * as Dialog from "@/components/ui/dialog";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogDescriptionClass,
  dialogFooterClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import { Checkbox } from "@/components/ui/checkbox";
import { statusPillClass } from "@/components/ui/status-pill";
import {
  ARCADE_SLUG,
  type ArcadeAppResponse,
  type ArcadeOwnerView,
  type Eligibility,
} from "@/features/arcade/contracts";
import { arcadeStoreHref } from "@/features/arcade/arcade-links";
import { arcadeRefusalMessage } from "@/features/arcade/refusal-messages";
import { arcadeGuideHref } from "@/features/docs/docs-links";
import {
  formError,
  portalCard,
  portalDanger,
  portalInput,
  portalLabel,
  portalPrimary,
  portalSecondary,
} from "@/features/developers/components/portal/portal-ui";
import { ARCADE_DEVELOPER_TERMS_VERSION } from "@/features/legal/legal-versions";
import { api } from "@/shared/api/api-client";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  arcadeStatusLabel,
  arcadeStatusTone,
  asciiUrl,
  hiddenReasonLabel,
  listingStatusLabel,
  revisionStatusTone,
} from "../moderation/arcade-labels";
import { ArcadeTimeline } from "../moderation/arcade-timeline";
import { CheckSummary } from "../moderation/check-result";
import {
  arcadePath,
  portalFailure,
  useArcadePortal,
  type PortalFailure,
} from "./arcade-portal-data";
import {
  arcadeNextStep,
  isActionable,
  summaryFromOwnerView,
} from "./next-step";
import { rejectedListing } from "./portal-rules";
import { ArcadeSignInAgain } from "./sign-in-again";
import { ArcadeTermsDialog } from "./terms-dialog";

/** How old an account must be to publish, in days. */
const ACCOUNT_AGE_DAYS = 30;

type Criterion = {
  key: string;
  ok: boolean;
  title: string;
  /** What it is when it holds; how to fix it when it does not. */
  said: ReactNode;
};

function criteria(
  eligibility: Eligibility,
  lang: UiLang,
  here: string,
): Criterion[] {
  const t = (pt: string, en: string, es: string) => tri(lang, pt, en, es);
  const link = (href: string, label: string) => (
    <Link
      href={href}
      className="font-semibold text-brand-bright no-underline hover:underline"
      data-ui
    >
      {label}
    </Link>
  );
  const left = Math.max(0, ACCOUNT_AGE_DAYS - eligibility.account_age_days);
  const termsOk =
    eligibility.terms.accepted !== null &&
    eligibility.terms.accepted === eligibility.terms.current;
  const invitation: Criterion = {
    key: "allowlisted",
    ok: eligibility.allowlisted,
    title: t(
      "Convite para a prévia",
      "Preview invitation",
      "Invitación a la vista previa",
    ),
    said: eligibility.allowlisted ? (
      t(
        "Sua conta foi convidada.",
        "Your account was invited.",
        "Tu cuenta fue invitada.",
      )
    ) : (
      <>
        {t(
          "O Arcade está em prévia fechada, aberto só a contas convidadas pela equipe do uloggd. ",
          "Arcade is in a closed preview, open only to accounts the uloggd team invited. ",
          "Arcade está en vista previa cerrada, abierto solo a cuentas invitadas por el equipo de uloggd. ",
        )}
        {t(
          "Peça um convite pelo contato da página ",
          "Ask for an invitation through the contact on the ",
          "Pide una invitación con el contacto de la página ",
        )}
        {link(`/${lang}/about`, t("Sobre nós", "About us", "Sobre nosotros"))}
        {t(".", " page.", ".")}
      </>
    ),
  };
  // Open publishing (0130) needs no invitation: an invited account has
  // nothing more to meet (the heading says it is invited), and any other
  // holds up to the limit of games that are not removed.
  const { used, limit } = eligibility.arcade_apps;
  const publishing: Criterion[] = !eligibility.open_publishing
    ? [invitation]
    : limit === null
      ? []
      : [
          {
            key: "arcade_apps",
            ok: used < limit,
            title: t(
              `Jogos no Arcade: ${used} de ${limit}`,
              `Arcade games: ${used} of ${limit}`,
              `Juegos en Arcade: ${used} de ${limit}`,
            ),
            said:
              used < limit
                ? t(
                    `Uma conta sem convite publica até ${limit} ${limit === 1 ? "jogo" : "jogos"}.`,
                    `An account without an invitation publishes up to ${limit} ${limit === 1 ? "game" : "games"}.`,
                    `Una cuenta sin invitación publica hasta ${limit} ${limit === 1 ? "juego" : "juegos"}.`,
                  )
                : t(
                    "Você chegou ao limite de jogos no Arcade. Os jogos removidos do Arcade não contam.",
                    "You reached the limit of Arcade games. Games removed from Arcade do not count.",
                    "Llegaste al límite de juegos en Arcade. Los juegos quitados de Arcade no cuentan.",
                  ),
          },
        ];
  return [
    ...publishing,
    {
      key: "two_factor",
      ok: eligibility.two_factor,
      title: t(
        "Verificação em duas etapas",
        "Two-factor authentication",
        "Verificación en dos pasos",
      ),
      said: eligibility.two_factor ? (
        t(
          "Ativada na sua conta.",
          "On for your account.",
          "Activada en tu cuenta.",
        )
      ) : (
        <>
          {t("Ative em ", "Turn it on in ", "Actívala en ")}
          {link(
            `/${lang}/settings?tab=security#security-two-factor-title`,
            t(
              "Configurações > Segurança",
              "Settings > Security",
              "Ajustes > Seguridad",
            ),
          )}
          .
        </>
      ),
    },
    {
      key: "mfa_session",
      ok: eligibility.mfa_session,
      title: t("Sessão verificada", "Verified session", "Sesión verificada"),
      said: eligibility.mfa_session ? (
        t(
          "Esta sessão confirmou o segundo fator.",
          "This session confirmed its second factor.",
          "Esta sesión confirmó su segundo factor.",
        )
      ) : eligibility.two_factor ? (
        <>
          {t(
            "Confirme o código nesta sessão: ",
            "Confirm the code in this session: ",
            "Confirma el código en esta sesión: ",
          )}
          {link(
            `/${lang}/auth/mfa?next=${encodeURIComponent(here)}`,
            t("digitar o código", "enter the code", "escribir el código"),
          )}
          .
        </>
      ) : (
        t(
          "Depois de ativar as duas etapas, entre com o segundo fator.",
          "Once two-factor is on, sign in with the second factor.",
          "Cuando actives los dos pasos, entra con el segundo factor.",
        )
      ),
    },
    {
      key: "email",
      ok: eligibility.email_verified,
      title: t("E-mail confirmado", "Verified email", "Correo confirmado"),
      said: eligibility.email_verified ? (
        t("Confirmado.", "Verified.", "Confirmado.")
      ) : (
        <>
          {t("Confirme em ", "Verify it in ", "Confírmalo en ")}
          {link(
            `/${lang}/settings?tab=security#security-email-title`,
            t(
              "Configurações > Segurança",
              "Settings > Security",
              "Ajustes > Seguridad",
            ),
          )}
          .
        </>
      ),
    },
    {
      key: "age",
      ok: left === 0,
      title: t(
        `Conta com ${ACCOUNT_AGE_DAYS} dias ou mais`,
        `Account at least ${ACCOUNT_AGE_DAYS} days old`,
        `Cuenta con ${ACCOUNT_AGE_DAYS} días o más`,
      ),
      said:
        left === 0
          ? t(
              `A conta tem ${eligibility.account_age_days} dias.`,
              `The account is ${eligibility.account_age_days} days old.`,
              `La cuenta tiene ${eligibility.account_age_days} días.`,
            )
          : t(
              `Faltam ${left} ${left === 1 ? "dia" : "dias"}.`,
              `${left} ${left === 1 ? "day" : "days"} to go.`,
              `Faltan ${left} ${left === 1 ? "día" : "días"}.`,
            ),
    },
    {
      key: "adult",
      ok: eligibility.adult,
      title: t("18 anos ou mais", "18 or older", "18 años o más"),
      said: eligibility.adult ? (
        t(
          "Pela data de nascimento da conta.",
          "By the account's date of birth.",
          "Según la fecha de nacimiento de la cuenta.",
        )
      ) : (
        <>
          {t(
            "Publicar exige 18 anos, pela ",
            "Publishing requires being 18, by the ",
            "Publicar requiere 18 años, según la ",
          )}
          {link(
            `/${lang}/settings?tab=general#general-birth-date-title`,
            t("data de nascimento", "date of birth", "fecha de nacimiento"),
          )}
          {t(" da conta.", " on the account.", " de la cuenta.")}
        </>
      ),
    },
    {
      key: "banned",
      ok: !eligibility.banned,
      title: t("Conta sem suspensão", "No suspension", "Cuenta sin suspensión"),
      said: !eligibility.banned ? (
        t("Tudo certo.", "All clear.", "Todo en orden.")
      ) : (
        <>
          {t(
            "Uma conta suspensa não publica. Veja em ",
            "A suspended account cannot publish. See ",
            "Una cuenta suspendida no publica. Mira ",
          )}
          {link(
            `/${lang}/settings?tab=general#general-infractions-title`,
            t("Infrações", "Infractions", "Infracciones"),
          )}
          .
        </>
      ),
    },
    {
      key: "terms",
      ok: termsOk,
      title: t(
        "Termos do Arcade para desenvolvedores",
        "Arcade developer terms",
        "Términos de Arcade para desarrolladores",
      ),
      said: termsOk
        ? t(
            `Aceitos na versão ${eligibility.terms.current}.`,
            `Accepted, version ${eligibility.terms.current}.`,
            `Aceptados, versión ${eligibility.terms.current}.`,
          )
        : t(
            "Você aceita ao ativar o Arcade, logo abaixo.",
            "You accept them when you enable Arcade, below.",
            "Los aceptas al activar Arcade, aquí abajo.",
          ),
    },
  ];
}

function CriterionRow({ item }: { item: Criterion }) {
  return (
    <li
      className="grid min-w-0 grid-cols-[22px_minmax(0,1fr)] items-start gap-x-3 gap-y-0.5 py-3 first:pt-0 last:pb-0"
      data-criterion={item.key}
      data-ok={item.ok || undefined}
    >
      <span
        className={cn(
          "mt-px grid size-5.5 place-items-center rounded-full",
          item.ok ? "bg-success/12 text-success" : "bg-danger/10 text-danger",
        )}
        aria-hidden
      >
        {item.ok ? (
          <Check size={13} strokeWidth={3} />
        ) : (
          <X size={13} strokeWidth={3} />
        )}
      </span>
      <span className="text-14 font-semibold text-fg">{item.title}</span>
      <span className="col-start-2 text-13 leading-relaxed text-dim">
        {item.said}
      </span>
    </li>
  );
}

/**
 * The Arcade section's first page: whether the account may publish, and
 * turning Arcade on with an address and the developer terms; once on, the
 * game's state, its live release, its store page, its players' data events,
 * what happened to it, and removing it from Arcade. A block staff put on the
 * account comes first on both, and, once on, so do terms that changed since
 * the account accepted them.
 */
export function ArcadeOverview({
  lang,
  eligibility,
  app,
}: {
  lang: UiLang;
  eligibility: Eligibility;
  app: ArcadeOwnerView | null;
}) {
  const here = usePathname() ?? "";
  const list = criteria(eligibility, lang, here);
  const missing = list.filter((one) => !one.ok && one.key !== "terms");
  const open = eligibility.open_publishing;

  if (!app)
    return (
      <div className="flex flex-col gap-6">
        {eligibility.blocked && <BlockedNotice lang={lang} />}
        <section
          className={cn(portalCard, "flex flex-col gap-4 p-5 sm:p-6")}
          aria-labelledby="arcade-requirements"
        >
          <div className="flex flex-col gap-1.5">
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
              <h2
                id="arcade-requirements"
                className="text-17 font-semibold text-fg"
              >
                {tri(lang, "Requisitos", "Requirements", "Requisitos")}
              </h2>
              {open && eligibility.allowlisted && (
                <span
                  className={statusPillClass({ tone: "brand" })}
                  data-arcade-invited
                >
                  {tri(lang, "Convidado", "Invited", "Invitado")}
                </span>
              )}
            </div>
            <p className="text-13 leading-relaxed text-dim">
              {tri(
                lang,
                "O banco de dados confere cada um quando você ativa o Arcade. Os que faltam dizem como resolver.",
                "The database checks each one when you enable Arcade. The ones missing say how to fix them.",
                "La base de datos comprueba cada uno cuando activas Arcade. Los que faltan dicen cómo resolverlos.",
              )}
              {/* The guide's part on the invitation, which holds only while
                  publishing is by invitation. */}
              {!open && (
                <>
                  {" "}
                  <Link
                    href={arcadeGuideHref(lang, "invite")}
                    className="font-semibold text-brand-bright no-underline hover:underline"
                    data-ui
                    data-arcade-guide="invite"
                  >
                    {tri(
                      lang,
                      "Como funciona a prévia",
                      "How the preview works",
                      "Cómo funciona la vista previa",
                    )}
                  </Link>
                </>
              )}
            </p>
          </div>
          <ul className="m-0 flex list-none flex-col divide-y divide-line p-0">
            {list.map((item) => (
              <CriterionRow key={item.key} item={item} />
            ))}
          </ul>
        </section>
        <EnableForm
          lang={lang}
          unmet={missing.length > 0}
          blocked={eligibility.blocked}
        />
      </div>
    );

  return (
    <EnabledOverview
      lang={lang}
      app={app}
      blocked={eligibility.blocked}
      terms={eligibility.terms}
    />
  );
}

/**
 * Staff blocked the account from publishing (`publisher_blocked`), invited
 * or not: said first, in the refusal's own words, since the database refuses
 * enabling, saving, checking, sending and going live until it is lifted.
 */
function BlockedNotice({ lang }: { lang: UiLang }) {
  return (
    <div
      className="flex min-w-0 items-start gap-3 rounded-16 border border-danger/30 bg-danger/6 p-5 sm:p-6"
      data-arcade-blocked
    >
      <Ban size={17} className="mt-0.5 flex-none text-danger" aria-hidden />
      <p className="text-14 leading-relaxed font-semibold text-pretty text-fg">
        {arcadeRefusalMessage("publisher_blocked", lang)}
      </p>
    </div>
  );
}

/**
 * The developer terms changed since the account accepted them: until it
 * accepts the new version, the database refuses sending releases and store
 * pages and going live (`terms_required`). The way to accept is a dialog
 * here, not enabling anything again.
 */
function TermsChanged({
  lang,
  accepted,
}: {
  lang: UiLang;
  accepted: string | null;
}) {
  return (
    <section
      className="flex flex-col gap-3 rounded-16 border border-warning/40 bg-warning/10 p-5 sm:flex-row sm:items-center sm:gap-6 sm:p-6"
      aria-labelledby="arcade-terms-changed"
      data-arcade-terms-changed
    >
      <p
        id="arcade-terms-changed"
        className="flex min-w-0 flex-1 items-start gap-3 text-14 leading-relaxed font-semibold text-pretty text-fg"
      >
        <TriangleAlert
          size={17}
          className="mt-0.5 flex-none text-warning"
          aria-hidden
        />
        <span className="min-w-0">
          {tri(
            lang,
            "Os termos do Arcade mudaram. Aceite a nova versão para enviar lançamentos e páginas da loja.",
            "The Arcade terms changed. Accept the new version to submit releases and store pages.",
            "Los términos de Arcade cambiaron. Acepta la nueva versión para enviar lanzamientos y páginas de la tienda.",
          )}
        </span>
      </p>
      <ArcadeTermsDialog lang={lang} accepted={accepted}>
        <button
          type="button"
          className={cn(portalPrimary, "w-full flex-none sm:w-auto")}
          data-ui
        >
          {tri(lang, "Ler e aceitar", "Read and accept", "Leer y aceptar")}
        </button>
      </ArcadeTermsDialog>
    </section>
  );
}

function EnableForm({
  lang,
  unmet,
  blocked,
}: {
  lang: UiLang;
  /** A requirement above is not met. */
  unmet: boolean;
  /** Staff blocked the account, as the notice above says. */
  blocked: boolean;
}) {
  const ready = !unmet && !blocked;
  const { appId, storeApp } = useArcadePortal();
  const slugId = useId();
  const [slug, setSlug] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<PortalFailure | null>(null);
  const clean = slug.trim().toLowerCase();
  const valid = ARCADE_SLUG.test(clean);

  async function enable(event: React.FormEvent) {
    event.preventDefault();
    if (!valid || !accepted || !ready || sending) return;
    setSending(true);
    setFailure(null);
    try {
      const { data } = await api.post<ArcadeAppResponse>(arcadePath(appId), {
        slug: clean,
        terms_version: ARCADE_DEVELOPER_TERMS_VERSION,
      });
      storeApp(data.app);
    } catch (error) {
      setFailure(portalFailure(error, lang));
    } finally {
      setSending(false);
    }
  }

  return (
    <form
      className={cn(portalCard, "flex flex-col gap-5 p-5 sm:p-6")}
      onSubmit={enable}
      aria-labelledby="arcade-enable"
    >
      <div className="flex flex-col gap-1.5">
        <h2 id="arcade-enable" className="text-17 font-semibold text-fg">
          {tri(lang, "Ativar o Arcade", "Enable Arcade", "Activar Arcade")}
        </h2>
        <p className="text-13 leading-relaxed text-dim">
          {tri(
            lang,
            "Escolha o endereço do jogo na loja. Ele fica reservado para este aplicativo e nunca é usado por outro, nem depois de uma remoção.",
            "Choose the game's address in the store. It is reserved for this application and never used by another, not even after a removal.",
            "Elige la dirección del juego en la tienda. Queda reservada para esta aplicación y nunca la usa otra, ni después de quitarla.",
          )}
        </p>
      </div>
      <label className={portalLabel} htmlFor={slugId}>
        {tri(
          lang,
          "Endereço na loja",
          "Store address",
          "Dirección en la tienda",
        )}
        <span className="flex min-w-0 items-stretch overflow-hidden rounded-10 border border-field bg-(--field-fill) focus-within:border-brand-bright has-[:focus-visible]:outline-solid has-[:focus-visible]:outline-1 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-brand-bright">
          <span className="flex flex-none items-center border-r border-line px-3 text-13 font-normal text-muted max-sm:hidden">
            uloggd.com/arcade/
          </span>
          <input
            id={slugId}
            className="h-11 min-w-0 flex-1 bg-transparent px-3.5 text-14 font-normal text-fg outline-none placeholder:text-muted"
            value={slug}
            maxLength={40}
            autoComplete="off"
            spellCheck={false}
            placeholder={tri(lang, "meu-jogo", "my-game", "mi-juego")}
            aria-invalid={Boolean(clean) && !valid}
            aria-describedby={`${slugId}-hint`}
            onChange={(event) => setSlug(event.target.value)}
          />
        </span>
        <span id={`${slugId}-hint`} className="text-11 font-normal text-muted">
          {tri(
            lang,
            "De 3 a 40 caracteres: letras minúsculas, números e hífens, sem hífen no começo ou no fim.",
            "3 to 40 characters: lowercase letters, numbers and hyphens, no hyphen at either end.",
            "De 3 a 40 caracteres: letras minúsculas, números y guiones, sin guion al principio ni al final.",
          )}
        </span>
      </label>
      <label className="flex min-w-0 cursor-pointer items-start gap-3 text-13 leading-relaxed text-dim">
        <Checkbox
          checked={accepted}
          onCheckedChange={(value) => setAccepted(value === true)}
          className="mt-0.5 flex-none"
        />
        <span>
          {tri(
            lang,
            "Li e aceito os ",
            "I have read and accept the ",
            "He leído y acepto los ",
          )}
          <a
            href={`/${lang}/legal/arcade-developer-terms`}
            target="_blank"
            rel="noopener"
            className="inline-flex items-center gap-0.5 font-semibold text-brand-bright no-underline hover:underline"
            data-ui
          >
            {tri(
              lang,
              "Termos do Arcade para desenvolvedores",
              "Arcade developer terms",
              "Términos de Arcade para desarrolladores",
            )}
            <ArrowUpRight size={13} aria-hidden />
          </a>
          {tri(
            lang,
            `, versão ${ARCADE_DEVELOPER_TERMS_VERSION}.`,
            `, version ${ARCADE_DEVELOPER_TERMS_VERSION}.`,
            `, versión ${ARCADE_DEVELOPER_TERMS_VERSION}.`,
          )}
        </span>
      </label>
      {unmet && (
        <p className="text-13 leading-relaxed text-muted">
          {tri(
            lang,
            "Resolva os requisitos acima para ativar.",
            "Meet the requirements above to enable it.",
            "Cumple los requisitos de arriba para activarlo.",
          )}
        </p>
      )}
      {failure && (
        <p className={formError} role="alert">
          {failure.message}
        </p>
      )}
      {failure?.need && <ArcadeSignInAgain lang={lang} need={failure.need} />}
      <div className="flex justify-end border-t border-line pt-5">
        <button
          type="submit"
          className={portalPrimary}
          disabled={!valid || !accepted || !ready || sending}
          data-ui
        >
          {sending ? (
            <LoaderCircle className="spin" size={16} />
          ) : (
            <Gamepad2 size={16} aria-hidden />
          )}
          {tri(lang, "Ativar o Arcade", "Enable Arcade", "Activar Arcade")}
        </button>
      </div>
    </form>
  );
}

function SummaryCard({
  title,
  href,
  linkLabel,
  children,
}: {
  title: string;
  href: string;
  linkLabel: string;
  children: ReactNode;
}) {
  return (
    <section className={cn(portalCard, "flex min-w-0 flex-col gap-3 p-5")}>
      <h2 className="text-15 font-semibold text-fg">{title}</h2>
      <div className="flex min-w-0 flex-1 flex-col gap-2 text-13 leading-relaxed text-dim">
        {children}
      </div>
      <Link className={cn(portalSecondary, "self-start")} href={href} data-ui>
        {linkLabel}
      </Link>
    </section>
  );
}

function EnabledOverview({
  lang,
  app,
  blocked,
  terms,
}: {
  lang: UiLang;
  app: ArcadeOwnerView;
  blocked: boolean;
  terms: Eligibility["terms"];
}) {
  const { appId } = useArcadePortal();
  const base = `/${lang}/developers/applications/${appId}/arcade`;
  const held = app.data_events.held ?? 0;
  const queued = Math.max(0, app.data_events.pending - held);
  const live =
    app.releases.find((one) => one.id === app.live_release_id) ?? null;
  const numbers = useMemo(
    () => new Map(app.releases.map((one) => [one.id, one.number] as const)),
    [app.releases],
  );
  const listing = app.listing;
  const rejected = rejectedListing(app);
  // What is holding the game now, as the owner view says it: a suspension,
  // a block (the game stays "listed" while nobody can open it) or a hide,
  // with the reason moderation gave the developer.
  const notice = app.notice;
  const flagged = notice?.kind === "flagged";
  const onAir = app.status === "listed" && !flagged;
  const hiddenWhy =
    (notice?.kind === "hidden" ? notice.reason : null) ?? app.hidden_reason;
  // Reports reached a hold (0132): the game is down until a person decides,
  // which is all the developer is told; a hold that is only due is never
  // said.
  const reportHold = app.status === "hidden" && hiddenWhy === "reports";
  const hidden = reportHold
    ? tri(
        lang,
        "O jogo saiu do ar enquanto a moderação analisa denúncias. Toda ocultação automática é revisada por uma pessoa.",
        "The game was taken down while moderation looks at reports. A person reviews every automatic hide.",
        "El juego se retiró mientras moderación revisa denuncias. Una persona revisa cada ocultación automática.",
      )
    : hiddenReasonLabel(hiddenWhy, lang);
  // Terms newer than the ones the account accepted refuse every submission,
  // so they come first; a removed game has nothing left to send.
  const termsChanged =
    app.status !== "removed" && terms.accepted !== terms.current;
  const staffReason =
    notice && notice.kind !== "hidden" && notice.reason?.trim()
      ? notice.reason.trim()
      : null;

  const statusText = onAir
    ? null
    : flagged
      ? tri(
          lang,
          "A moderação bloqueou o jogo, e ninguém consegue abri-lo agora. O endereço volta a funcionar quando o bloqueio for retirado.",
          "Moderation blocked the game, and nobody can open it right now. The address works again once the block is cleared.",
          "Moderación bloqueó el juego, y nadie puede abrirlo ahora. La dirección vuelve a funcionar cuando se quite el bloqueo.",
        )
      : app.status === "draft"
        ? tri(
            lang,
            "Ainda não está na loja. Envie a página da loja e um lançamento para revisão; depois das aprovações, torne o lançamento ao vivo.",
            "Not in the store yet. Submit the store page and a release for review; once both are approved, make the release live.",
            "Aún no está en la tienda. Envía la página de la tienda y un lanzamiento a revisión; cuando se aprueben, publica el lanzamiento.",
          )
        : app.status === "hidden"
          ? hidden
          : app.status === "suspended"
            ? tri(
                lang,
                "A moderação suspendeu o jogo, e ninguém consegue abri-lo até uma nova decisão.",
                "Moderation suspended the game, and nobody can open it until a new decision.",
                "Moderación suspendió el juego, y nadie puede abrirlo hasta una nueva decisión.",
              )
            : tri(
                lang,
                "Removido do Arcade. O endereço e a origem continuam reservados, e os registros ficam guardados por 180 dias.",
                "Removed from Arcade. The address and the origin stay reserved, and the records are kept for 180 days.",
                "Quitado de Arcade. La dirección y el origen siguen reservados, y los registros se guardan 180 días.",
              );

  return (
    <div className="flex flex-col gap-6">
      {blocked && <BlockedNotice lang={lang} />}
      {termsChanged && <TermsChanged lang={lang} accepted={terms.accepted} />}
      {/* A blocked account can take no step: the notice above is the whole
          story, and every step would be refused. */}
      {!blocked && <NextStepCard lang={lang} app={app} />}
      <section
        className={cn(portalCard, "flex flex-col gap-3 p-5 sm:p-6")}
        aria-labelledby="arcade-state"
      >
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
          <h2 id="arcade-state" className="text-17 font-semibold text-fg">
            {tri(lang, "Estado", "State", "Estado")}
          </h2>
          <span
            className={statusPillClass({
              tone: flagged ? "danger" : arcadeStatusTone(app.status),
            })}
            data-arcade-status={app.status}
            data-arcade-flagged={flagged || undefined}
          >
            {flagged
              ? tri(lang, "Bloqueado", "Blocked", "Bloqueado")
              : arcadeStatusLabel(app.status, lang)}
          </span>
          {notice && (
            <span className="text-12 text-muted">
              {tri(lang, "desde ", "since ", "desde ")}
              <RelativeTime value={notice.at} lang={lang} />
            </span>
          )}
        </div>
        {onAir ? (
          <p className="text-13 leading-relaxed text-dim">
            {tri(lang, "No ar em ", "Live at ", "En vivo en ")}
            <a
              href={arcadeStoreHref(lang, app.slug)}
              target="_blank"
              rel="noopener"
              className="font-semibold text-brand-bright no-underline hover:underline"
              data-ui
            >
              uloggd.com/arcade/{app.slug}
            </a>
            .
          </p>
        ) : (
          <>
            <p
              className="text-13 leading-relaxed text-dim"
              data-arcade-report-hold={reportHold || undefined}
            >
              {statusText}
            </p>
            {staffReason && (
              <div
                className="flex flex-col gap-1 rounded-12 border border-danger/30 bg-danger/6 px-4 py-3"
                data-arcade-notice-reason
              >
                <span className="text-12 font-semibold text-dim">
                  {tri(
                    lang,
                    "O motivo, nas palavras da moderação",
                    "The reason, in moderation's words",
                    "El motivo, en palabras de moderación",
                  )}
                </span>
                <p className="text-13 leading-relaxed whitespace-pre-line text-fg [overflow-wrap:anywhere]">
                  {staffReason}
                </p>
              </div>
            )}
            <p className="text-12 text-muted">uloggd.com/arcade/{app.slug}</p>
          </>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-3">
        <SummaryCard
          title={tri(
            lang,
            "Lançamento ao vivo",
            "Live release",
            "Lanzamiento en vivo",
          )}
          href={`${base}/releases`}
          linkLabel={tri(
            lang,
            "Ver lançamentos",
            "See releases",
            "Ver lanzamientos",
          )}
        >
          {live ? (
            <>
              <span className="font-semibold text-fg">
                {tri(
                  lang,
                  `Lançamento ${live.number}`,
                  `Release ${live.number}`,
                  `Lanzamiento ${live.number}`,
                )}
              </span>
              <code className="font-mono text-12 break-all text-fg">
                {asciiUrl(live.entry_url)}
              </code>
              {live.last_check && (
                <CheckSummary check={live.last_check} lang={lang} />
              )}
            </>
          ) : (
            <span>
              {tri(
                lang,
                "Nenhum lançamento ao vivo ainda.",
                "No release is live yet.",
                "Ningún lanzamiento en vivo aún.",
              )}
            </span>
          )}
        </SummaryCard>
        <SummaryCard
          title={tri(
            lang,
            "Página da loja",
            "Store page",
            "Página de la tienda",
          )}
          href={`${base}/listing`}
          linkLabel={tri(
            lang,
            "Editar a página",
            "Edit the page",
            "Editar la página",
          )}
        >
          {listing.approved || listing.pending || listing.draft || rejected ? (
            <>
              {listing.approved && (
                <span className="flex flex-wrap items-center gap-2">
                  <span className={statusPillClass({ tone: "success" })}>
                    {listingStatusLabel("approved", lang)}
                  </span>
                  <span className="min-w-0 truncate">
                    {listing.approved.name}
                  </span>
                </span>
              )}
              {listing.pending && (
                <span className="flex flex-wrap items-center gap-2">
                  <span
                    className={statusPillClass({
                      tone: revisionStatusTone(listing.pending.status),
                    })}
                  >
                    {listingStatusLabel(listing.pending.status, lang)}
                  </span>
                </span>
              )}
              {rejected && (
                <span className="flex flex-wrap items-center gap-2">
                  <span className={statusPillClass({ tone: "danger" })}>
                    {listingStatusLabel("rejected", lang)}
                  </span>
                  {tri(
                    lang,
                    "veja os motivos na página",
                    "see the reasons on the page",
                    "mira los motivos en la página",
                  )}
                </span>
              )}
              {listing.draft && (
                <span className="flex flex-wrap items-center gap-2">
                  <span className={statusPillClass()}>
                    {listingStatusLabel("draft", lang)}
                  </span>
                  {tri(
                    lang,
                    "mudanças não enviadas",
                    "unsent changes",
                    "cambios sin enviar",
                  )}
                </span>
              )}
            </>
          ) : (
            <span>
              {tri(
                lang,
                "Ainda não há página. Ela é o que os jogadores veem na loja.",
                "There is no page yet. It is what players see in the store.",
                "Aún no hay página. Es lo que los jugadores ven en la tienda.",
              )}
            </span>
          )}
        </SummaryCard>
        <SummaryCard
          title={tri(
            lang,
            "Dados dos jogadores",
            "Player data",
            "Datos de los jugadores",
          )}
          href={`${base}/players`}
          linkLabel={tri(lang, "Ver detalhes", "See details", "Ver detalles")}
        >
          <span className={cn(app.data_events.failed > 0 && "text-danger")}>
            {/* pending keeps its v1 meaning (every event not delivered or
                failed), so the ones waiting for an events URL are counted
                in it too: the queue is the rest, and they are said apart. */}
            {tri(
              lang,
              `${queued} ${queued === 1 ? "evento na fila" : "eventos na fila"} · ${app.data_events.failed} com falha`,
              `${queued} ${queued === 1 ? "event pending" : "events pending"} · ${app.data_events.failed} failed`,
              `${queued} ${queued === 1 ? "evento en cola" : "eventos en cola"} · ${app.data_events.failed} con fallo`,
            )}
            {held > 0 &&
              tri(
                lang,
                ` · ${held} aguardando uma URL de eventos`,
                ` · ${held} waiting for an events URL`,
                ` · ${held} esperando una URL de eventos`,
              )}
          </span>
        </SummaryCard>
      </div>

      <section
        className={cn(portalCard, "flex flex-col gap-4 p-5 sm:p-6")}
        aria-labelledby="arcade-timeline"
      >
        <h2 id="arcade-timeline" className="text-17 font-semibold text-fg">
          {tri(lang, "Histórico", "Timeline", "Historial")}
        </h2>
        <ArcadeTimeline
          events={app.events}
          lang={lang}
          releaseNumbers={numbers}
        />
      </section>

      {app.status !== "removed" && <RemoveFromArcade lang={lang} app={app} />}
    </div>
  );
}

/**
 * The step's sentence under the card's own "Próximo passo", without saying
 * it twice: "Próximo passo: preencher a página da loja." reads "Preencher a
 * página da loja." there. The home's rows have no such title and keep it.
 */
function underNextStep(text: string) {
  const rest = text.replace(/^(?:Próximo passo|Next|Siguiente):\s*/, "");
  return rest === text
    ? text
    : rest.charAt(0).toLocaleUpperCase() + rest.slice(1);
}

/**
 * What to do next with the game, the sentence the portal's home says about
 * it too (`arcadeNextStep`, from the same summary the apps list reads), and
 * the way there, unless the way there is this page. A game removed or
 * stopped by moderation has no card: nothing is the developer's to do, and
 * the state card below is the whole story. The way there is the page's main
 * action only when the step asks for something (`brand`, or `success` for
 * an approved release); a problem, or a live game with nothing waiting,
 * gets the quieter button.
 */
function NextStepCard({ lang, app }: { lang: UiLang; app: ArcadeOwnerView }) {
  const { appId } = useArcadePortal();
  const step = arcadeNextStep(summaryFromOwnerView(app));
  if (!isActionable(step)) return null;
  const [pt, en, es] = step.text.map(underNextStep);
  const [labelPt, labelEn, labelEs] = step.action.label;
  return (
    <section
      className={cn(
        portalCard,
        "flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:gap-6 sm:p-6",
      )}
      aria-labelledby="arcade-next-step"
      data-next-step={step.key}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <h2
          id="arcade-next-step"
          className="text-12 font-semibold tracking-[0.04em] text-muted uppercase"
        >
          {tri(lang, "Próximo passo", "Next step", "Siguiente paso")}
        </h2>
        <p className="text-15 leading-relaxed font-semibold text-pretty text-fg">
          {tri(lang, pt, en, es)}
        </p>
      </div>
      {step.action.place !== "overview" && (
        <Link
          className={cn(
            step.tone === "brand" || step.tone === "success"
              ? portalPrimary
              : portalSecondary,
            "w-full flex-none sm:w-auto",
          )}
          href={step.action.href(lang, appId)}
          data-next-step-action={step.action.place}
          data-ui
        >
          {tri(lang, labelPt, labelEn, labelEs)}
        </Link>
      )}
    </section>
  );
}

/**
 * Removing the game from Arcade, for good: the app leaves the store, its
 * evidence is kept 180 days, and its address and origin are never used by
 * anybody else. A sensitive action: a recent sign-in, and an email. The
 * section is `#arcade-remove`, where deleting the developer app sends a
 * developer whose game is still here. It arrives after the Arcade state is
 * read, later than the browser looks for the address's anchor, so it brings
 * itself into view when the address names it.
 */
function RemoveFromArcade({
  lang,
  app,
}: {
  lang: UiLang;
  app: ArcadeOwnerView;
}) {
  const { appId, storeApp } = useArcadePortal();
  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    if (window.location.hash === "#arcade-remove")
      section.current?.scrollIntoView({ block: "start" });
  }, []);
  const [confirm, setConfirm] = useState("");
  const [removing, setRemoving] = useState(false);
  const [failure, setFailure] = useState<PortalFailure | null>(null);

  async function remove() {
    if (confirm.trim() !== app.slug || removing) return;
    setRemoving(true);
    setFailure(null);
    try {
      const { data } = await api.post<ArcadeAppResponse>(
        arcadePath(appId, "/remove"),
      );
      storeApp(data.app);
    } catch (error) {
      setFailure(portalFailure(error, lang));
    } finally {
      setRemoving(false);
    }
  }

  return (
    <section
      ref={section}
      id="arcade-remove"
      className={cn(
        portalCard,
        "flex scroll-mt-24 flex-col gap-4 border-danger/30 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6",
      )}
      aria-labelledby="arcade-remove-title"
    >
      <div className="flex max-w-[560px] flex-col gap-1.5">
        <h2 id="arcade-remove-title" className="text-15 font-semibold text-fg">
          {tri(
            lang,
            "Remover do Arcade",
            "Remove from Arcade",
            "Quitar de Arcade",
          )}
        </h2>
        <p className="text-13 leading-relaxed text-dim">
          {tri(
            lang,
            "O jogo sai da loja para sempre. O endereço e a origem nunca mais são usados por ninguém, e os registros ficam guardados por 180 dias. Não dá para desfazer.",
            "The game leaves the store for good. Nobody ever uses its address or origin again, and the records are kept for 180 days. It cannot be undone.",
            "El juego sale de la tienda para siempre. Nadie vuelve a usar su dirección ni su origen, y los registros se guardan 180 días. No se puede deshacer.",
          )}
        </p>
      </div>
      <Dialog.Root
        onOpenChange={(open) => {
          if (open) {
            setConfirm("");
            setFailure(null);
          }
        }}
      >
        <Dialog.Trigger asChild>
          <button
            type="button"
            className={cn(portalDanger, "flex-none")}
            data-ui
          >
            <Trash2 size={15} aria-hidden />
            {tri(
              lang,
              "Remover do Arcade",
              "Remove from Arcade",
              "Quitar de Arcade",
            )}
          </button>
        </Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay className={dialogBackdropClass()} />
          <Dialog.Content
            className={dialogPopupClass({ size: "sm", tone: "danger" })}
          >
            <div className="min-w-0">
              <Dialog.Title className={dialogTitleClass}>
                {tri(
                  lang,
                  "Remover do Arcade?",
                  "Remove from Arcade?",
                  "¿Quitar de Arcade?",
                )}
              </Dialog.Title>
              <Dialog.Description className={dialogDescriptionClass}>
                {tri(
                  lang,
                  "Os jogadores deixam de conseguir abrir o jogo na hora. Digite o endereço do jogo para confirmar.",
                  "Players stop being able to open the game at once. Type the game's address to confirm.",
                  "Los jugadores dejan de poder abrir el juego al instante. Escribe la dirección del juego para confirmar.",
                )}
              </Dialog.Description>
            </div>
            <input
              className={cn(portalInput, "h-11")}
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              placeholder={app.slug}
              autoComplete="off"
              aria-label={tri(
                lang,
                "Endereço do jogo",
                "The game's address",
                "Dirección del juego",
              )}
            />
            {failure && (
              <p className={formError} role="alert">
                {failure.message}
              </p>
            )}
            {failure?.need && (
              <ArcadeSignInAgain lang={lang} need={failure.need} />
            )}
            <div className={dialogFooterClass}>
              <Dialog.Close asChild>
                <button type="button" className={dialogActionClass()} data-ui>
                  {uiText(lang).cancel}
                </button>
              </Dialog.Close>
              <button
                type="button"
                className={dialogActionClass({ tone: "danger" })}
                disabled={confirm.trim() !== app.slug || removing}
                onClick={() => void remove()}
                data-ui
              >
                {removing && <LoaderCircle className="spin" size={16} />}
                {tri(
                  lang,
                  "Remover para sempre",
                  "Remove for good",
                  "Quitar para siempre",
                )}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  );
}
