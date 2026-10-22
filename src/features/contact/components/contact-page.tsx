import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import {
  ArrowRight,
  Braces,
  Camera,
  Gamepad2,
  Gem,
  Heart,
  Library,
  ListOrdered,
  Mail,
  MessageCircle,
  PenLine,
  ShieldCheck,
  Timer,
  Trophy,
  Users,
} from "lucide-react";
import { AmbientBackdrop } from "@/components/shared/ambient-backdrop";
import {
  IconTile,
  pageHeadingClass,
  pageLeadClass,
} from "@/components/shared/page-sections";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  contactAmbienceClass,
  contactAmbienceOffsetClass,
  contactBusinessClass,
  contactFrameClass,
  contactHeaderClass,
  contactMainClass,
  contactMosaicClass,
  contactPageClass,
  contactPanelClass,
  contactPanelLinkClass,
} from "../contact-classes";
import { ContactForm } from "./contact-form";
import { keepEmailWhole } from "./keep-email-whole";

/**
 * The site's features as the about page's hero draws them, which fill the
 * panel's top from 1024px: four to a row, the panel's tiles and the
 * accent's wash in a checkerboard, and one in the accent with the speech
 * bubble this page is about.
 */
const MOSAIC: LucideIcon[] = [
  Library,
  Trophy,
  ListOrdered,
  Camera,
  Gamepad2,
  MessageCircle,
  PenLine,
  Timer,
  Gem,
  Users,
  Heart,
  Mail,
];

/**
 * The panel's top from 1024px, with the ambient decoration under it (or,
 * up to 1024px, in the tiles' place) in the room the panel's layout leaves
 * above its words, drawn by the page and by its loading state alike: it
 * holds nothing that waits for anything.
 */
export function ContactMosaic() {
  return (
    <>
      <div className={contactAmbienceClass}>
        <AmbientBackdrop scene="aside" className={contactAmbienceOffsetClass} />
      </div>
      <ul className={contactMosaicClass} aria-hidden>
        {MOSAIC.map((Icon, index) => (
          <li
            key={index}
            className={cn(
              "grid aspect-square place-items-center rounded-16 border border-line bg-panel text-dim",
              (Math.floor(index / 4) + index) % 2 === 1 &&
                "border-brand/25 bg-brand-wash text-brand-bright",
              Icon === MessageCircle && "border-brand bg-brand text-white",
            )}
          >
            <Icon size={28} strokeWidth={1.7} />
          </li>
        ))}
      </ul>
    </>
  );
}

/**
 * Contato: the form to the team beside a panel that says where a message
 * goes and points to the two pages that already answer some questions (the
 * safety centre and the API documentation). The address for business stays
 * on the page, under the form, as the owner asked.
 */
export function ContactPage({
  lang,
  contactEmail,
  defaultEmail,
}: {
  lang: UiLang;
  contactEmail: string;
  defaultEmail: string;
}) {
  const t = (pt: string, en: string, es: string) => tri(lang, pt, en, es);
  const elsewhere = [
    {
      icon: ShieldCheck,
      href: `/${lang}/safety`,
      title: t("Central de segurança", "Safety centre", "Centro de seguridad"),
      body: t(
        "Como proteger sua conta e denunciar um problema.",
        "How to protect your account and report a problem.",
        "Cómo proteger tu cuenta y denunciar un problema.",
      ),
    },
    {
      icon: Braces,
      href: `/${lang}/developers/docs`,
      title: t(
        "Documentação da API",
        "API documentation",
        "Documentación de la API",
      ),
      body: t(
        "Cada rota, com o que pede e o que devolve.",
        "Every route, what it takes and what it returns.",
        "Cada ruta, con lo que pide y lo que devuelve.",
      ),
    },
  ];

  return (
    <main className={contactPageClass}>
      <div className={contactFrameClass}>
        <section className={contactMainClass} aria-labelledby="contact-title">
          <header className={contactHeaderClass}>
            <h1 id="contact-title" className={pageHeadingClass}>
              {t("Fale com a gente", "Get in touch", "Escríbenos")}
            </h1>
            <p className={pageLeadClass}>
              {t(
                "Dúvida, problema, ideia ou só um oi: escreva aqui e a mensagem chega direto à equipe.",
                "A question, a problem, an idea or just hello: write here and it goes straight to the team.",
                "Una duda, un problema, una idea o solo un saludo: escribe aquí y el mensaje llega directo al equipo.",
              )}
            </p>
          </header>
          <ContactForm
            lang={lang}
            contactEmail={contactEmail}
            defaultEmail={defaultEmail}
          />
          <p className={cn(contactBusinessClass, "m-0")}>
            <Mail size={14} aria-hidden />
            {t(
              "Para assuntos comerciais, escreva para ",
              "For business enquiries, write to ",
              "Para asuntos comerciales, escribe a ",
            )}
            <a
              className="font-semibold text-brand-bright underline decoration-(--underline-quiet) underline-offset-3 hover:decoration-current"
              href={`mailto:${contactEmail}`}
              data-ui
            >
              {contactEmail}
            </a>
          </p>
        </section>

        <aside
          className={contactPanelClass}
          aria-labelledby="contact-elsewhere"
        >
          <ContactMosaic />
          <div className="flex min-w-0 flex-col gap-2">
            <h2
              id="contact-elsewhere"
              className="m-0 text-20 leading-tight font-[700] tracking-[-0.035em] text-balance text-fg sm:text-24"
            >
              {t(
                "Toda mensagem chega à equipe",
                "Every message reaches the team",
                "Cada mensaje llega al equipo",
              )}
            </h2>
            <p className="m-0 max-w-[460px] text-14 leading-relaxed text-pretty text-dim">
              {keepEmailWhole(
                t(
                  "O formulário entrega sua mensagem por e-mail a quem cuida do uloggd. Algumas dúvidas já têm resposta escrita:",
                  "The form delivers your message by email to the people who run uloggd. Some questions already have their answer written down:",
                  "El formulario entrega tu mensaje por correo a quienes cuidan de uloggd. Algunas dudas ya tienen su respuesta escrita:",
                ),
              )}
            </p>
          </div>
          <ul className="m-0 grid min-w-0 list-none gap-2 p-0">
            {elsewhere.map((item) => (
              <li key={item.href} className="min-w-0">
                <Link
                  className={contactPanelLinkClass}
                  href={item.href}
                  data-ui
                >
                  <IconTile icon={item.icon} />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <strong className="text-13 font-semibold text-fg">
                      {item.title}
                    </strong>
                    <span className="text-12 leading-snug text-pretty text-muted">
                      {item.body}
                    </span>
                  </span>
                  <ArrowRight
                    className="flex-none text-muted"
                    size={16}
                    aria-hidden
                  />
                </Link>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </main>
  );
}
