import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import {
  AppWindow,
  ArrowRight,
  Bot,
  BookOpen,
  ChartColumn,
  Gauge,
  KeyRound,
  Library,
  ListOrdered,
  MonitorPlay,
  PenLine,
  ShieldCheck,
  Trophy,
  Camera,
  Users,
  Compass,
  Braces,
} from "lucide-react";
import {
  IconTile,
  SectionHeading,
  pageColumnClass,
  pageTitleClass,
  primaryActionClass,
  secondaryActionClass,
} from "@/components/shared/page-sections";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

type Item = { icon: LucideIcon; title: string; body: string };

/**
 * /developers: what can be built on uloggd, and the two ways in, the portal
 * (apps and their keys) and the documentation. Every capability named here
 * is one the public API has (content/docs).
 */
export function DevelopersLanding({ lang }: { lang: UiLang }) {
  const t = (pt: string, en: string, es: string) => tri(lang, pt, en, es);
  const portal = `/${lang}/developers/applications`;
  const docs = `/${lang}/developers/docs`;

  const ideas: Item[] = [
    {
      icon: Bot,
      title: t(
        "Bots para a sua comunidade",
        "Bots for your community",
        "Bots para tu comunidad",
      ),
      body: t(
        "Mostre no Discord, no Twitch ou onde for o que alguém está jogando, a última review ou a biblioteca, pelo nome de usuário.",
        "Show on Discord, Twitch or anywhere what someone is playing, their latest review or their library, by username.",
        "Muestra en Discord, Twitch o donde sea lo que alguien está jugando, su última reseña o su biblioteca, por nombre de usuario.",
      ),
    },
    {
      icon: ChartColumn,
      title: t(
        "Painéis e estatísticas",
        "Dashboards and stats",
        "Paneles y estadísticas",
      ),
      body: t(
        "Leia o histórico, as jornadas e as notas e transforme em gráficos, retrospectivas ou planilhas.",
        "Read history, journeys and ratings and turn them into charts, retrospectives or spreadsheets.",
        "Lee el historial, los recorridos y las notas y conviértelos en gráficos, resúmenes u hojas de cálculo.",
      ),
    },
    {
      icon: MonitorPlay,
      title: t(
        "Widgets para streams e sites",
        "Widgets for streams and sites",
        "Widgets para streams y sitios",
      ),
      body: t(
        "O jogo atual na tela da live, a lista de favoritos no seu site pessoal, sempre atualizados.",
        "The current game on your stream overlay, your favourites list on your own site, always up to date.",
        "El juego actual en tu stream, tu lista de favoritos en tu sitio, siempre al día.",
      ),
    },
    {
      icon: Library,
      title: t(
        "Importações e sincronia",
        "Imports and sync",
        "Importaciones y sincronía",
      ),
      body: t(
        "Com as permissões de escrita, registre jogos, sessões e listas a partir das suas próprias ferramentas.",
        "With write permissions, log games, sessions and lists from your own tools.",
        "Con permisos de escritura, registra juegos, sesiones y listas desde tus propias herramientas.",
      ),
    },
  ];

  const steps: Item[] = [
    {
      icon: AppWindow,
      title: t("Crie um aplicativo", "Create an app", "Crea una aplicación"),
      body: t(
        "No portal, com nome, ícone e descrição. Cada conta pode ter até 10.",
        "In the portal, with a name, an icon and a description. Each account can have up to 10.",
        "En el portal, con nombre, ícono y descripción. Cada cuenta puede tener hasta 10.",
      ),
    },
    {
      icon: ShieldCheck,
      title: t(
        "Escolha as permissões",
        "Choose its permissions",
        "Elige sus permisos",
      ),
      body: t(
        "Só o que o app precisa: ler a biblioteca, escrever reviews, ler o catálogo.",
        "Only what the app needs: read the library, write reviews, read the catalogue.",
        "Solo lo que la app necesita: leer la biblioteca, escribir reseñas, leer el catálogo.",
      ),
    },
    {
      icon: KeyRound,
      title: t(
        "Gere a chave e chame a API",
        "Make a key and call the API",
        "Genera la clave y llama a la API",
      ),
      body: t(
        "A chave aparece uma vez. Daí é uma requisição HTTP como outra qualquer.",
        "The key is shown once. From there it is an HTTP request like any other.",
        "La clave aparece una vez. Desde ahí es una petición HTTP como cualquier otra.",
      ),
    },
  ];

  const resources: { icon: LucideIcon; label: string; slug: string }[] = [
    {
      icon: Compass,
      label: t("Catálogo", "Catalogue", "Catálogo"),
      slug: "catalog",
    },
    {
      icon: Library,
      label: t("Biblioteca", "Library", "Biblioteca"),
      slug: "library",
    },
    {
      icon: PenLine,
      label: t("Reviews", "Reviews", "Reseñas"),
      slug: "reviews",
    },
    {
      icon: BookOpen,
      label: t("Diário", "Journal", "Diario"),
      slug: "journal",
    },
    { icon: ListOrdered, label: t("Listas", "Lists", "Listas"), slug: "lists" },
    {
      icon: Camera,
      label: t("Capturas", "Screenshots", "Capturas"),
      slug: "screenshots",
    },
    {
      icon: Trophy,
      label: t("Premiações", "Awards", "Premios"),
      slug: "awards",
    },
    { icon: Users, label: t("Social", "Social", "Social"), slug: "social" },
  ];

  const promises: Item[] = [
    {
      icon: ShieldCheck,
      title: t(
        "Nunca mais do que o dono",
        "Never more than its owner",
        "Nunca más que su dueño",
      ),
      body: t(
        "Uma chave roda como a conta que a criou. As mesmas regras do site decidem o que ela pode fazer.",
        "A key runs as the account that made it. The site's own rules decide what it may do.",
        "Una clave actúa como la cuenta que la creó. Las mismas reglas del sitio deciden lo que puede hacer.",
      ),
    },
    {
      icon: Gauge,
      title: t("Limites claros", "Clear limits", "Límites claros"),
      body: t(
        "Cada resposta diz quanto ainda cabe na janela e quando ela renova.",
        "Every response says how much is left in the window and when it resets.",
        "Cada respuesta dice cuánto queda en la ventana y cuándo se renueva.",
      ),
    },
    {
      icon: Braces,
      title: t("Um formato só", "One shape", "Un solo formato"),
      body: t(
        "Coleções respondem { data, page }, recursos { data } e falhas { error }. Sem surpresas.",
        "Collections answer { data, page }, resources { data } and failures { error }. No surprises.",
        "Las colecciones responden { data, page }, los recursos { data } y los fallos { error }. Sin sorpresas.",
      ),
    },
  ];

  return (
    <main className={pageColumnClass}>
      {/* Hero */}
      <section
        className="grid items-center gap-10 lg:grid-cols-[minmax(0,1fr)_420px] lg:gap-14"
        aria-labelledby="developers-title"
      >
        <div className="flex flex-col gap-5">
          <span className="text-12 font-semibold tracking-[0.08em] text-brand-bright uppercase">
            uloggd Developers
          </span>
          <h1 id="developers-title" className={pageTitleClass}>
            {t(
              "Construa em cima da sua vida com jogos.",
              "Build on top of your life with games.",
              "Construye sobre tu vida con los juegos.",
            )}
          </h1>
          <p className="max-w-[600px] text-16 leading-relaxed text-dim">
            {t(
              "A API pública do uloggd lê e escreve bibliotecas, reviews, listas, jornadas e o catálogo de jogos. Crie um aplicativo, escolha as permissões e comece.",
              "uloggd's public API reads and writes libraries, reviews, lists, journeys and the game catalogue. Create an app, choose its permissions and start.",
              "La API pública de uloggd lee y escribe bibliotecas, reseñas, listas, recorridos y el catálogo de juegos. Crea una aplicación, elige sus permisos y empieza.",
            )}
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <Link className={primaryActionClass} href={portal} data-ui>
              <AppWindow size={16} aria-hidden />
              {t("Abrir o portal", "Open the portal", "Abrir el portal")}
            </Link>
            <Link className={secondaryActionClass} href={docs} data-ui>
              <BookOpen size={16} aria-hidden />
              {t(
                "Ler a documentação",
                "Read the docs",
                "Leer la documentación",
              )}
            </Link>
          </div>
        </div>

        {/* The first request, as it is made. */}
        <figure className="flex flex-col overflow-hidden rounded-16 border border-line bg-panel">
          <figcaption className="flex items-center gap-2 border-b border-line px-4 py-3 text-12 font-semibold text-dim">
            <span className="size-2.5 rounded-full bg-danger/60" aria-hidden />
            <span className="size-2.5 rounded-full bg-warning/60" aria-hidden />
            <span className="size-2.5 rounded-full bg-success/60" aria-hidden />
            <span className="ml-2">
              {t(
                "A primeira requisição",
                "The first request",
                "La primera petición",
              )}
            </span>
          </figcaption>
          <pre className="overflow-x-auto bg-inset p-4 font-mono text-12 leading-relaxed text-fg">
            <code>
              <span className="text-brand-bright">curl</span>
              {" https://uloggd.com/api/v1/me \\\n  -H "}
              <span className="text-success">
                {'"Authorization: Bearer ulg_live_…"'}
              </span>
              {"\n\n"}
              <span className="text-muted">{"// 200"}</span>
              {
                '\n{\n  "key": { "scopes": ["library.read"] },\n  "owner": { "username": "ada" }\n}'
              }
            </code>
          </pre>
        </figure>
      </section>

      {/* What can be built */}
      <section
        className="flex flex-col gap-10"
        aria-labelledby="developers-ideas"
      >
        <SectionHeading
          id="developers-ideas"
          eyebrow={t(
            "O que dá pra construir",
            "What you can build",
            "Qué puedes construir",
          )}
          title={t(
            "Do bot da sua comunidade ao seu próprio app",
            "From your community's bot to your own app",
            "Del bot de tu comunidad a tu propia app",
          )}
        />
        <ul className="grid gap-3 sm:grid-cols-2">
          {ideas.map((idea) => (
            <li
              key={idea.title}
              className="flex gap-4 rounded-14 border border-line bg-panel p-5"
            >
              <IconTile icon={idea.icon} size="lg" />
              <div className="flex min-w-0 flex-col gap-1.5">
                <h3 className="text-16 font-semibold text-fg">{idea.title}</h3>
                <p className="text-13 leading-relaxed text-dim">{idea.body}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {/* How */}
      <section
        className="flex flex-col gap-10"
        aria-labelledby="developers-steps"
      >
        <SectionHeading
          id="developers-steps"
          eyebrow={t("Como começar", "How to start", "Cómo empezar")}
          title={t(
            "Três passos até a primeira chamada",
            "Three steps to the first call",
            "Tres pasos hasta la primera llamada",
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
      </section>

      {/* Resources */}
      <section
        className="flex flex-col gap-10"
        aria-labelledby="developers-resources"
      >
        <SectionHeading
          id="developers-resources"
          eyebrow={t("Na API", "In the API", "En la API")}
          title={t(
            "Tudo que o site tem, pela API",
            "Everything the site has, through the API",
            "Todo lo que tiene el sitio, por la API",
          )}
          lead={t(
            "Cada recurso tem sua página na documentação, com endpoints, permissões e exemplos.",
            "Every resource has its page in the docs, with endpoints, permissions and examples.",
            "Cada recurso tiene su página en la documentación, con endpoints, permisos y ejemplos.",
          )}
        />
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {resources.map((resource) => (
            <li key={resource.slug}>
              <Link
                className="flex items-center gap-3 rounded-14 border border-line bg-panel p-4 text-14 font-semibold text-fg no-underline transition-colors duration-(--motion-quick) hover:border-brand/40 hover:bg-hover hover:text-fg focus-visible:outline-2 focus-visible:outline-brand-bright"
                href={`${docs}/resources/${resource.slug}`}
                data-ui
              >
                <resource.icon
                  size={18}
                  className="flex-none text-brand-bright"
                  aria-hidden
                />
                <span className="min-w-0 truncate">{resource.label}</span>
                <ArrowRight
                  size={14}
                  className="ml-auto flex-none text-muted"
                  aria-hidden
                />
              </Link>
            </li>
          ))}
        </ul>
        <ul className="grid gap-x-10 gap-y-8 md:grid-cols-3">
          {promises.map((promise) => (
            <li key={promise.title} className="flex flex-col gap-3">
              <IconTile icon={promise.icon} />
              <h3 className="text-16 font-semibold text-fg">{promise.title}</h3>
              <p className="text-14 leading-relaxed text-dim">{promise.body}</p>
            </li>
          ))}
        </ul>
      </section>

      {/* Closing */}
      <section
        className="flex flex-col items-start gap-6 rounded-16 border border-line bg-panel p-6 sm:p-10 md:flex-row md:items-center md:justify-between"
        aria-labelledby="developers-next"
      >
        <div className="flex max-w-[560px] flex-col gap-3">
          <h2
            id="developers-next"
            className="text-[clamp(1.5rem,3vw,2rem)] leading-[1.1] font-[740] tracking-[-0.035em] text-fg"
          >
            {t(
              "Pronto para começar?",
              "Ready to start?",
              "¿Listo para empezar?",
            )}
          </h2>
          <p className="text-14 leading-relaxed text-dim">
            {t(
              "Crie seu primeiro aplicativo em menos de um minuto.",
              "Create your first app in under a minute.",
              "Crea tu primera aplicación en menos de un minuto.",
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link className={primaryActionClass} href={portal} data-ui>
            {t("Abrir o portal", "Open the portal", "Abrir el portal")}
          </Link>
          <Link className={secondaryActionClass} href={docs} data-ui>
            {t("Documentação", "Documentation", "Documentación")}
          </Link>
        </div>
      </section>
    </main>
  );
}
