import Link from "next/link";
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import {
  AppWindow,
  ArrowDown,
  ArrowRight,
  BadgeCheck,
  Bot,
  BookOpen,
  Braces,
  Camera,
  ChartColumn,
  Compass,
  Cpu,
  FlaskConical,
  Gamepad2,
  Gauge,
  KeyRound,
  Languages,
  Library,
  ListOrdered,
  MonitorPlay,
  Package,
  PackageOpen,
  PenLine,
  Scale,
  Server,
  ShieldCheck,
  Trophy,
  Users,
  Webhook,
} from "lucide-react";
import {
  IconTile,
  SectionHeading,
  pageColumnClass,
  pageTitleClass,
  primaryActionClass,
  secondaryActionClass,
} from "@/components/shared/page-sections";
import { statusPillClass } from "@/components/ui/status-pill";
import { docsHref } from "@/features/docs/docs-links";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

type Item = { icon: LucideIcon; title: string; body: ReactNode };

/**
 * Prose with code in it: the parts between backticks are code, in the
 * monospace face and kept on one line, so `{ data }` or a package name never
 * breaks across two lines.
 */
function withCode(text: string): ReactNode {
  return text.split("`").map((part, index) =>
    index % 2 ? (
      <code key={index} className="font-mono whitespace-nowrap text-fg">
        {part}
      </code>
    ) : (
      part
    ),
  );
}

/**
 * The Arcade guides, in the docs' own order (DOCS_ARCADE), each named and
 * drawn as its page's front matter has it, in [pt-BR, en, es]. Written here
 * rather than read from content/: the deployed package does not carry the
 * docs' sources. A unit test holds the two together
 * (tests/unit/features/developers/developers-landing.test.mts).
 */
export const ARCADE_DOCS_TILES: {
  slug: string;
  icon: LucideIcon;
  title: readonly [string, string, string];
}[] = [
  {
    slug: "hosting",
    icon: Server,
    title: ["Hospedagem", "Hosting", "Alojamiento"],
  },
  {
    slug: "frame",
    icon: AppWindow,
    title: ["O frame", "The frame", "El frame"],
  },
  { slug: "sdk", icon: Package, title: ["SDK", "SDK", "SDK"] },
  {
    slug: "identity",
    icon: BadgeCheck,
    title: ["Identidade", "Identity", "Identidad"],
  },
  {
    slug: "verifiers",
    icon: Languages,
    title: [
      "Verificação em outras linguagens",
      "Verifying in other languages",
      "Verificación en otros lenguajes",
    ],
  },
  {
    slug: "data-events",
    icon: Webhook,
    title: ["Eventos de dados", "Data events", "Eventos de datos"],
  },
  {
    slug: "testing",
    icon: FlaskConical,
    title: ["Testes", "Testing", "Pruebas"],
  },
  {
    slug: "review",
    icon: ShieldCheck,
    title: ["Política de revisão", "Review policy", "Política de revisión"],
  },
  {
    slug: "privacy",
    icon: Scale,
    title: [
      "Deveres de privacidade",
      "Privacy duties",
      "Deberes de privacidad",
    ],
  },
  { slug: "engines", icon: Cpu, title: ["Engines", "Engines", "Motores"] },
];

/** The tiles that open a docs page: a card, its icon, its name and the way in. */
const docsTileClass =
  "flex h-full items-center gap-3 rounded-12 border border-line bg-panel p-4 text-14 font-semibold text-fg no-underline transition-colors duration-(--motion-quick) hover:border-brand/40 hover:bg-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-bright";

/**
 * Code as it is written, in a window with a caption. The code scrolls
 * sideways inside itself, so a long line never widens the page on a phone.
 */
