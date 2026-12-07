import Image from "next/image";
import { Check, Download, MessageCircle, Type, X } from "lucide-react";
import {
  IconTile,
  SectionHeading,
  pageColumnClass,
  pageTitleClass,
  primaryActionClass,
  secondaryActionClass,
} from "@/components/shared/page-sections";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { CopyColor } from "./copy-color";

/** The files offered for download, as they are in /public. */
const LOGO_FILE = "/logo.jpg";
const ICON_FILE = "/icons/icon-512.png";

/** The mark, as the brand draws it: a rounded square. */
function Mark({ size, className }: { size: number; className?: string }) {
  return (
    <Image
      className={cn("rounded-[22%] object-cover", className)}
      src={LOGO_FILE}
      alt=""
      width={size}
      height={size}
    />
  );
}

/** The mark and the name side by side, the way the sidebar shows them. */
function Lockup({ tone }: { tone: "dark" | "light" }) {
  return (
    <span
      className={cn(
        "flex items-center gap-3 text-[2rem] font-[760] tracking-[-0.055em]",
        tone === "dark" ? "text-[#f4f2f6]" : "text-[#17191e]",
      )}
    >
      <Mark size={48} />
      uloggd
    </span>
  );
}

export function BrandingPage({
  lang,
  contactEmail,
}: {
  lang: UiLang;
  contactEmail: string;
}) {
  const t = (pt: string, en: string, es: string) => tri(lang, pt, en, es);

  const colors: { name: string; hex: string; use: string; dark?: boolean }[] = [
    {
      name: t("Índigo", "Indigo", "Índigo"),
      hex: "#5865F2",
      use: t(
        "A cor da marca: botões, destaques, o que pede ação.",
        "The brand colour: buttons, highlights, what asks for action.",
        "El color de la marca: botones, destacados, lo que pide acción.",
      ),
      dark: true,
    },
    {
      name: t("Índigo claro", "Light indigo", "Índigo claro"),
      hex: "#7983F5",
      use: t(
        "O destaque sobre fundos escuros.",
        "The accent on dark backgrounds.",
        "El acento sobre fondos oscuros.",
      ),
      dark: true,
    },
    {
      name: t("Índigo profundo", "Deep indigo", "Índigo profundo"),
      hex: "#4855D6",
      use: t(
        "O destaque sobre fundos claros.",
        "The accent on light backgrounds.",
        "El acento sobre fondos claros.",
      ),
      dark: true,
    },
    {
      name: t("Console", "Console", "Consola"),
      hex: "#0B0A0D",
      use: t(
        "O fundo do tema escuro.",
        "The dark theme's background.",
        "El fondo del tema oscuro.",
      ),
      dark: true,
    },
    {
      name: t("Painel", "Panel", "Panel"),
      hex: "#17151B",
      use: t(
        "Cartões e superfícies no escuro.",
        "Cards and surfaces in the dark.",
        "Tarjetas y superficies en oscuro.",
      ),
      dark: true,
    },
    {
      name: t("Tela", "Screen", "Pantalla"),
      hex: "#F4F2F6",
      use: t(
        "O texto no escuro e o branco da marca.",
        "Text in the dark, and the brand's white.",
        "El texto en oscuro y el blanco de la marca.",
      ),
    },
  ];

  const dos = [
    t(
      "Deixe espaço livre em volta do logo, pelo menos metade da largura do símbolo.",
      "Leave clear space around the logo, at least half the mark's width.",
      "Deja espacio libre alrededor del logo, al menos la mitad del ancho del símbolo.",
    ),
    t(
      "Use o logo sobre fundos lisos, claros ou escuros, com bom contraste.",
      "Place the logo on plain backgrounds, light or dark, with good contrast.",
      "Usa el logo sobre fondos lisos, claros u oscuros, con buen contraste.",
    ),
    t(
      "Use os arquivos desta página, sem redesenhar.",
      "Use the files on this page, without redrawing them.",
      "Usa los archivos de esta página, sin redibujarlos.",
    ),
  ];

  const donts: { label: string; className: string }[] = [
    {
      label: t("Não estique", "Don't stretch it", "No lo estires"),
      className: "scale-x-[1.45]",
    },
    {
      label: t("Não gire", "Don't rotate it", "No lo gires"),
      className: "-rotate-[18deg]",
    },
    {
      label: t(
        "Não troque as cores",
        "Don't recolour it",
        "No cambies los colores",
      ),
      className: "invert",
    },
    {
      label: t(
        "Não adicione efeitos",
        "Don't add effects",
        "No añadas efectos",
      ),
      className: "shadow-[6px_8px_0_#ea6a6a] blur-[1px]",
    },
  ];

  const name = [
    { text: "uloggd", ok: true },
    { text: "Uloggd", ok: false },
    { text: "ULOGGD", ok: false },
    { text: "U-Loggd", ok: false },
  ];

  return (
    <main className={pageColumnClass}>
      {/* Hero. From the top, not centred: the mark's square is taller than
          the words, and centring them against it put the title about 60px
          below where Sobre's and Desenvolvedores' start. */}
      <section
        className="grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-16"
        aria-labelledby="branding-title"
      >
        <div className="flex flex-col gap-5">
          <h1 id="branding-title" className={pageTitleClass}>
            {t("Marca", "Branding", "Marca")}
          </h1>
          <p className="max-w-[600px] text-16 leading-relaxed text-dim">
            {t(
              "O logo, as cores e o jeito certo de escrever o nome do uloggd. Pode usar para falar da gente, num vídeo, num artigo ou no seu projeto: só siga estas regras para a marca continuar reconhecível.",
              "The logo, the colours and the right way to write uloggd's name. Use them to talk about us, in a video, an article or your project: just follow these rules so the brand stays recognisable.",
              "El logo, los colores y la forma correcta de escribir el nombre de uloggd. Úsalos para hablar de nosotros, en un video, un artículo o tu proyecto: solo sigue estas reglas para que la marca siga siendo reconocible.",
            )}
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <a
              className={primaryActionClass}
              href={LOGO_FILE}
              download="uloggd-logo.jpg"
              data-ui
            >
              <Download size={16} aria-hidden />
              {t("Baixar o logo", "Download the logo", "Descargar el logo")}
            </a>
            <a
              className={secondaryActionClass}
              href={`mailto:${contactEmail}`}
              data-ui
            >
              {t("Falar com a gente", "Get in touch", "Escríbenos")}
            </a>
          </div>
        </div>
        <div
          className="grid aspect-square place-items-center rounded-16 border border-line bg-[radial-gradient(circle_at_50%_40%,rgb(88_101_242/22%),transparent_65%)] max-lg:max-w-[360px] max-sm:hidden"
          aria-hidden
        >
          <Mark
            size={168}
            className="shadow-[0_24px_60px_rgb(88_101_242/28%)]"
          />
        </div>
      </section>

      {/* Logo */}
      <section className="flex flex-col gap-10" aria-labelledby="branding-logo">
        <SectionHeading
          id="branding-logo"
          eyebrow={t("Logo", "Logo", "Logo")}
          title={t(
            "O símbolo e o nome",
            "The mark and the name",
            "El símbolo y el nombre",
          )}
          lead={t(
            "O símbolo funciona sozinho, como ícone. Com o nome ao lado, ele apresenta o uloggd.",
            "The mark works alone, as an icon. With the name beside it, it introduces uloggd.",
            "El símbolo funciona solo, como ícono. Con el nombre al lado, presenta uloggd.",
          )}
        />
        <div className="grid gap-3 md:grid-cols-2">
          {(["dark", "light"] as const).map((tone) => (
            <figure
              key={tone}
              className="flex flex-col overflow-hidden rounded-12 border border-line"
            >
              <div
                className={cn(
                  "grid min-h-56 place-items-center p-10",
                  tone === "dark" ? "bg-[#0b0a0d]" : "bg-[#f4f2f6]",
                )}
              >
                <Lockup tone={tone} />
              </div>
              <figcaption className="flex items-center justify-between gap-3 border-t border-line bg-panel px-4 py-3 text-13 text-dim">
                {tone === "dark"
                  ? t(
                      "Sobre fundo escuro",
                      "On a dark background",
                      "Sobre fondo oscuro",
                    )
                  : t(
                      "Sobre fundo claro",
                      "On a light background",
                      "Sobre fondo claro",
                    )}
              </figcaption>
            </figure>
          ))}
        </div>
        <ul className="grid gap-3 sm:grid-cols-2">
          {[
            {
              file: LOGO_FILE,
              download: "uloggd-logo.jpg",
              title: t("Símbolo", "Mark", "Símbolo"),
              detail: "JPG · 1280 × 1280",
            },
            {
              file: ICON_FILE,
              download: "uloggd-icon.png",
              title: t("Ícone do app", "App icon", "Ícono de la app"),
              detail: "PNG · 512 × 512",
            },
          ].map((asset) => (
            <li
              key={asset.file}
              className="flex items-center gap-4 rounded-12 border border-line bg-panel p-4"
            >
              <Image
                className="flex-none rounded-10 object-cover"
                src={asset.file}
                alt=""
                width={48}
                height={48}
              />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-14 font-semibold text-fg">
                  {asset.title}
                </span>
                <span className="text-12 text-muted">{asset.detail}</span>
              </div>
              <a
                className={cn(secondaryActionClass, "min-h-9 px-3")}
                href={asset.file}
                download={asset.download}
                data-ui
              >
                <Download size={15} aria-hidden />
                {t("Baixar", "Download", "Descargar")}
              </a>
            </li>
          ))}
        </ul>
      </section>

      {/* Usage */}
      <section
        className="flex flex-col gap-10"
        aria-labelledby="branding-usage"
      >
        <SectionHeading
          id="branding-usage"
          eyebrow={t("Como usar", "How to use it", "Cómo usarlo")}
          title={t(
            "O logo do jeito que ele é",
            "The logo as it is",
            "El logo tal como es",
          )}
        />
        <ul className="flex flex-col gap-3">
          {dos.map((rule) => (
            <li
              key={rule}
              className="flex items-start gap-3 text-14 leading-relaxed text-dim"
            >
              <span className="mt-0.5 grid size-5 flex-none place-items-center rounded-full bg-success/15 text-success">
                <Check size={13} strokeWidth={2.6} aria-hidden />
              </span>
              {rule}
            </li>
          ))}
        </ul>
        <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {donts.map((dont) => (
            <li
              key={dont.label}
              className="flex flex-col overflow-hidden rounded-12 border border-line bg-panel"
            >
              <div
                className="grid h-40 place-items-center overflow-hidden bg-inset"
                aria-hidden
              >
                <Mark size={72} className={dont.className} />
              </div>
              <span className="flex items-center gap-2 border-t border-line px-4 py-3 text-13 font-semibold text-fg">
                <span className="grid size-5 flex-none place-items-center rounded-full bg-danger/15 text-danger">
                  <X size={13} strokeWidth={2.6} aria-hidden />
                </span>
                {dont.label}
              </span>
            </li>
          ))}
        </ul>
      </section>

      {/* Name */}
      <section className="flex flex-col gap-10" aria-labelledby="branding-name">
        <SectionHeading
          id="branding-name"
          eyebrow={t("O nome", "The name", "El nombre")}
          title={t(
            "Sempre minúsculo, sempre junto",
            "Always lower case, always one word",
            "Siempre en minúsculas, siempre junto",
          )}
          lead={t(
            "Mesmo no começo de uma frase: uloggd. É assim que ele aparece no logo, e é assim que se escreve.",
            "Even at the start of a sentence: uloggd. That is how it appears in the logo, and how it is written.",
            "Incluso al comienzo de una frase: uloggd. Así aparece en el logo, y así se escribe.",
          )}
        />
        <ul className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {name.map((spelling) => (
            <li
              key={spelling.text}
              className={cn(
                "flex items-center justify-between gap-3 rounded-12 border bg-panel px-5 py-5",
                spelling.ok ? "border-success/40" : "border-line",
              )}
            >
              <span
                className={cn(
                  "text-20 font-[760] tracking-[-0.04em]",
                  spelling.ok
                    ? "text-fg"
                    : "text-muted line-through decoration-danger/60",
                )}
              >
                {spelling.text}
              </span>
              <span
                className={cn(
                  "grid size-6 flex-none place-items-center rounded-full",
                  spelling.ok
                    ? "bg-success/15 text-success"
                    : "bg-danger/15 text-danger",
                )}
                aria-label={
                  spelling.ok
                    ? t("Certo", "Right", "Correcto")
                    : t("Errado", "Wrong", "Incorrecto")
                }
              >
                {spelling.ok ? (
                  <Check size={14} strokeWidth={2.6} />
                ) : (
                  <X size={14} strokeWidth={2.6} />
                )}
              </span>
            </li>
          ))}
        </ul>
      </section>

      {/* Colours */}
      <section
        className="flex flex-col gap-10"
        aria-labelledby="branding-colors"
      >
        <SectionHeading
          id="branding-colors"
          eyebrow={t("Cores", "Colours", "Colores")}
          title={t(
            "Índigo, sobre escuro",
            "Indigo, on dark",
            "Índigo, sobre oscuro",
          )}
          lead={t(
            "O uloggd nasceu no escuro e o índigo é o que chama atenção. Clique num código para copiar.",
            "uloggd was born in the dark, and the indigo is what draws the eye. Click a code to copy it.",
            "uloggd nació en lo oscuro, y el índigo es lo que llama la atención. Haz clic en un código para copiarlo.",
          )}
        />
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {colors.map((color) => (
            <li
              key={color.hex}
              className="flex flex-col overflow-hidden rounded-12 border border-line bg-panel"
            >
              <div
                className={cn(
                  "flex h-28 items-end p-4 text-15 font-semibold",
                  color.dark ? "text-white" : "text-[#17191e]",
                )}
                style={{ backgroundColor: color.hex }}
              >
                {color.name}
              </div>
              <div className="flex flex-col gap-1.5 p-4">
                <span className="-ml-1.5">
                  <CopyColor hex={color.hex} lang={lang} />
                </span>
                <span className="text-13 leading-relaxed text-dim">
                  {color.use}
                </span>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {/* Type */}
      <section className="flex flex-col gap-10" aria-labelledby="branding-type">
        <SectionHeading
          id="branding-type"
          eyebrow={t("Tipografia", "Typography", "Tipografía")}
          title="Inter"
          lead={t(
            "A fonte da interface e da marca. Títulos em peso alto e espaçamento apertado; texto corrido no peso normal.",
            "The interface's and the brand's typeface. Headings heavy and tightly spaced; running text at a regular weight.",
            "La fuente de la interfaz y de la marca. Títulos con peso alto y espaciado ajustado; texto corrido en peso normal.",
          )}
        />
        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
          <div className="flex flex-col justify-between gap-6 rounded-12 border border-line bg-panel p-6">
            <IconTile icon={Type} />
            <span className="text-[6rem] leading-none font-[760] tracking-[-0.06em] text-fg">
              Aa
            </span>
            <a
              className="w-fit text-13 font-semibold text-brand-bright no-underline hover:underline"
              href="https://fonts.google.com/specimen/Inter"
              target="_blank"
              rel="noreferrer"
              data-ui
            >
              Google Fonts
            </a>
          </div>
          <ul className="flex flex-col divide-y divide-line rounded-12 border border-line bg-panel">
            {[
              {
                weight: "font-[780]",
                label: t("Título", "Heading", "Título"),
                sample: t(
                  "Sua vida com jogos",
                  "Your life with games",
                  "Tu vida con los juegos",
                ),
                size: "text-28 tracking-[-0.045em]",
              },
              {
                weight: "font-semibold",
                label: t("Subtítulo", "Subheading", "Subtítulo"),
                sample: t(
                  "O que você está jogando?",
                  "What are you playing?",
                  "¿Qué estás jugando?",
                ),
                size: "text-18 tracking-[-0.015em]",
              },
              {
                weight: "font-normal",
                label: t("Texto", "Body", "Texto"),
                sample: t(
                  "Registre cada sessão, escreva o que achou e monte suas listas.",
                  "Log every session, write what you thought and build your lists.",
                  "Registra cada sesión, escribe lo que pensaste y arma tus listas.",
                ),
                size: "text-14 leading-relaxed",
              },
            ].map((row) => (
              <li key={row.label} className="flex flex-col gap-1.5 p-5">
                <span className="text-11 font-semibold text-muted">
                  {row.label}
                </span>
                <span className={cn("text-fg", row.weight, row.size)}>
                  {row.sample}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Closing */}
      <section
        className="flex flex-col items-start gap-6 rounded-16 border border-line bg-panel p-6 sm:p-10 md:flex-row md:items-center md:justify-between"
        aria-labelledby="branding-next"
      >
        <div className="flex max-w-[560px] flex-col gap-3">
          <h2
            id="branding-next"
            className="text-[clamp(1.5rem,3vw,2rem)] leading-[1.1] font-[740] tracking-[-0.035em] text-balance text-fg"
          >
            {t(
              "Precisa de outra coisa?",
              "Need something else?",
              "¿Necesitas otra cosa?",
            )}
          </h2>
          <p className="text-14 leading-relaxed text-dim">
            {t(
              "Outro formato, uma parceria ou uma dúvida sobre como usar a marca: fala com a gente. Usar o logo não significa parceria nem apoio do uloggd.",
              "Another format, a partnership or a question about using the brand: get in touch. Using the logo does not imply a partnership with or endorsement by uloggd.",
              "Otro formato, una colaboración o una duda sobre cómo usar la marca: escríbenos. Usar el logo no implica colaboración ni respaldo de uloggd.",
            )}
          </p>
        </div>
        <a
          className={primaryActionClass}
          href={`mailto:${contactEmail}`}
          data-ui
        >
          <MessageCircle size={16} aria-hidden />
          {t("Falar com a gente", "Get in touch", "Escríbenos")}
        </a>
      </section>
    </main>
  );
}
