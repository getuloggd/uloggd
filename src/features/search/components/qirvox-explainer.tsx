import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import {
  ArrowRight,
  Binary,
  Blocks,
  CaseSensitive,
  Cpu,
  Database,
  FlaskConical,
  Layers,
  LifeBuoy,
  ListFilter,
  Search,
  ServerCog,
  Sparkles,
  Trophy,
} from "lucide-react";
import {
  ExternalAction,
  IconTile,
  SectionHeading,
  pageColumnClass,
  pageTitleClass,
  primaryActionClass,
  secondaryActionClass,
} from "@/components/shared/page-sections";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

const SOURCE_URL = "https://github.com/uesleibros/uloggd/tree/main/qirvox";

type Item = { icon: LucideIcon; title: string; body: string };

/**
 * The page about Qirvox, uloggd's search engine. Every example and number
 * on it was measured: the examples are the real first result on the
 * catalogue, the metrics come from the evaluation set (docs/qirvox).
 */
export function QirvoxExplainer({ lang }: { lang: UiLang }) {
  const t = (pt: string, en: string, es: string) => tri(lang, pt, en, es);

  const examples: { query: string; result: string; what: string }[] = [
    {
      query: "bayoenta 2",
      result: "Bayonetta 2",
      what: t("Erros de digitação", "Typos", "Errores de escritura"),
    },
    {
      query: "five night",
      result: "Five Nights at Freddy's",
      what: t("Singular e plural", "Singular and plural", "Singular y plural"),
    },
    {
      query: "ff7",
      result: "Final Fantasy VII",
      what: t("Siglas", "Acronyms", "Siglas"),
    },
    {
      query: "dark souls 3",
      result: "Dark Souls III",
      what: t(
        "Algarismos e romanos",
        "Digits and roman numerals",
        "Números y romanos",
      ),
    },
    {
      query: "zelda ocar",
      result: "The Legend of Zelda: Ocarina of Time",
      what: t("Enquanto você digita", "While you type", "Mientras escribes"),
    },
    {
      query: "megamanx5",
      result: "Mega Man X5",
      what: t("Palavras juntas", "Words run together", "Palabras juntas"),
    },
    {
      query: "pokemon em",
      result: "Pokémon Emerald Version",
      what: t("Sem acento", "Without accents", "Sin tildes"),
    },
    {
      query: "botw",
      result: "The Legend of Zelda: Breath of the Wild",
      what: t(
        "Apelidos de sempre",
        "The usual nicknames",
        "Los apodos de siempre",
      ),
    },
  ];

  const pipeline: Item[] = [
    {
      icon: CaseSensitive,
      title: t("Normaliza", "Normalises", "Normaliza"),
      body: t(
        "Acentos, maiúsculas e pontuação saem do caminho, do mesmo jeito que o catálogo lê os títulos.",
        "Accents, capitals and punctuation get out of the way, the same way the catalogue reads titles.",
        "Tildes, mayúsculas y puntuación se apartan, igual que el catálogo lee los títulos.",
      ),
    },
    {
      icon: Binary,
      title: t("Lê as palavras", "Reads the words", "Lee las palabras"),
      body: t(
        "Separa números de sequência, siglas e a última palavra, que talvez você ainda esteja digitando.",
        "It picks out sequel numbers, acronyms, and the last word, which you may still be typing.",
        "Distingue números de secuela, siglas y la última palabra, que quizá sigas escribiendo.",
      ),
    },
    {
      icon: Layers,
      title: t("Junta candidatos", "Gathers candidates", "Reúne candidatos"),
      body: t(
        "Cada palavra procura do jeito que foi digitada, como começo de outra, com erros, junta, separada ou como sigla.",
        "Each word is looked up as typed, as the start of another, with typos, joined, split, or as an acronym.",
        "Cada palabra se busca tal como se escribió, como inicio de otra, con errores, junta, separada o como sigla.",
      ),
    },
    {
      icon: ListFilter,
      title: t("Ordena", "Ranks", "Ordena"),
      body: t(
        "Primeiro pelo texto: quantas palavras bateram, em que ordem e com quanta certeza. Só depois pela popularidade do jogo.",
        "Text first: how many words matched, in what order and how surely. Only then by how popular the game is.",
        "Primero por el texto: cuántas palabras coinciden, en qué orden y con qué certeza. Solo después por la popularidad.",
      ),
    },
    {
      icon: Database,
      title: t("Entrega", "Delivers", "Entrega"),
      body: t(
        "Devolve só os ids. O uloggd busca os jogos no PostgreSQL, com filtros e permissões, como sempre.",
        "It returns ids only. uloggd reads the games from PostgreSQL, with filters and permissions, as always.",
        "Devuelve solo ids. uloggd lee los juegos de PostgreSQL, con filtros y permisos, como siempre.",
      ),
    },
  ];

  const metrics: { value: string; label: string }[] = [
    {
      value: "84%",
      label: t(
        "das buscas com o jogo certo em 1º lugar",
        "of searches with the right game first",
        "de las búsquedas con el juego correcto primero",
      ),
    },
    {
      value: "95%",
      label: t(
        "com ele entre os 10 primeiros",
        "with it in the first ten",
        "con él entre los diez primeros",
      ),
    },
    {
      value: "87%",
      label: t(
        "acertam com dois erros numa palavra média",
        "right with two typos in a mid-length word",
        "aciertan con dos errores en una palabra media",
      ),
    },
    {
      value: "< 5 ms",
      label: t(
        "para 95% das buscas, no motor",
        "for 95% of searches, in the engine",
        "para el 95% de las búsquedas, en el motor",
      ),
    },
  ];

  const principles: Item[] = [
    {
      icon: Sparkles,
      title: t(
        "Nenhum truque por jogo",
        "No per-game tricks",
        "Ningún truco por juego",
      ),
      body: t(
        'Não existe uma lista dizendo que "ff7" é Final Fantasy VII. As regras são gerais e valem para os 379 mil jogos do catálogo, inclusive os que ainda vão chegar.',
        'There is no list saying "ff7" is Final Fantasy VII. The rules are general and hold for all 379 thousand games in the catalogue, including those still to come.',
        'No hay una lista que diga que "ff7" es Final Fantasy VII. Las reglas son generales y valen para los 379 mil juegos del catálogo, incluidos los que vendrán.',
      ),
    },
    {
      icon: FlaskConical,
      title: t(
        "Medido, não chutado",
        "Measured, not guessed",
        "Medido, no adivinado",
      ),
      body: t(
        "Toda mudança roda contra 4.872 buscas de teste, em 17 jeitos diferentes de digitar. Se quebra mais do que conserta, não entra.",
        "Every change runs against 4,872 test searches, typed 17 different ways. If it breaks more than it fixes, it does not ship.",
        "Cada cambio se prueba con 4.872 búsquedas, escritas de 17 maneras distintas. Si rompe más de lo que arregla, no entra.",
      ),
    },
    {
      icon: Trophy,
      title: t(
        "O título vem antes da fama",
        "The title comes before fame",
        "El título va antes que la fama",
      ),
      body: t(
        "Um jogo popular nunca passa na frente de um que bate melhor com o que você digitou. A popularidade só desempata.",
        "A popular game never jumps ahead of one that matches what you typed better. Popularity only breaks ties.",
        "Un juego popular nunca pasa por delante de uno que coincide mejor con lo que escribiste. La popularidad solo desempata.",
      ),
    },
  ];

  const production: Item[] = [
    {
      icon: Cpu,
      title: t("Escrito em Rust", "Written in Rust", "Escrito en Rust"),
      body: t(
        "Roda dentro do próprio servidor do site, sem serviço à parte, ligado pelo Node-API.",
        "It runs inside the site's own server, with no separate service, bound through Node-API.",
        "Corre dentro del propio servidor del sitio, sin servicio aparte, conectado por Node-API.",
      ),
    },
    {
      icon: Blocks,
      title: t("Índice em memória", "An in-memory index", "Índice en memoria"),
      body: t(
        "O catálogo inteiro cabe em algumas dezenas de megabytes. Uma busca não toca o banco de dados para encontrar nada.",
        "The whole catalogue fits in a few dozen megabytes. A search never touches the database to find anything.",
        "Todo el catálogo cabe en unas decenas de megabytes. Una búsqueda no toca la base de datos para encontrar nada.",
      ),
    },
    {
      icon: ServerCog,
      title: t(
        "Uma cópia por réplica",
        "One copy per replica",
        "Una copia por réplica",
      ),
      body: t(
        "Cada servidor do uloggd carrega o próprio índice de um snapshot e acompanha o catálogo quando ele muda.",
        "Each uloggd server loads its own index from a snapshot and follows the catalogue as it changes.",
        "Cada servidor de uloggd carga su propio índice desde un snapshot y sigue al catálogo cuando cambia.",
      ),
    },
    {
      icon: LifeBuoy,
      title: t(
        "Nunca te deixa na mão",
        "Never leaves you stranded",
        "Nunca te deja tirado",
      ),
      body: t(
        "Se o Qirvox ainda está carregando, demora ou falha, a busca do PostgreSQL responde no lugar. Você recebe resultado, não erro.",
        "If Qirvox is still loading, slow or failing, PostgreSQL's search answers instead. You get results, not an error.",
        "Si Qirvox aún está cargando, tarda o falla, responde la búsqueda de PostgreSQL. Recibes resultados, no un error.",
      ),
    },
  ];

  return (
    <main className={pageColumnClass}>
      {/* Hero. From the top, not centred: the panel beside the words is
          taller than they are, and centring them against it put the title
          below where Sobre's, Marca's and Desenvolvedores' start. */}
      <section
        className="grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-14"
        aria-labelledby="qirvox-title"
      >
        <div className="flex flex-col gap-5">
          <h1 id="qirvox-title" className={pageTitleClass}>
            Qirvox
          </h1>
          <p className="max-w-[600px] text-[clamp(1.125rem,2.2vw,1.375rem)] leading-snug font-semibold tracking-[-0.015em] text-fg">
            {t(
              "A busca que entende o que você quis digitar.",
              "The search that understands what you meant to type.",
              "La búsqueda que entiende lo que quisiste escribir.",
            )}
          </p>
          <p className="max-w-[600px] text-16 leading-relaxed text-dim">
            {t(
              "O Qirvox é a engine de busca do uloggd, feita por nós, do zero. É ele que encontra os jogos quando você procura no catálogo: com erro de digitação, sigla, número romano ou o título pela metade.",
              "Qirvox is uloggd's search engine, built by us from scratch. It finds the games when you search the catalogue: with typos, acronyms, roman numerals or half a title.",
              "Qirvox es el buscador de uloggd, hecho por nosotros desde cero. Es el que encuentra los juegos cuando buscas en el catálogo: con errores, siglas, números romanos o medio título.",
            )}
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <Link
              className={primaryActionClass}
              href={`/${lang}/search`}
              data-ui
            >
              <Search size={16} aria-hidden />
              {t(
                "Testar no catálogo",
                "Try it in the catalogue",
                "Probarlo en el catálogo",
              )}
            </Link>
            <ExternalAction href={SOURCE_URL} className={secondaryActionClass}>
              {t("Ver o código", "See the code", "Ver el código")}
            </ExternalAction>
          </div>
        </div>

        {/* A search box as it is used: what was typed, what came back. */}
        <div
          className="flex flex-col gap-3 rounded-16 border border-line bg-panel p-4 max-sm:hidden"
          aria-hidden
        >
          <div className="flex h-11 items-center gap-2.5 rounded-10 border border-brand/40 bg-inset px-3 text-14 text-fg">
            <Search size={16} className="text-muted" />
            bayoenta 2
            <span className="ml-0.5 h-4 w-px animate-pulse bg-brand-bright motion-reduce:animate-none" />
          </div>
          <ul className="flex flex-col gap-1">
            {["Bayonetta 2", "Bayonetta 2: Bonus Edition", "Bayonetta"].map(
              (title, index) => (
                <li
                  key={title}
                  className={
                    index === 0
                      ? "flex items-center justify-between gap-3 rounded-8 bg-brand-wash px-3 py-2.5 text-13 font-semibold text-fg"
                      : "flex items-center justify-between gap-3 rounded-8 px-3 py-2.5 text-13 text-dim"
                  }
                >
                  <span className="truncate">{title}</span>
                  {index === 0 && (
                    <span className="flex-none text-11 font-semibold text-brand-bright">
                      3 ms
                    </span>
                  )}
                </li>
              ),
            )}
          </ul>
        </div>
      </section>

      {/* What it understands */}
      <section
        className="flex flex-col gap-10"
        aria-labelledby="qirvox-examples"
      >
        <SectionHeading
          id="qirvox-examples"
          eyebrow={t(
            "O que ele entende",
            "What it understands",
            "Qué entiende",
          )}
          title={t(
            "Do jeito que você digita de verdade",
            "The way you actually type",
            "Como escribes de verdad",
          )}
          lead={t(
            "Cada exemplo abaixo é uma busca real e o primeiro resultado que ela traz hoje.",
            "Every example below is a real search and the first result it brings back today.",
            "Cada ejemplo es una búsqueda real y el primer resultado que devuelve hoy.",
          )}
        />
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {examples.map((example) => (
            <li key={example.query}>
              <Link
                className="flex h-full flex-col gap-3 rounded-12 border border-line bg-panel p-4 text-fg no-underline transition-colors duration-(--motion-quick) hover:border-brand/40 hover:bg-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-bright"
                href={`/${lang}/search?q=${encodeURIComponent(example.query)}`}
                data-ui
              >
                <span className="text-11 font-semibold text-brand-bright">
                  {example.what}
                </span>
                <span className="flex items-center gap-2 rounded-8 bg-inset px-2.5 py-1.5 font-mono text-13 text-fg">
                  <Search
                    size={13}
                    className="flex-none text-muted"
                    aria-hidden
                  />
                  {example.query}
                </span>
                <span className="flex items-start gap-1.5 text-13 font-semibold leading-snug">
                  <ArrowRight
                    size={14}
                    className="mt-0.5 flex-none text-muted"
                    aria-hidden
                  />
                  {example.result}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {/* How a search runs */}
      <section
        className="flex flex-col gap-10"
        aria-labelledby="qirvox-pipeline"
      >
        <SectionHeading
          id="qirvox-pipeline"
          eyebrow={t("Como funciona", "How it works", "Cómo funciona")}
          title={t(
            "Cinco etapas, em milissegundos",
            "Five stages, in milliseconds",
            "Cinco etapas, en milisegundos",
          )}
        />
        <ol className="grid gap-px overflow-hidden rounded-12 border border-line bg-line md:grid-cols-5">
          {pipeline.map((stage, index) => (
            <li key={stage.title} className="flex flex-col gap-4 bg-panel p-5">
              <div className="flex items-center justify-between">
                <IconTile icon={stage.icon} />
                <span className="text-12 font-semibold text-muted tabular-nums">
                  {String(index + 1).padStart(2, "0")}
                </span>
              </div>
              <h3 className="text-15 font-semibold text-fg">{stage.title}</h3>
              <p className="text-13 leading-relaxed text-dim">{stage.body}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* Numbers */}
      <section
        className="flex flex-col gap-10"
        aria-labelledby="qirvox-numbers"
      >
        <SectionHeading
          id="qirvox-numbers"
          eyebrow={t("Em números", "In numbers", "En números")}
          title={t(
            "379 mil jogos, um índice",
            "379 thousand games, one index",
            "379 mil juegos, un índice",
          )}
          lead={t(
            "Medido em 4.872 buscas de teste, com o jogo esperado de cada uma. O tempo é o do motor, sem a rede.",
            "Measured on 4,872 test searches, each with the game it should find. The time is the engine's, without the network.",
            "Medido en 4.872 búsquedas de prueba, cada una con el juego que debe encontrar. El tiempo es el del motor, sin la red.",
          )}
        />
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {metrics.map((metric) => (
            <div
              key={metric.value}
              className="flex flex-col gap-2 rounded-12 border border-line bg-panel p-5"
            >
              <dd className="order-first text-[clamp(1.875rem,4vw,2.5rem)] leading-none font-[760] tracking-[-0.04em] text-brand-bright">
                {metric.value}
              </dd>
              <dt className="text-13 leading-snug text-dim">{metric.label}</dt>
            </div>
          ))}
        </dl>
        <ul className="grid gap-x-10 gap-y-10 md:grid-cols-3">
          {principles.map((principle) => (
            <li key={principle.title} className="flex flex-col gap-4">
              <IconTile icon={principle.icon} size="lg" />
              <h3 className="text-17 font-[700] tracking-[-0.015em] text-fg">
                {principle.title}
              </h3>
              <p className="text-14 leading-relaxed text-dim">
                {principle.body}
              </p>
            </li>
          ))}
        </ul>
      </section>

      {/* In production */}
      <section
        className="flex flex-col gap-10"
        aria-labelledby="qirvox-production"
      >
        <SectionHeading
          id="qirvox-production"
          eyebrow={t("Em produção", "In production", "En producción")}
          title={t(
            "Rápido, e com plano B",
            "Fast, with a plan B",
            "Rápido, y con plan B",
          )}
        />
        <ul className="grid gap-3 sm:grid-cols-2">
          {production.map((part) => (
            <li
              key={part.title}
              className="flex gap-4 rounded-12 border border-line bg-panel p-5"
            >
              <IconTile icon={part.icon} />
              <div className="flex min-w-0 flex-col gap-1.5">
                <h3 className="text-15 font-semibold text-fg">{part.title}</h3>
                <p className="text-13 leading-relaxed text-dim">{part.body}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {/* Closing */}
      <section
        className="flex flex-col items-start gap-6 rounded-16 border border-line bg-panel p-6 sm:p-10 md:flex-row md:items-center md:justify-between"
        aria-labelledby="qirvox-next"
      >
        <div className="flex max-w-[560px] flex-col gap-3">
          <h2
            id="qirvox-next"
            className="text-[clamp(1.5rem,3vw,2rem)] leading-[1.1] font-[740] tracking-[-0.035em] text-balance text-fg"
          >
            {t(
              "Hoje são jogos. Amanhã, o resto.",
              "Games today. The rest tomorrow.",
              "Hoy son juegos. Mañana, el resto.",
            )}
          </h2>
          <p className="text-14 leading-relaxed text-dim">
            {t(
              "O Qirvox foi pensado para buscar mais do que jogos: usuários, listas e avaliações podem entrar como novos tipos de documento. Achou uma busca que deveria funcionar e não funciona? Conta pra gente.",
              "Qirvox was designed to search more than games: users, lists and reviews can join as new kinds of document. Found a search that should work and does not? Tell us.",
              "Qirvox se pensó para buscar más que juegos: usuarios, listas y reseñas pueden sumarse como nuevos tipos de documento. ¿Encontraste una búsqueda que debería funcionar y no lo hace? Cuéntanos.",
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link className={primaryActionClass} href={`/${lang}/search`} data-ui>
            <Search size={16} aria-hidden />
            {t("Buscar um jogo", "Search for a game", "Buscar un juego")}
          </Link>
          <Link
            className={secondaryActionClass}
            href={`/${lang}/about`}
            data-ui
          >
            {t("Sobre o uloggd", "About uloggd", "Sobre uloggd")}
          </Link>
        </div>
      </section>
    </main>
  );
}
