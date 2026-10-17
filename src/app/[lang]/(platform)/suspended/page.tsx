import { serverApi } from "@/server/api/api-server";
import type { AccountState } from "@/features/auth/account-types";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import {
  Ban,
  Download,
  EyeOff,
  Gavel,
  LogOut,
  Mail,
  MessageSquareOff,
  ScrollText,
} from "lucide-react";
import { getAuthUser } from "@/server/auth/session";
import { hasLocale, resolveLocale } from "@/shared/i18n/dictionaries";
import { tri, uiText } from "@/shared/i18n/ui-text";
import { SuspensionCountdown } from "./countdown";
import { SuspensionExport } from "./export-button";
import { LeaveAccountForm } from "@/features/auth/components/leave-account-form";
import { getSiteConfig } from "@/shared/constants/site-config";
import { localDate } from "@/shared/utils/dates";
import {
  guidelinesHref,
  guidelinesLabel,
} from "@/features/moderation/guidelines";

type Props = { params: Promise<{ lang: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  return {
    title: tri(
      resolveLocale(lang),
      "Conta suspensa",
      "Account suspended",
      "Cuenta suspendida",
    ),
    robots: { index: false, follow: false },
  };
}

/** The label over each of the screen's facts. */
const eyebrow = "text-9 font-[650] tracking-[0.07em] text-muted uppercase";

const action =
  "inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-9 border px-4 text-12 font-[620] whitespace-nowrap no-underline transition-[background-color,border-color,color] duration-(--motion-quick) focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none";
const primaryAction = `${action} border-brand bg-brand text-white hover:bg-brand-bright hover:text-white`;
const secondaryAction = `${action} border-control bg-raised text-dim hover:border-brand hover:text-fg`;
const quietAction = `${action} border-transparent bg-transparent text-muted hover:bg-hover hover:text-fg`;

export default async function SuspendedPage({ params }: Props) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const t = uiText(lang);
  const user = await getAuthUser();
  if (!user) redirect(`/${lang}/login`);

  const {
    data: { suspended, state, infractions, username },
  } = await serverApi.get<AccountState>("/account/state");
  if (!suspended || !state) redirect(`/${lang}`);

  // The handle goes in the appeal, because the first thing an appeal is asked
  // for is which account it is about, and the person writing it is looking at
  // a screen that will not let them open their own profile to check.
  const handle = username ? `@${username}` : "";

  const permanent = !state.banned_until;
  const appeal = `mailto:${getSiteConfig().supportEmail}?subject=${encodeURIComponent(
    tri(
      lang,
      `Contestação de suspensão ${handle}`.trim(),
      `Suspension appeal ${handle}`.trim(),
      `Apelación de suspensión ${handle}`.trim(),
    ),
  )}&body=${encodeURIComponent(
    tri(
      lang,
      `Conta: ${handle || user.email || ""}\n\nPor que acredito que houve um engano:\n`,
      `Account: ${handle || user.email || ""}\n\nWhy I believe this is a mistake:\n`,
      `Cuenta: ${handle || user.email || ""}\n\nPor qué creo que hubo un error:\n`,
    ),
  )}`;

  const consequences = [
    {
      icon: EyeOff,
      // A permanent suspension has no "while it lasts": what ends it is an
      // appeal that reverses it.
      text: permanent
        ? tri(
            lang,
            "Seu perfil aparece como indisponível, e o que você publicou deixa de aparecer para as outras pessoas, a não ser que a decisão seja revertida.",
            "Your profile shows as unavailable, and what you posted no longer shows to other people unless the decision is reversed.",
            "Tu perfil aparece como no disponible, y lo que publicaste deja de mostrarse a los demás, salvo que la decisión se revierta.",
          )
        : tri(
            lang,
            "Seu perfil aparece como indisponível, e o que você publicou deixa de aparecer para as outras pessoas enquanto durar a suspensão.",
            "Your profile shows as unavailable, and what you posted stops showing to other people while the suspension lasts.",
            "Tu perfil aparece como no disponible, y lo que publicaste deja de mostrarse a los demás mientras dure la suspensión.",
          ),
    },
    {
      icon: MessageSquareOff,
      text: tri(
        lang,
        "Você não consegue publicar, avaliar, comentar nem seguir ninguém.",
        "You cannot post, rate, comment or follow anyone.",
        "No puedes publicar, valorar, comentar ni seguir a nadie.",
      ),
    },
    {
      icon: Download,
      text: tri(
        lang,
        "Nada seu foi apagado: sua biblioteca, listas e avaliações continuam guardadas, e você pode baixar uma cópia agora.",
        "Nothing of yours was deleted: your library, lists and reviews are all still there, and you can download a copy now.",
        "No se ha borrado nada tuyo: tu biblioteca, listas y reseñas siguen guardadas, y puedes descargar una copia ahora.",
      ),
    },
  ];

  return (
    // A takeover, not a page: it covers the platform shell so a suspended
    // account never sees a navigable app behind it. Above every layer the
    // shell draws, the splash included.
    <main className="fixed inset-0 z-(--layer-takeover) grid place-items-start justify-center overflow-y-auto bg-canvas px-4 py-6 sm:place-items-center">
      <div className="grid w-[min(560px,100%)] min-w-0 justify-items-start gap-3.5 rounded-16 border border-edge bg-panel px-4.5 py-5.5 sm:p-7">
        {/* The mark beside the sentence rather than above it: the first line
            of this screen is what happened. */}
        <header className="grid w-full grid-cols-[48px_minmax(0,1fr)] items-center gap-3.5">
          <span
            className="grid size-12 place-items-center rounded-14 border border-danger/35 bg-danger/12 text-danger"
            aria-hidden
          >
            <Ban size={24} />
          </span>
          <div className="min-w-0">
            <small className="mb-0.5 block text-9 font-[650] tracking-[0.07em] text-danger uppercase">
              {tri(
                lang,
                "Decisão da moderação",
                "Moderation decision",
                "Decisión de moderación",
              )}
            </small>
            <h1 className="m-0 text-17 leading-tight font-[660] tracking-[-0.02em] text-fg sm:text-20">
              {permanent
                ? tri(
                    lang,
                    "Sua conta foi suspensa permanentemente",
                    "Your account has been permanently suspended",
                    "Tu cuenta ha sido suspendida permanentemente",
                  )
                : tri(
                    lang,
                    "Sua conta está suspensa temporariamente",
                    "Your account is temporarily suspended",
                    "Tu cuenta está suspendida temporalmente",
                  )}
            </h1>
          </div>
        </header>

        {/* The one thing somebody opens this screen to find out. */}
        {state.banned_until ? (
          <SuspensionCountdown
            from={state.banned_at}
            until={state.banned_until}
            renderedAt={new Date().getTime()}
            lang={lang}
          />
        ) : (
          <div className="grid w-full gap-1 rounded-12 border border-control bg-inset px-4 py-3.5">
            <small className={eyebrow}>
              {tri(lang, "Liberação", "Reinstatement", "Reincorporación")}
            </small>
            <strong className="text-16 font-[640] text-danger">
              {tri(
                lang,
                "Sem previsão de retorno",
                "No scheduled return",
                "Sin fecha de regreso",
              )}
            </strong>
          </div>
        )}

        {state.reason && (
          <blockquote className="m-0 w-full rounded-r-9 border-l-3 border-danger bg-inset px-3.5 py-3 text-12 leading-relaxed text-dim [overflow-wrap:anywhere]">
            <strong className={`${eyebrow} mb-1 block`}>
              {tri(
                lang,
                "Motivo informado",
                "Stated reason",
                "Motivo indicado",
              )}
            </strong>
            {state.reason}
          </blockquote>
        )}

        <dl className="m-0 grid w-full gap-2.5 sm:grid-cols-2">
          <div className="grid gap-0.5 rounded-10 border border-edge bg-inset px-3.5 py-3">
            <dt className={eyebrow}>
              {tri(lang, "Suspensa em", "Suspended on", "Suspendida el")}
            </dt>
            <dd className="m-0 text-12 font-[560] text-fg">
              {/* A date, not "há 3 dias": a fact sits under a label, and
                  "Suspensa em: há 3 dias" was not a sentence in any of the
                  three languages. */}
              {localDate(state.banned_at, lang, "long")}
            </dd>
          </div>
          <div className="grid gap-0.5 rounded-10 border border-edge bg-inset px-3.5 py-3">
            <dt className={eyebrow}>
              {state.banned_until
                ? tri(lang, "Termina em", "Ends on", "Termina el")
                : tri(
                    lang,
                    "Registros na ficha",
                    "On your record",
                    "En tu historial",
                  )}
            </dt>
            <dd className="m-0 text-12 font-[560] text-fg">
              {state.banned_until
                ? localDate(state.banned_until, lang, "long")
                : infractions === 1
                  ? tri(lang, "1 registro", "1 entry", "1 registro")
                  : tri(
                      lang,
                      `${infractions} registros`,
                      `${infractions} entries`,
                      `${infractions} registros`,
                    )}
            </dd>
          </div>
        </dl>

        {/* What the suspension actually does, including the part people fear
            most: that everything they wrote is gone. It is not. */}
        <ul className="m-0 grid w-full list-none gap-2.5 p-0">
          {consequences.map(({ icon: Icon, text }) => (
            <li
              key={text}
              className="grid grid-cols-[15px_minmax(0,1fr)] items-start gap-2.5 text-12 leading-relaxed text-dim"
            >
              <Icon size={15} aria-hidden className="mt-0.5 text-muted" />
              {text}
            </li>
          ))}
        </ul>

        <section className="w-full rounded-12 border border-edge bg-inset px-3.5 py-3.5">
          <h2 className="m-0 mb-1.5 flex items-center gap-2 text-13 font-[640] text-fg">
            <Gavel size={15} aria-hidden />
            {tri(
              lang,
              "Acha que houve um engano?",
              "Think this is a mistake?",
              "¿Crees que hubo un error?",
            )}
          </h2>
          <p className="m-0 text-12 leading-relaxed text-muted">
            {tri(
              lang,
              "Escreva para a equipe com o seu @ e o que aconteceu. Toda contestação é lida por uma pessoa, e a decisão pode ser revertida. As regras que a moderação aplica estão nas diretrizes da comunidade.",
              "Write to the team with your handle and what happened. Every appeal is read by a person, and a decision can be reversed. The rules moderation applies are in the community guidelines.",
              "Escribe al equipo con tu @ y lo que pasó. Cada apelación la lee una persona, y la decisión puede revertirse. Las reglas que aplica moderación están en las normas de la comunidad.",
            )}
          </p>
        </section>

        <div className="grid w-full gap-2.5">
          <div className="flex w-full flex-wrap gap-2.5">
            <a href={appeal} className={primaryAction} data-ui>
              <Mail size={15} aria-hidden />
              {tri(
                lang,
                "Contestar decisão",
                "Appeal this decision",
                "Apelar la decisión",
              )}
            </a>
            <Link
              href={guidelinesHref(lang)}
              prefetch={false}
              target="_blank"
              className={secondaryAction}
              data-ui
            >
              <ScrollText size={15} aria-hidden />
              {guidelinesLabel(lang)}
            </Link>
          </div>
          <div className="flex w-full flex-wrap items-start gap-2.5">
            <SuspensionExport
              lang={lang}
              username={username}
              className={secondaryAction}
            />
            {/* A form, not a link: the route only signs out on POST, so a
                link here answered 405 and left the account signed in. Last
                and quiet, so the appeal is the thing being offered. Only
                this account leaves the browser, with its notifications
                here; another one in it becomes active. */}
            <LeaveAccountForm
              lang={lang}
              className="flex flex-1 sm:ml-auto sm:flex-none"
            >
              <button type="submit" className={quietAction} data-ui>
                <LogOut size={15} aria-hidden />
                {t.signOut}
              </button>
            </LeaveAccountForm>
          </div>
        </div>
      </div>
    </main>
  );
}