function CodeFigure({
  caption,
  children,
}: {
  caption: string;
  children: ReactNode;
}) {
  return (
    <figure className="flex flex-col overflow-hidden rounded-16 border border-line bg-panel">
      <figcaption className="flex items-center gap-2 border-b border-line px-4 py-3 text-12 font-semibold text-dim">
        <span className="size-2.5 rounded-full bg-danger/60" aria-hidden />
        <span className="size-2.5 rounded-full bg-warning/60" aria-hidden />
        <span className="size-2.5 rounded-full bg-success/60" aria-hidden />
        <span className="ml-2">{caption}</span>
      </figcaption>
      <pre className="overflow-x-auto bg-inset p-4 font-mono text-12 leading-relaxed text-fg">
        <code>{children}</code>
      </pre>
    </figure>
  );
}

/**
 * /developers: the two things a developer can build on uloggd. The public
 * API (apps, their keys, and what a key can read and write) and Arcade (a
 * browser game the developer hosts, played on uloggd). Every claim here is
 * one the docs make (content/docs, and content/docs/arcade for Arcade), and
 * every link into them goes through docsHref.
 */
export function DevelopersLanding({ lang }: { lang: UiLang }) {
  const t = (pt: string, en: string, es: string) => tri(lang, pt, en, es);
  const portal = `/${lang}/developers/applications`;
  const docs = docsHref(lang, "");
  const preview = t("Prévia", "Preview", "Vista previa");

  const products: (Item & {
    href: string;
    action: string;
    preview?: boolean;
  })[] = [
    {
      icon: Braces,
      title: t("API pública", "Public API", "API pública"),
      body: t(
        "Leia e escreva bibliotecas, avaliações, listas, jornadas e o catálogo, com uma chave que nunca pode mais do que a sua conta.",
        "Read and write libraries, reviews, lists, journeys and the catalogue, with a key that can never do more than your account.",
        "Lee y escribe bibliotecas, reseñas, listas, recorridos y el catálogo, con una clave que nunca puede más que tu cuenta.",
      ),
      href: "#developers-ideas",
      action: t("Conhecer a API", "Explore the API", "Conocer la API"),
    },
    {
      icon: Gamepad2,
      title: "Arcade",
      body: t(
        "Publique um jogo de navegador que você hospeda. O uloggd lista o jogo, abre o seu site para quem joga e entrega uma identidade verificada a cada jogador que aceitar.",
        "Publish a browser game you host. uloggd lists it, opens your site for its players and hands a verified identity to each player who agrees.",
        "Publica un juego de navegador que alojas tú. uloggd lo lista, abre tu sitio para quien juega y entrega una identidad verificada a cada jugador que acepte.",
      ),
      href: "#developers-arcade",
      action: t("Conhecer o Arcade", "Explore Arcade", "Conocer Arcade"),
      preview: true,
    },
  ];

  const ideas: Item[] = [
    {
      icon: Bot,
      title: t(
        "Bots para a sua comunidade",
        "Bots for your community",
        "Bots para tu comunidad",
      ),
      body: t(
        "Mostre no Discord, no Twitch ou onde for o que alguém está jogando, a última avaliação ou a biblioteca, pelo nome de usuário.",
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
        "Só o que o app precisa: ler a biblioteca, escrever avaliações, ler o catálogo.",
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
      label: t("Avaliações", "Reviews", "Reseñas"),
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
      body: withCode(
        t(
          "Coleções respondem `{ data, page }`, recursos `{ data }` e falhas `{ error }`. Sem surpresas.",
          "Collections answer `{ data, page }`, resources `{ data }` and failures `{ error }`. No surprises.",
          "Las colecciones responden `{ data, page }`, los recursos `{ data }` y los fallos `{ error }`. Sin sorpresas.",
        ),
      ),
    },
  ];

  const arcadeFeatures: Item[] = [
    {
      icon: Server,
      title: t("No seu site", "On your site", "En tu sitio"),
      body: t(
        "Uma origem HTTPS por jogo, na prática um subdomínio. O uloggd nunca hospeda, copia nem repassa os arquivos do jogo.",
        "One HTTPS origin per game, in practice a subdomain. uloggd never hosts, copies or proxies the game's files.",
        "Un origen HTTPS por juego, en la práctica un subdominio. uloggd nunca aloja, copia ni reenvía los archivos del juego.",
      ),
    },
    {
      icon: Package,
      title: t("Um SDK pequeno", "A small SDK", "Un SDK pequeño"),
      body: withCode(
        t(
          "O `@uloggd/arcade-sdk` recebe o contexto, pede o consentimento do jogador, entra em tela cheia e avisa quando o jogo vai fechar.",
          "`@uloggd/arcade-sdk` receives the context, asks for the player's consent, goes fullscreen and tells you when the game is about to close.",
          "`@uloggd/arcade-sdk` recibe el contexto, pide el consentimiento del jugador, entra en pantalla completa y avisa cuando el juego va a cerrarse.",
        ),
      ),
    },
    {
      icon: BadgeCheck,
      title: t(
        "Identidade verificada",
        "Verified identity",
        "Identidad verificada",
      ),
      body: t(
        "Com o aceite do jogador, o jogo recebe um id que só vale para ele e um apelido, e o seu servidor confere o token com as chaves públicas do uloggd. Nunca o e-mail, a conta ou a idade.",
        "When the player agrees, the game gets an id of its own and a nickname, and your server checks the token against uloggd's public keys. Never the email, the account or the age.",
        "Cuando el jugador acepta, el juego recibe un id propio y un apodo, y tu servidor comprueba el token con las claves públicas de uloggd. Nunca el correo, la cuenta ni la edad.",
      ),
    },
    {
      icon: ShieldCheck,
      title: t(
        "Revisado antes de chegar aos jogadores",
        "Reviewed before players see it",
        "Revisado antes de llegar a los jugadores",
      ),
      body: t(
        "Toda página da loja e toda URL nova passa por um moderador nomeado. Os jogadores só veem o que foi aprovado.",
        "Every store page and every new URL goes past a named moderator. Players only see what was approved.",
        "Cada página de la tienda y cada URL nueva pasa por un moderador con nombre. Los jugadores solo ven lo aprobado.",
      ),
    },
  ];

  const arcadeFacts: Item[] = [
    {
      icon: FlaskConical,
      title: t(
        "Teste no simulador e no seu computador",
        "Test on the mock and on your machine",
        "Prueba en el simulador y en tu computadora",
      ),
      body: t(
        "Aberto em localhost, o SDK roda offline, com jogador e tokens falsos. Para ver o jogo dentro do uloggd, aponte a URL de desenvolvimento do portal para o seu localhost ou para um túnel HTTPS: só você vê, por 24 horas.",
        "Opened on localhost, the SDK runs offline, with a fake player and fake tokens. To see the game inside uloggd, point the portal's development URL at your localhost or an HTTPS tunnel: only you see it, for 24 hours.",
        "Abierto en localhost, el SDK funciona sin conexión, con un jugador y tokens falsos. Para ver el juego dentro de uloggd, apunta la URL de desarrollo del portal a tu localhost o a un túnel HTTPS: solo tú lo ves, durante 24 horas.",
      ),
    },
    {
      icon: Users,
      title: t(
        "Regras para todo jogador",
        "Rules for every player",
        "Reglas para todo jugador",
      ),
      body: t(
        "Na prévia, só joga quem está conectado e tem 16 anos ou mais. Todo jogo tem classificação indicativa de L a 16, e a v1 não tem compras nem anúncios.",
        "During the preview, only signed-in players aged 16 or over can play. Every game carries a ClassInd rating from L to 16, and v1 has no purchases or ads.",
        "Durante la vista previa, solo juega quien inició sesión y tiene 16 años o más. Cada juego tiene una clasificación ClassInd de L a 16, y la v1 no tiene compras ni anuncios.",
      ),
    },
    {
      icon: PackageOpen,
      title: t(
        "SDK aberto, no npm",
        "An open SDK, on npm",
        "Un SDK abierto, en npm",
      ),
      body: withCode(
        t(
          "`@uloggd/arcade-sdk` tem licença MIT e nenhuma dependência. O uloggd nunca serve o SDK aos jogos: ele vai junto com o seu, empacotado ou como um arquivo no seu próprio site.",
          "`@uloggd/arcade-sdk` is MIT-licensed with no dependencies. uloggd never serves the SDK to games: it ships with yours, bundled or as a file on your own site.",
          "`@uloggd/arcade-sdk` tiene licencia MIT y ninguna dependencia. uloggd nunca sirve el SDK a los juegos: va con el tuyo, empaquetado o como un archivo en tu propio sitio.",
        ),
      ),
    },
  ];

  const appId = t("ID_DO_SEU_APLICATIVO", "YOUR_APP_ID", "ID_DE_TU_APLICACION");

  return (
    <main className={cn(pageColumnClass, "[&_[id]]:scroll-mt-24")}>
      {/* Hero. The request beside the title only from `xl`: from 1024 to
          1279 the column left beside it is about 410px, where the title,
          already near its largest size, broke into three lines with a word
          alone, so it stays over the request there, as below 1024. */}
      <section
        className="grid items-center gap-10 xl:grid-cols-[minmax(0,1fr)_420px] xl:gap-14"
        aria-labelledby="developers-title"
      >
        <div className="flex flex-col gap-5">
          <h1 id="developers-title" className={pageTitleClass}>
            {t(
              "Construa para quem joga.",
              "Build for people who play.",
              "Construye para quienes juegan.",
            )}
          </h1>
          <p className="max-w-[600px] text-16 leading-relaxed text-dim">
            {t(
              "A API pública lê e escreve bibliotecas, avaliações, listas, jornadas e o catálogo de jogos. O Arcade leva aos jogadores do uloggd o jogo de navegador que você hospeda.",
              "The public API reads and writes libraries, reviews, lists, journeys and the game catalogue. Arcade brings the browser game you host to uloggd's players.",
              "La API pública lee y escribe bibliotecas, reseñas, listas, recorridos y el catálogo de juegos. Arcade lleva a los jugadores de uloggd el juego de navegador que alojas tú.",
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
        <CodeFigure
          caption={t(
            "A primeira requisição",
            "The first request",
            "La primera petición",
          )}
        >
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
        </CodeFigure>
      </section>

      {/* The two products */}
      <section
        className="flex flex-col gap-10"
        aria-labelledby="developers-products"
      >
        <SectionHeading
          id="developers-products"
          eyebrow={t("Dois caminhos", "Two ways in", "Dos caminos")}
          title={t(
            "A API para o que acontece no uloggd, o Arcade para o seu jogo",
            "The API for what happens on uloggd, Arcade for your game",
            "La API para lo que pasa en uloggd, Arcade para tu juego",
          )}
        />
        <ul className="grid gap-3 sm:grid-cols-2">
          {products.map((product) => (
            <li key={product.href}>
              <a
                className="flex h-full flex-col gap-4 rounded-12 border border-line bg-panel p-5 text-fg no-underline transition-colors duration-(--motion-quick) hover:border-brand/40 hover:bg-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-bright"
                href={product.href}
                data-ui
              >
                <div className="flex items-start justify-between gap-3">
                  <IconTile icon={product.icon} size="lg" />
                  {product.preview && (
                    <span className={statusPillClass({ tone: "brand" })}>
                      {preview}
                    </span>
                  )}
                </div>
                <div className="flex flex-col gap-1.5">
                  <h3 className="text-17 font-[700] tracking-[-0.015em] text-fg">
                    {product.title}
                  </h3>
                  <p className="text-14 leading-relaxed text-dim">
                    {product.body}
                  </p>
                </div>
                <span className="mt-auto inline-flex items-center gap-1.5 text-13 font-semibold text-brand-bright">
                  {product.action}
                  <ArrowDown size={14} aria-hidden />
                </span>
              </a>
            </li>
          ))}
        </ul>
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
              className="flex gap-4 rounded-12 border border-line bg-panel p-5"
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
        {/* Four across only from 1024px: between 640 and 1024 a tile left
            too little room for its name beside both icons. A name that still
            does not fit on a phone wraps rather than being cut. */}
        <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {resources.map((resource) => (
            <li key={resource.slug}>
              <Link
                className={docsTileClass}
                href={docsHref(lang, `resources/${resource.slug}`)}
                data-ui
              >
                <resource.icon
                  size={18}
                  className="flex-none text-brand-bright"
                  aria-hidden
                />
                <span className="min-w-0 text-pretty hyphens-auto wrap-break-word">
                  {resource.label}
                </span>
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

      {/* Arcade */}
      <section
        className="flex flex-col gap-10"
        aria-labelledby="developers-arcade"
      >
        <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,1fr)_420px] lg:gap-14">
          <div className="flex flex-col gap-6">
            <SectionHeading
              id="developers-arcade"
              eyebrow="Arcade"
              title={t(
                "Leve o seu jogo de navegador a quem joga no uloggd",
                "Bring your browser game to the people who play on uloggd",
                "Lleva tu juego de navegador a quienes juegan en uloggd",
              )}
              lead={t(
                "Você hospeda o jogo no seu próprio site, em HTTPS. O uloggd lista o jogo, abre o seu endereço numa página feita só para ele e, quando o jogador aceita, entrega ao jogo uma identidade assinada pelo uloggd.",
                "You host the game on your own site, over HTTPS. uloggd lists it, opens your address in a page made just for it and, when the player agrees, hands the game an identity signed by uloggd.",
                "Alojas el juego en tu propio sitio, con HTTPS. uloggd lo lista, abre tu dirección en una página hecha solo para él y, cuando el jugador acepta, le entrega al juego una identidad firmada por uloggd.",
              )}
            />
            <p
              role="note"
              className="max-w-[640px] rounded-12 border border-line bg-inset px-4 py-3 text-13 leading-relaxed text-fg"
            >
              <span
                className={statusPillClass({
                  tone: "brand",
                  className: "mr-1",
                })}
              >
                {preview}
              </span>{" "}
              {t(
                "Na prévia, só contas convidadas publicam. Ao ativar o Arcade num aplicativo, o uloggd confere o resto: verificação em duas etapas, e-mail verificado, conta com pelo menos 30 dias, 18 anos ou mais e o aceite dos ",
                "During the preview, only invited accounts publish. When you turn Arcade on for an app, uloggd checks the rest: two-factor authentication, a verified email, an account at least 30 days old, being 18 or over, and acceptance of the ",
                "Durante la vista previa, solo publican las cuentas invitadas. Al activar Arcade en una aplicación, uloggd comprueba el resto: verificación en dos pasos, correo verificado, una cuenta con al menos 30 días, 18 años o más y la aceptación de los ",
              )}
              <Link
                className="font-semibold text-brand-bright underline decoration-(--underline-quiet) underline-offset-3 hover:decoration-current"
                href={`/${lang}/legal/arcade-developer-terms`}
                data-ui
              >
                {t(
                  "Termos do Arcade para Desenvolvedores",
                  "Arcade Developer Terms",
                  "Términos de Arcade para Desarrolladores",
                )}
              </Link>
              {t(
                ". A documentação, o SDK e o simulador são abertos a todos.",
                ". The docs, the SDK and the mock are open to everyone.",
                ". La documentación, el SDK y el simulador están abiertos a todos.",
              )}
            </p>
            <div className="flex flex-wrap gap-3">
              <Link
                className={primaryActionClass}
                href={docsHref(lang, "arcade")}
                data-ui
              >
                <BookOpen size={16} aria-hidden />
                {t(
                  "Ler a documentação do Arcade",
                  "Read the Arcade docs",
                  "Leer la documentación de Arcade",
                )}
              </Link>
              <Link className={secondaryActionClass} href={portal} data-ui>
                <AppWindow size={16} aria-hidden />
                {t("Abrir o portal", "Open the portal", "Abrir el portal")}
              </Link>
            </div>
          </div>

          <CodeFigure caption={t("No seu jogo", "In your game", "En tu juego")}>
            <span className="text-brand-bright">npm</span>
            {" install @uloggd/arcade-sdk\n\n"}
            <span className="text-brand-bright">import</span>
            {" { createArcadeSDK } "}
            <span className="text-brand-bright">from</span>{" "}
            <span className="text-success">{'"@uloggd/arcade-sdk"'}</span>
            {";\n\n"}
            <span className="text-brand-bright">const</span>
            {" arcade = createArcadeSDK({\n  appId: "}
            <span className="text-success">{`"${appId}"`}</span>
            {",\n  mockWhenStandalone: "}
            <span className="text-brand-bright">true</span>
            {",\n});\n"}
            <span className="text-brand-bright">await</span>
            {" arcade.ready();\n"}
            <span className="text-brand-bright">await</span>
            {" arcade.commands.authorize({ scopes: ["}
            <span className="text-success">{'"identify"'}</span>
            {"] });"}
          </CodeFigure>
        </div>
        <ul className="grid gap-3 sm:grid-cols-2">
          {arcadeFeatures.map((feature) => (
            <li
              key={feature.title}
              className="flex gap-4 rounded-12 border border-line bg-panel p-5"
            >
              <IconTile icon={feature.icon} size="lg" />
              <div className="flex min-w-0 flex-col gap-1.5">
                <h3 className="text-16 font-semibold text-fg">
                  {feature.title}
                </h3>
                <p className="text-13 leading-relaxed text-dim">
                  {feature.body}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {/* The Arcade guides */}
      <section
        className="flex flex-col gap-10"
        aria-labelledby="developers-arcade-docs"
      >
        <SectionHeading
          id="developers-arcade-docs"
          eyebrow={t(
            "Na documentação do Arcade",
            "In the Arcade docs",
            "En la documentación de Arcade",
          )}
          title={t(
            "Do primeiro build à revisão",
            "From the first build to review",
            "Del primer build a la revisión",
          )}
          lead={t(
            "Cada guia traz exemplos e as regras que o portal e a revisão aplicam.",
            "Each guide has examples and the rules the portal and review apply.",
            "Cada guía trae ejemplos y las reglas que aplican el portal y la revisión.",
          )}
        />
        {/* Five across leaves a tile 150 to 220px wide (narrowest just over
            1100px, where the sidebar opens), too narrow for a long name
            beside both icons: from there the name takes its own row under
            them. */}
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {ARCADE_DOCS_TILES.map((guide) => (
            <li key={guide.slug}>
              <Link
                className={cn(
                  docsTileClass,
                  "lg:grid lg:grid-cols-[minmax(0,1fr)_auto] lg:content-start",
                )}
                href={docsHref(lang, `arcade/${guide.slug}`)}
                data-ui
              >
                <guide.icon
                  size={18}
                  className="flex-none text-brand-bright"
                  aria-hidden
                />
                <span className="min-w-0 text-pretty wrap-anywhere lg:col-span-2 lg:row-start-2">
                  {tri(lang, ...guide.title)}
                </span>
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
          {arcadeFacts.map((fact) => (
            <li key={fact.title} className="flex flex-col gap-3">
              <IconTile icon={fact.icon} />
              <h3 className="text-16 font-semibold text-fg">{fact.title}</h3>
              <p className="text-14 leading-relaxed text-dim">{fact.body}</p>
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
            className="text-[clamp(1.5rem,3vw,2rem)] leading-[1.1] font-[740] tracking-[-0.035em] text-balance text-fg"
          >
            {t(
              "Pronto para começar?",
              "Ready to start?",
              "¿Listo para empezar?",
            )}
          </h2>
          <p className="text-14 leading-relaxed text-dim">
            {t(
              "Crie seu primeiro aplicativo em menos de um minuto. O mesmo aplicativo serve à API e, com o convite da prévia, ao Arcade.",
              "Create your first app in under a minute. The same app works with the API and, once invited to the preview, with Arcade.",
              "Crea tu primera aplicación en menos de un minuto. La misma aplicación sirve para la API y, con la invitación a la vista previa, para Arcade.",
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
