import type { LucideIcon } from "lucide-react";
import {
  BadgeCheck,
  Eye,
  FileText,
  Fingerprint,
  RefreshCw,
  Scale,
  SearchCheck,
  ShieldAlert,
  UserRound,
} from "lucide-react";
import {
  ExternalAction,
  IconTile,
  SectionHeading,
  pageColumnClass,
  pageTitleClass,
  primaryActionClass,
} from "@/components/shared/page-sections";
import { VerifiedMark } from "./verified-badge";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

export const VERIFICATION_FORM = "https://forms.gle/xATkgcuaDvw2dCz3A";

type Item = { icon: LucideIcon; title: string; body: string };

/** The public page that says what the verified badge means and how to ask for it. */
export function VerificationExplainer({ lang }: { lang: UiLang }) {
  const t = (pt: string, en: string, es: string) => tri(lang, pt, en, es);

  const principles: Item[] = [
    {
      icon: Fingerprint,
      title: t(
        "Identidade autêntica",
        "Authentic identity",
        "Identidad auténtica",
      ),
      body: t(
        "O selo indica que a moderação confirmou que a conta representa a pessoa, marca, projeto ou organização apresentada no perfil.",
        "The badge indicates that moderation confirmed the account represents the person, brand, project, or organization shown on the profile.",
        "La insignia indica que moderación confirmó que la cuenta representa a la persona, marca, proyecto u organización mostrada en el perfil.",
      ),
    },
    {
      icon: Scale,
      title: t(
        "Um sinal, não um endosso",
        "A signal, not an endorsement",
        "Una señal, no un respaldo",
      ),
      body: t(
        "A verificação ajuda a reconhecer quem está falando. Ela não significa que o uloggd concorda com opiniões, avaliações ou outros conteúdos da conta.",
        "Verification helps people recognize who is speaking. It does not mean uloggd agrees with the account's opinions, reviews, or other content.",
        "La verificación ayuda a reconocer quién habla. No significa que uloggd esté de acuerdo con las opiniones, reseñas u otros contenidos de la cuenta.",
      ),
    },
    {
      icon: Eye,
      title: t("Análise humana", "Human review", "Revisión humana"),
      body: t(
        "Cada solicitação é avaliada pela moderação. Enviar o formulário não garante o selo, e podemos pedir informações adicionais para confirmar a identidade.",
        "Every request is reviewed by moderation. Submitting the form does not guarantee a badge, and we may request more information to confirm identity.",
        "Cada solicitud es evaluada por moderación. Enviar el formulario no garantiza la insignia y podemos pedir más información para confirmar la identidad.",
      ),
    },
  ];

  const steps: Item[] = [
    {
      icon: FileText,
      title: t("Você pede", "You apply", "Tú lo pides"),
      body: t(
        "Preencha a solicitação com seu perfil do uloggd e referências públicas que ajudem a confirmar a identidade.",
        "Submit your uloggd profile and public references that help confirm the identity.",
        "Envía tu perfil de uloggd y referencias públicas que ayuden a confirmar la identidad.",
      ),
    },
    {
      icon: SearchCheck,
      title: t("A moderação confere", "Moderation checks", "Moderación revisa"),
      body: t(
        "A moderação confere autenticidade, contexto público e consistência entre as informações apresentadas.",
        "Moderation checks authenticity, public context, and consistency across the information provided.",
        "Moderación comprueba la autenticidad, el contexto público y la coherencia de la información presentada.",
      ),
    },
    {
      icon: BadgeCheck,
      title: t("O selo aparece", "The badge appears", "La insignia aparece"),
      body: t(
        "Se a verificação for aprovada, o selo passa a acompanhar a identidade da conta nas áreas públicas do uloggd.",
        "If approved, the badge follows the account identity across public areas of uloggd.",
        "Si se aprueba, la insignia acompaña la identidad de la cuenta en las áreas públicas de uloggd.",
      ),
    },
  ];

  const apply = t(
    "Solicitar verificação",
    "Request verification",
    "Solicitar verificación",
  );

  return (
    <main className={pageColumnClass}>
      {/* Hero. From the top, not centred: the card beside the words is
          taller than they are, and centring them against it put the title
          below where Sobre's, Marca's and Desenvolvedores' start. */}
      <section
        className="grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-16"
        aria-labelledby="verification-title"
      >
        <div className="flex flex-col gap-5">
          <h1 id="verification-title" className={pageTitleClass}>
            {t("Verificação", "Verification", "Verificación")}
          </h1>
          <p className="max-w-[600px] text-16 leading-relaxed text-dim">
            {t(
              "O selo de verificado é uma indicação visual de autenticidade. Ele existe para reduzir dúvidas sobre identidade e tornar as conversas da comunidade mais claras.",
              "The verification badge is a visual signal of authenticity. It exists to reduce uncertainty about identity and make community conversations clearer.",
              "La insignia de verificación es una señal visual de autenticidad. Existe para reducir dudas sobre la identidad y hacer más claras las conversaciones de la comunidad.",
            )}
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <ExternalAction
              href={VERIFICATION_FORM}
              className={primaryActionClass}
            >
              {apply}
            </ExternalAction>
          </div>
        </div>

        {/* What the badge looks like where it is seen: beside a name. */}
        <div
          className="relative grid place-items-center rounded-16 border border-line bg-panel px-6 py-10 max-sm:hidden"
          aria-hidden
        >
          <div className="grid size-28 place-items-center rounded-full border border-brand/25 bg-brand-wash">
            <VerifiedMark size={64} />
          </div>
          <div className="mt-7 flex w-full max-w-[260px] items-center gap-3 rounded-12 border border-line bg-raised p-3">
            <span className="grid size-10 flex-none place-items-center rounded-full bg-inset text-muted">
              <UserRound size={20} />
            </span>
            <span className="flex min-w-0 flex-col gap-1">
              <span className="flex items-center gap-1.5 text-14 font-semibold text-fg">
                {t("Seu nome", "Your name", "Tu nombre")}
                <VerifiedMark size={16} />
              </span>
              <span className="text-12 text-muted">@uloggd</span>
            </span>
          </div>
        </div>
      </section>

      {/* What it means */}
      <section
        className="flex flex-col gap-10"
        aria-labelledby="verification-meaning"
      >
        <SectionHeading
          id="verification-meaning"
          eyebrow={t(
            "O que o selo significa",
            "What the badge means",
            "Qué significa la insignia",
          )}
          title={t(
            "Saber quem está falando",
            "Knowing who is speaking",
            "Saber quién habla",
          )}
          lead={t(
            "Em uma comunidade feita de opiniões pessoais, reconhecer a origem de uma voz importa. A verificação confirma identidade; o conteúdo continua sendo responsabilidade de quem o publica.",
            "In a community built around personal opinions, knowing where a voice comes from matters. Verification confirms identity; content remains the publisher's responsibility.",
            "En una comunidad basada en opiniones personales, importa reconocer el origen de una voz. La verificación confirma la identidad; el contenido sigue siendo responsabilidad de quien lo publica.",
          )}
        />
        <ul className="grid gap-3 md:grid-cols-3">
          {principles.map((principle) => (
            <li
              key={principle.title}
              className="flex flex-col gap-4 rounded-12 border border-line bg-panel p-5"
            >
              <IconTile icon={principle.icon} />
              <div className="flex flex-col gap-1.5">
                <h3 className="text-15 font-semibold text-fg">
                  {principle.title}
                </h3>
                <p className="text-13 leading-relaxed text-dim">
                  {principle.body}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {/* How it works */}
      <section
        className="flex flex-col gap-10"
        aria-labelledby="verification-steps"
      >
        <SectionHeading
          id="verification-steps"
          eyebrow={t("Como funciona", "How it works", "Cómo funciona")}
          title={t(
            "Três passos, todos revisados por pessoas",
            "Three steps, all reviewed by people",
            "Tres pasos, todos revisados por personas",
          )}
        />
        <ol className="grid gap-8 md:grid-cols-3 md:gap-6">
          {steps.map((step, index) => (
            <li key={step.title} className="flex flex-col gap-4">
              <div className="flex items-center gap-3">
                <IconTile icon={step.icon} size="lg" />
                <span className="text-12 font-semibold text-muted tabular-nums">
                  {t("Passo", "Step", "Paso")} {index + 1}
                </span>
              </div>
              <h3 className="text-17 font-[700] tracking-[-0.015em] text-fg">
                {step.title}
              </h3>
              <p className="text-14 leading-relaxed text-dim">{step.body}</p>
            </li>
          ))}
        </ol>
        <div className="flex flex-col items-start gap-4 rounded-12 border border-line bg-panel p-5 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex max-w-[620px] gap-3 text-13 leading-relaxed text-dim">
            <ShieldAlert
              className="mt-0.5 flex-none text-warning"
              size={18}
              aria-hidden
            />
            {t(
              "O formulário abre no Google Forms. Nunca envie sua senha, código de acesso ou chave de segurança.",
              "The application opens in Google Forms. Never submit your password, sign-in code, or security key.",
              "El formulario se abre en Google Forms. Nunca envíes tu contraseña, código de acceso o llave de seguridad.",
            )}
          </p>
          <ExternalAction
            href={VERIFICATION_FORM}
            className={`${primaryActionClass} flex-none`}
          >
            {t("Abrir formulário", "Open application form", "Abrir formulario")}
          </ExternalAction>
        </div>
      </section>

      {/* After approval */}
      <section
        className="flex flex-col gap-5 rounded-16 border border-line bg-panel p-6 sm:flex-row sm:gap-6 sm:p-10"
        aria-labelledby="verification-after"
      >
        <IconTile icon={RefreshCw} size="lg" />
        <div className="flex max-w-[680px] flex-col gap-3">
          <h2
            id="verification-after"
            className="text-[clamp(1.375rem,2.6vw,1.75rem)] leading-[1.15] font-[740] tracking-[-0.03em] text-fg"
          >
            {t(
              "Depois da aprovação",
              "After approval",
              "Después de la aprobación",
            )}
          </h2>
          <p className="text-14 leading-relaxed text-dim">
            {t(
              "Mudanças que tornem a conta enganosa, transferência de controle ou perda dos sinais usados na análise podem levar a uma nova revisão ou à remoção do selo.",
              "Changes that make an account misleading, a transfer of control, or loss of the signals used during review may lead to another review or removal of the badge.",
              "Los cambios que hagan engañosa una cuenta, la transferencia de control o la pérdida de las señales usadas en la revisión pueden llevar a una nueva revisión o a retirar la insignia.",
            )}
          </p>
        </div>
      </section>
    </main>
  );
}
