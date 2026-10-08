import Link from "next/link";
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import {
  ArrowUpRight,
  Archive,
  Braces,
  Camera,
  ChartColumn,
  Cloud,
  Compass,
  Database,
  Gamepad2,
  Gem,
  Hammer,
  HardDrive,
  Heart,
  KeyRound,
  Library,
  Lightbulb,
  ListOrdered,
  LockOpen,
  MessageCircle,
  PenLine,
  Radio,
  Rocket,
  Search,
  Sparkles,
  Timer,
  Trophy,
  Users,
  Wrench,
} from "lucide-react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

const REPOSITORY_URL = "https://github.com/uesleibros/uloggd";
const LEGACY_URL = "https://github.com/uesleibros/uloggd-legacy";

type Item = { icon: LucideIcon; title: string; body: string };

/** An icon on a tinted square: the page's illustrations, for now. */
function IconTile({
  icon: Icon,
  size = "md",
  className,
}: {
  icon: LucideIcon;
  size?: "md" | "lg";
  className?: string;
}) {
  return (
    <span
      className={cn(
        "grid flex-none place-items-center border border-brand/25 bg-brand-wash text-brand-bright",
        size === "lg" ? "size-14 rounded-14" : "size-10 rounded-10",
        className,
      )}
      aria-hidden
    >
      <Icon size={size === "lg" ? 26 : 19} strokeWidth={1.9} />
    </span>
  );
}

function SectionHeading({
  id,
  eyebrow,
  title,
  lead,
}: {
  id: string;
  eyebrow: string;
  title: string;
  lead?: string;
}) {
  return (
    <header className="flex max-w-[640px] flex-col gap-3">
      <span className="text-12 font-semibold text-brand-bright">{eyebrow}</span>
      <h2
        id={id}
        className="text-[clamp(1.625rem,3.4vw,2.375rem)] leading-[1.1] font-[740] tracking-[-0.035em] text-fg"
      >
        {title}
      </h2>
      {lead && <p className="text-15 leading-relaxed text-dim">{lead}</p>}
    </header>
  );
}

const primaryAction =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-10 bg-brand px-4 text-13 font-semibold text-white no-underline transition-colors duration-(--motion-quick) hover:bg-brand-bright focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright";

const secondaryAction =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-10 border border-line bg-panel px-4 text-13 font-semibold text-fg no-underline transition-colors duration-(--motion-quick) hover:border-line-strong hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright";

function ExternalAction({
  href,
  className,
  children,
}: {
  href: string;
  className: string;
  children: ReactNode;
}) {
  return (
    <a
      className={className}
      href={href}
      target="_blank"
      rel="noreferrer"
      data-ui
    >
      {children}
      <ArrowUpRight size={15} aria-hidden />
    </a>
  );
}

export function AboutPage({
  lang,
  contactEmail,
}: {
  lang: UiLang;
  contactEmail: string;
}) {
  const t = (pt: string, en: string, es: string) => tri(lang, pt, en, es);

  const heroTiles: LucideIcon[] = [
    Library,
    Trophy,
    ListOrdered,
    Camera,
    Gamepad2,
    PenLine,
    Timer,
    Gem,
    Users,
  ];

  const story: (Item & { kicker: string; link?: ReactNode })[] = [
    {
      icon: Sparkles,
      kicker: "2025",
      title: t(
        "Um Backloggd, só que com tierlist",
        "A Backloggd, but with tier lists",
        "Un Backloggd, pero con tier lists",
      ),
      body: t(
        "O uloggd começou como uma ideia bem mais simples, entre alguns amigos: um lugar para registrar jogos que também deixasse montar tierlists. Era só isso.",
        "uloggd started as a much simpler idea, among a few friends: a place to log games that also let you build tier lists. That was all.",
        "uloggd empezó como una idea mucho más simple, entre algunos amigos: un lugar para registrar juegos que también dejara armar tier lists. Solo eso.",
      ),
    },
    {
      icon: Lightbulb,
      kicker: t(
        "Uma coisa puxou a outra",
        "One thing led to another",
        "Una cosa llevó a la otra",
      ),
      title: t(
        "Uma identidade própria",
        "An identity of its own",
        "Una identidad propia",
      ),
      body: t(
        "Conforme fomos construindo, as ideias começaram a aparecer. Em algum momento percebemos que o projeto já não era a cópia de nada: tinha um jeito próprio.",
        "As we built it, the ideas kept coming. At some point we realised the project was no longer a copy of anything: it had a character of its own.",
        "A medida que lo construíamos, las ideas no paraban de llegar. En algún momento nos dimos cuenta de que el proyecto ya no era copia de nada: tenía un carácter propio.",
      ),
    },
    {
      icon: Wrench,
      kicker: t("Com o que dava", "With what we had", "Con lo que había"),
      title: t(
        "Feito na base do possível",
        "Built with whatever was free",
        "Hecho con lo que se podía",
      ),
      body: t(
        "Nenhum de nós tinha dinheiro para pagar infraestrutura. O site rodava na Vercel, o banco e o login ficavam no Supabase e as imagens dos usuários iam para o ImgChest.",
        "None of us had money for infrastructure. The site ran on Vercel, the database and sign-in lived on Supabase, and people's images went to ImgChest.",
        "Ninguno tenía dinero para pagar infraestructura. El sitio corría en Vercel, la base de datos y el inicio de sesión estaban en Supabase y las imágenes de los usuarios iban a ImgChest.",
      ),
      link: (
        <a
          className="inline-flex w-fit items-center gap-1.5 text-13 font-semibold text-brand-bright no-underline hover:underline"
          href={LEGACY_URL}
          target="_blank"
          rel="noreferrer"
          data-ui
        >
          <Archive size={14} aria-hidden />
          {t(
            "A versão antiga continua arquivada",
            "The old version is still archived",
            "La versión antigua sigue archivada",
          )}
          <ArrowUpRight size={14} aria-hidden />
        </a>
      ),
    },
    {
      icon: Hammer,
      kicker: t("A decisão maluca", "The crazy decision", "La decisión loca"),
      title: t(
        "Refazer praticamente tudo",
        "Rebuilding nearly everything",
        "Rehacerlo casi todo",
      ),
      body: t(
        "Se era para levar a sério, não fazia mais sentido remendar aquela base. Saímos do Vite para o Next.js e repensamos arquitetura, banco, autenticação, catálogo, API, armazenamento, segurança e deploy.",
        "If we were going to take it seriously, patching that codebase made no sense any more. We moved from Vite to Next.js and rethought the architecture, database, sign-in, catalogue, API, storage, security and deployment.",
        "Si íbamos a tomarlo en serio, ya no tenía sentido parchear esa base. Pasamos de Vite a Next.js y repensamos la arquitectura, la base de datos, la autenticación, el catálogo, la API, el almacenamiento, la seguridad y el despliegue.",
      ),
    },
    {
      icon: Cloud,
      kicker: t("Casa nova", "A new home", "Casa nueva"),
      title: t(
        "Tudo num lugar só, na Square Cloud",
        "Everything in one place, on Square Cloud",
        "Todo en un solo lugar, en Square Cloud",
      ),
      body: t(
        "Quando começamos a trabalhar e pudemos investir um pouco, conhecemos a Square Cloud. Aos poucos migramos para lá o que estava espalhado: a aplicação, o PostgreSQL, o Redis e as mídias, no Square Cloud Blob. A diferença de velocidade foi absurda.",
        "Once we had jobs and could invest a little, we found Square Cloud. Bit by bit we moved over what had been scattered around: the app, PostgreSQL, Redis and people's media, on Square Cloud Blob. The difference in speed was huge.",
        "Cuando empezamos a trabajar y pudimos invertir un poco, conocimos Square Cloud. Poco a poco migramos allí lo que estaba disperso: la aplicación, PostgreSQL, Redis y los archivos, en Square Cloud Blob. La diferencia de velocidad fue enorme.",
      ),
    },
    {
      icon: Gamepad2,
      kicker: t("Hoje", "Today", "Hoy"),
      title: t(
        "Bem maior que a ideia inicial",
        "Much bigger than the first idea",
        "Mucho más grande que la idea inicial",
      ),
      body: t(
        "O uloggd virou um lugar para registrar sua vida com jogos. E decidimos que ele não é mais um projetinho paralelo: queremos que seja um produto sério, com uma comunidade em volta, por muito tempo.",
        "uloggd became a place to log your life with games. And we decided it is no longer a side project: we want it to be a serious product, with a community around it, for a long time.",
        "uloggd se convirtió en un lugar para registrar tu vida con los juegos. Y decidimos que ya no es un proyecto paralelo: queremos que sea un producto serio, con una comunidad alrededor, por mucho tiempo.",
      ),
    },
  ];

  const features: Item[] = [
    {
      icon: Library,
      title: t("Sua biblioteca", "Your library", "Tu biblioteca"),
      body: t(
        "O que você joga, jogou e quer jogar, com plataformas, edições e as cópias que você tem.",
        "What you play, played and want to play, with platforms, editions and the copies you own.",
        "Lo que juegas, jugaste y quieres jugar, con plataformas, ediciones y las copias que tienes.",
      ),
    },
    {
      icon: Timer,
      title: t(
        "Jornadas e sessões",
        "Journeys and sessions",
        "Recorridos y sesiones",
      ),
      body: t(
        "Cada vez que você joga, quanto tempo durou e o caminho até zerar.",
        "Every time you play, how long it lasted, and the road to the credits.",
        "Cada vez que juegas, cuánto duró y el camino hasta terminarlo.",
      ),
    },
    {
      icon: PenLine,
      title: t("Reviews", "Reviews", "Reseñas"),
      body: t(
        "Escreva o que achou, com nota, spoilers escondidos e formatação.",
        "Write what you thought, with a rating, hidden spoilers and formatting.",
        "Escribe lo que pensaste, con nota, spoilers ocultos y formato.",
      ),
    },
    {
      icon: Camera,
      title: t("Capturas", "Screenshots", "Capturas"),
      body: t(
        "Poste as imagens dos momentos que valeram a pena guardar.",
        "Post pictures of the moments worth keeping.",
        "Publica las imágenes de los momentos que valió la pena guardar.",
      ),
    },
    {
      icon: ListOrdered,
      title: t(
        "Listas e tierlists",
        "Lists and tier lists",
        "Listas y tier lists",
      ),
      body: t(
        "Organize do seu jeito, em pastas, e mostre o seu ranking.",
        "Organise them your way, in folders, and show your ranking.",
        "Organízalas a tu manera, en carpetas, y muestra tu ranking.",
      ),
    },
    {
      icon: ChartColumn,
      title: t(
        "Séries e estatísticas",
        "Series and stats",
        "Series y estadísticas",
      ),
      body: t(
        "Acompanhe franquias inteiras e veja os números da sua vida com jogos.",
        "Follow whole franchises and see the numbers of your life with games.",
        "Sigue franquicias enteras y mira los números de tu vida con los juegos.",
      ),
    },
    {
      icon: Trophy,
      title: t("Premiações", "Awards", "Premios"),
      body: t(
        "Monte suas próprias premiações, com categorias e vencedores escolhidos por você.",
        "Run your own awards, with categories and winners you pick.",
        "Arma tus propios premios, con categorías y ganadores elegidos por ti.",
      ),
    },
    {
      icon: Users,
      title: t("Comunidade", "Community", "Comunidad"),
      body: t(
        "Perfis, seguidores, comentários, curtidas e níveis.",
        "Profiles, follows, comments, likes and levels.",
        "Perfiles, seguidores, comentarios, me gusta y niveles.",
      ),
    },
    {
      icon: Gem,
      title: t("Minérios", "Ores", "Minerales"),
      body: t(
        "A moeda do uloggd, conquistada usando o próprio site.",
        "uloggd's currency, earned by using the site itself.",
        "La moneda de uloggd, que se gana usando el propio sitio.",
      ),
    },
  ];

  const values: Item[] = [
    {
      icon: LockOpen,
      title: t(
        "O que é legal não fica atrás de assinatura",
        "The good parts are not behind a subscription",
        "Lo bueno no está detrás de una suscripción",
      ),
      body: t(
        "Queremos preservar isso no futuro: os recursos do site são para todo mundo que usa o site.",
        "We want to keep it that way: the site's features are for everyone who uses it.",
        "Queremos mantenerlo así: las funciones del sitio son para todos los que lo usan.",
      ),
    },
    {
      icon: Gem,
      title: t(
        "Minérios se conquistam jogando junto",
        "Ores are earned, not bought",
        "Los minerales se ganan, no se compran",
      ),
      body: t(
        "Participando, subindo de nível e completando coisas. Um dia, uma loja interna vai trocar isso por personalizações e outras coisas do próprio uloggd.",
        "By taking part, levelling up and completing things. One day an in-site shop will trade them for customisation and other things on uloggd itself.",
        "Participando, subiendo de nivel y completando cosas. Algún día una tienda interna los cambiará por personalizaciones y otras cosas del propio uloggd.",
      ),
    },
    {
      icon: Rocket,
      title: t(
        "Um produto de verdade, por muito tempo",
        "A real product, for a long time",
        "Un producto de verdad, por mucho tiempo",
      ),
      body: t(
        "O uloggd não é um projeto paralelo qualquer. Ainda tem muita coisa para fazer e para melhorar, e é nisso que vamos continuar trabalhando.",
        "uloggd is not just another side project. There is a lot left to build and to improve, and that is what we will keep working on.",
        "uloggd no es un proyecto paralelo cualquiera. Queda mucho por hacer y por mejorar, y en eso vamos a seguir trabajando.",
      ),
    },
    {
      icon: Heart,
      title: t(
        "Feito com a comunidade",
        "Built with the community",
        "Hecho con la comunidad",
      ),
      body: t(
        "O código é aberto e feedback é sempre bem-vindo. O que a gente constrói depende de quem usa.",
        "The code is open and feedback is always welcome. What we build depends on the people who use it.",
        "El código es abierto y los comentarios siempre son bienvenidos. Lo que construimos depende de quien lo usa.",
      ),
    },
  ];

  const engine: Item[] = [
    {
      icon: Braces,
      title: t("API pública", "Public API", "API pública"),
      body: t(
        "Documentada, com chaves próprias, para quem quiser construir em cima do uloggd.",
        "Documented, with its own keys, for anyone who wants to build on uloggd.",
        "Documentada, con claves propias, para quien quiera construir sobre uloggd.",
      ),
    },
    {
      icon: Compass,
      title: t("Catálogo próprio", "Our own catalogue", "Catálogo propio"),
      body: t(
        "Sincronizado a partir da IGDB e guardado do nosso lado.",
        "Synced from IGDB and kept on our side.",
        "Sincronizado desde IGDB y guardado de nuestro lado.",
      ),
    },
    {
      icon: Search,
      title: t("Busca própria", "Our own search engine", "Buscador propio"),
      body: t(
        "O Qirvox, uma engine de busca nossa, que entende erros de digitação, siglas e números de sequência.",
        "Qirvox, a search engine of our own that understands typos, acronyms and sequel numbers.",
        "Qirvox, un buscador propio que entiende errores de escritura, siglas y números de secuela.",
      ),
    },
    {
      icon: KeyRound,
      title: t("Autenticação nossa", "Our own sign-in", "Autenticación propia"),
      body: t(
        "Login, passkeys e verificação em duas etapas, sem depender de terceiros.",
        "Sign-in, passkeys and two-step verification, without relying on a third party.",
        "Inicio de sesión, passkeys y verificación en dos pasos, sin depender de terceros.",
      ),
    },
    {
      icon: Database,
      title: "PostgreSQL & Redis",
      body: t(
        "Os dados e o cache, rodando na Square Cloud.",
        "The data and the cache, running on Square Cloud.",
        "Los datos y la caché, corriendo en Square Cloud.",
      ),
    },
    {
      icon: HardDrive,
      title: t("Mídias", "Media", "Archivos"),
      body: t(
        "As imagens de vocês num armazenamento nosso, no Square Cloud Blob.",
        "Your images in storage of our own, on Square Cloud Blob.",
        "Sus imágenes en un almacenamiento propio, en Square Cloud Blob.",
      ),
    },
    {
      icon: Radio,
      title: t("Tempo real", "Realtime", "Tiempo real"),
      body: t(
        "Começando a explorar: o que acontece aparecendo na hora.",
        "Just starting: what happens, showing up as it happens.",
        "Empezando a explorarlo: lo que pasa, apareciendo al instante.",
      ),
    },
  ];

  return (
    <main className="mx-auto flex w-full max-w-[1080px] flex-col gap-20 px-4 py-10 sm:px-6 md:gap-28 md:px-8 md:py-16">
      {/* Hero */}
      <section
        className="grid items-center gap-10 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-16"
        aria-labelledby="about-title"
      >
        <div className="flex flex-col gap-5">
          <span className="inline-flex w-fit items-center gap-2 rounded-full border border-brand/25 bg-brand-wash px-3 py-1 text-12 font-semibold text-brand-tonal">
            <Gamepad2 size={14} aria-hidden />
            {t("Sobre o uloggd", "About uloggd", "Sobre uloggd")}
          </span>
          <h1
            id="about-title"
            className="text-[clamp(2.25rem,6.2vw,4rem)] leading-[1.02] font-[780] tracking-[-0.045em] text-fg"
          >
            {t(
              "Um lugar pra registrar sua vida com jogos.",
              "A place to log your life with games.",
              "Un lugar para registrar tu vida con los juegos.",
            )}
          </h1>
          <p className="max-w-[600px] text-16 leading-relaxed text-dim">
            {t(
              "O uloggd é feito por um grupo pequeno de amigos que gosta de jogo e de construir coisas. Começou como uma ideia simples e virou o lugar onde a gente guarda tudo que joga, pensa e compartilha sobre jogos.",
              "uloggd is made by a small group of friends who like games and like building things. It started as a simple idea and became the place where we keep everything we play, think and share about games.",
              "uloggd lo hace un pequeño grupo de amigos a los que les gustan los juegos y construir cosas. Empezó como una idea simple y se convirtió en el lugar donde guardamos todo lo que jugamos, pensamos y compartimos sobre juegos.",
            )}
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <Link className={primaryAction} href={`/${lang}/search`} data-ui>
              <Search size={16} aria-hidden />
              {t(
                "Explorar o catálogo",
                "Explore the catalogue",
                "Explorar el catálogo",
              )}
            </Link>
            <ExternalAction href={REPOSITORY_URL} className={secondaryAction}>
              {t("Ver o código", "See the code", "Ver el código")}
            </ExternalAction>
          </div>
        </div>
        <ul
          className="grid grid-cols-3 gap-3 max-lg:max-w-[320px] max-sm:hidden"
          aria-hidden
        >
          {heroTiles.map((Icon, index) => (
            <li
              key={index}
              className={cn(
                "grid aspect-square place-items-center rounded-16 border border-line bg-panel text-dim",
                index % 2 === 0 &&
                  "border-brand/25 bg-brand-wash text-brand-bright",
                index === 4 && "bg-brand text-white",
              )}
            >
              <Icon size={30} strokeWidth={1.7} />
            </li>
          ))}
        </ul>
      </section>

      {/* Story */}
      <section className="flex flex-col gap-10" aria-labelledby="about-story">
        <SectionHeading
          id="about-story"
          eyebrow={t("Nossa história", "Our story", "Nuestra historia")}
          title={t(
            "Como tudo começou",
            "How it all started",
            "Cómo empezó todo",
          )}
          lead={t(
            "A versão curta: a gente queria um lugar para nossos jogos, e acabou construindo um.",
            "The short version: we wanted a place for our games, and ended up building one.",
            "La versión corta: queríamos un lugar para nuestros juegos y terminamos construyendo uno.",
          )}
        />
        <ol className="relative flex flex-col gap-9 before:absolute before:top-5 before:bottom-5 before:left-5 before:w-px before:bg-line md:gap-11">
          {story.map((step) => (
            <li key={step.title} className="relative flex gap-5 md:gap-7">
              <IconTile icon={step.icon} className="relative bg-page" />
              <div className="flex min-w-0 flex-col gap-2 pt-1">
                <span className="text-12 font-semibold text-muted">
                  {step.kicker}
                </span>
                <h3 className="text-18 font-[700] tracking-[-0.02em] text-fg md:text-20">
                  {step.title}
                </h3>
                <p className="max-w-[640px] text-14 leading-relaxed text-dim">
                  {step.body}
                </p>
                {step.link}
              </div>
            </li>
          ))}
        </ol>
      </section>

      {/* What you can do */}
      <section
        className="flex flex-col gap-10"
        aria-labelledby="about-features"
      >
        <SectionHeading
          id="about-features"
          eyebrow={t(
            "O que dá pra fazer",
            "What you can do",
            "Qué puedes hacer",
          )}
          title={t(
            "Tudo da sua vida com jogos, num lugar só",
            "Your whole life with games, in one place",
            "Toda tu vida con los juegos, en un solo lugar",
          )}
        />
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {features.map((feature) => (
            <li
              key={feature.title}
              className="flex flex-col gap-4 rounded-14 border border-line bg-panel p-5"
            >
              <IconTile icon={feature.icon} />
              <div className="flex flex-col gap-1.5">
                <h3 className="text-15 font-semibold text-fg">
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

      {/* Values */}
      <section className="flex flex-col gap-10" aria-labelledby="about-values">
        <SectionHeading
          id="about-values"
          eyebrow={t(
            "No que a gente acredita",
            "What we believe",
            "En qué creemos",
          )}
          title={t(
            "Um site feito para quem usa",
            "A site made for the people who use it",
            "Un sitio hecho para quien lo usa",
          )}
        />
        <ul className="grid gap-x-10 gap-y-10 md:grid-cols-2">
          {values.map((value) => (
            <li key={value.title} className="flex gap-5">
              <IconTile icon={value.icon} size="lg" />
              <div className="flex min-w-0 flex-col gap-2">
                <h3 className="text-17 font-[700] tracking-[-0.015em] text-fg">
                  {value.title}
                </h3>
                <p className="text-14 leading-relaxed text-dim">{value.body}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {/* Under the hood */}
      <section className="flex flex-col gap-10" aria-labelledby="about-engine">
        <SectionHeading
          id="about-engine"
          eyebrow={t("Por baixo do capô", "Under the hood", "Bajo el capó")}
          title={t(
            "Construído do nosso jeito",
            "Built our own way",
            "Construido a nuestra manera",
          )}
          lead={t(
            "Cada vez mais do uloggd é feito por nós, e o que não é roda num lugar só.",
            "More and more of uloggd is made by us, and what is not runs in one place.",
            "Cada vez más de uloggd lo hacemos nosotros, y lo que no, corre en un solo lugar.",
          )}
        />
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_300px]">
          <ul className="grid gap-px overflow-hidden rounded-14 border border-line bg-line sm:grid-cols-2 sm:[&>li:last-child:nth-child(odd)]:col-span-2">
            {engine.map((part) => (
              <li key={part.title} className="flex gap-4 bg-panel p-5">
                <part.icon
                  className="mt-0.5 flex-none text-brand-bright"
                  size={20}
                  aria-hidden
                />
                <div className="flex min-w-0 flex-col gap-1">
                  <h3 className="text-14 font-semibold text-fg">
                    {part.title}
                  </h3>
                  <p className="text-13 leading-relaxed text-dim">
                    {part.body}
                  </p>
                </div>
              </li>
            ))}
          </ul>
          <aside className="flex flex-col justify-between gap-6 rounded-14 border border-brand/25 bg-brand-wash p-6">
            <div className="flex flex-col gap-3">
              <IconTile icon={Cloud} size="lg" className="bg-panel" />
              <h3 className="text-18 font-[700] tracking-[-0.02em] text-fg">
                {t(
                  "Hospedado na Square Cloud",
                  "Hosted on Square Cloud",
                  "Alojado en Square Cloud",
                )}
              </h3>
              <p className="text-13 leading-relaxed text-dim">
                {t(
                  "A aplicação, o PostgreSQL, o Redis e as mídias estão todos na Square Cloud, com mais de uma réplica servindo o site ao mesmo tempo.",
                  "The app, PostgreSQL, Redis and media all live on Square Cloud, with more than one replica serving the site at once.",
                  "La aplicación, PostgreSQL, Redis y los archivos están en Square Cloud, con más de una réplica sirviendo el sitio a la vez.",
                )}
              </p>
            </div>
            <ExternalAction
              href="https://squarecloud.app"
              className={cn(secondaryAction, "w-fit")}
            >
              squarecloud.app
            </ExternalAction>
          </aside>
        </div>
      </section>

      {/* Closing */}
      <section
        className="flex flex-col items-start gap-6 rounded-16 border border-line bg-panel p-6 sm:p-10 md:flex-row md:items-center md:justify-between"
        aria-labelledby="about-next"
      >
        <div className="flex max-w-[560px] flex-col gap-3">
          <h2
            id="about-next"
            className="text-[clamp(1.5rem,3vw,2rem)] leading-[1.1] font-[740] tracking-[-0.035em] text-fg"
          >
            {t(
              "Ainda tem muita coisa pela frente",
              "There is a lot more ahead",
              "Queda mucho por delante",
            )}
          </h2>
          <p className="text-14 leading-relaxed text-dim">
            {t(
              "Se você tem uma ideia, encontrou um problema ou só quer dizer oi, fala com a gente. Feedback é muito bem-vindo.",
              "If you have an idea, found a problem or just want to say hi, get in touch. Feedback is very welcome.",
              "Si tienes una idea, encontraste un problema o solo quieres saludar, escríbenos. Los comentarios son muy bienvenidos.",
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <a className={primaryAction} href={`mailto:${contactEmail}`} data-ui>
            <MessageCircle size={16} aria-hidden />
            {t("Falar com a gente", "Get in touch", "Escríbenos")}
          </a>
          <Link className={secondaryAction} href={`/${lang}/search`} data-ui>
            {t("Começar a registrar", "Start logging", "Empezar a registrar")}
          </Link>
        </div>
      </section>
    </main>
  );
}
