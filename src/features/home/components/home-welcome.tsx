import Link from "next/link";
import {
  ArrowRight,
  Images,
  Library,
  ListOrdered,
  NotebookPen,
  Star,
  Trophy,
  type LucideIcon,
} from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { sectionTitleClass } from "@/components/shared/page-sections";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { homeSectionLeadClass, homeSectionRowClass } from "./home-ui";

/**
 * What a visitor who is not signed in can do here, under what the community
 * has been doing.
 *
 * Every tile is something the site has today and leads to it: the searches a
 * visitor can already open, or the sign-in that ends on the page the tile
 * names. The page above shows other people's lists, reviews and pictures;
 * this is the one place that says each of them is something the reader can
 * make too. Somebody signed in has their own shelves in its place.
 */
export function HomeWelcome({ lang }: { lang: UiLang }) {
  const t = uiText(lang);
  const login = (next: string) =>
    `/${lang}/login?next=${encodeURIComponent(`/${lang}${next}`)}`;
  const tiles: {
    icon: LucideIcon;
    title: string;
    text: string;
    href: string;
  }[] = [
    {
      icon: Library,
      title: tri(lang, "Biblioteca", "Library", "Biblioteca"),
      text: tri(
        lang,
        "Marque o que está jogando, zerou, largou ou quer jogar, e dê a sua nota.",
        "Mark what you are playing, finished, dropped or want to play, and rate it.",
        "Marca lo que juegas, terminaste, dejaste o quieres jugar, y ponle nota.",
      ),
      href: login("/library"),
    },
    {
      icon: NotebookPen,
      title: tri(lang, "Diário", "Journal", "Diario"),
      text: tri(
        lang,
        "Registre sessões e jornadas e veja quanto tempo passou em cada jogo.",
        "Log sessions and journeys and see how long you spent on each game.",
        "Registra sesiones y viajes y mira cuánto tiempo pasaste en cada juego.",
      ),
      href: login("/library"),
    },
    {
      icon: Star,
      title: t.reviews,
      text: tri(
        lang,
        "Escreva o que achou e leia o que a comunidade achou dos mesmos jogos.",
        "Write what you thought and read what the community thought of the same games.",
        "Escribe lo que pensaste y lee lo que pensó la comunidad de los mismos juegos.",
      ),
      href: `/${lang}/search?scope=reviews`,
    },
    {
      icon: ListOrdered,
      title: tri(
        lang,
        "Listas, tierlists e bingos",
        "Lists, tier lists and bingo",
        "Listas, tierlists y bingos",
      ),
      text: tri(
        lang,
        "Monte rankings e coleções e compare com as de outras pessoas.",
        "Build rankings and collections and compare them with other people's.",
        "Arma rankings y colecciones y compáralos con los de otras personas.",
      ),
      href: `/${lang}/search?scope=lists`,
    },
    {
      icon: Trophy,
      title: tri(lang, "Premiações", "Awards", "Premios"),
      text: tri(
        lang,
        "Escolha os seus vencedores de cada categoria, ano após ano.",
        "Pick your own winners in every category, year after year.",
        "Elige a tus ganadores de cada categoría, año tras año.",
      ),
      href: `/${lang}/search?scope=awards`,
    },
    {
      icon: Images,
      title: t.gallery,
      text: tri(
        lang,
        "Publique capturas e clipes das suas partidas.",
        "Post screenshots and clips from your games.",
        "Publica capturas y clips de tus partidas.",
      ),
      href: login("/gallery"),
    },
  ];

  return (
    <section
      className="border-b border-line px-(--home-gutter) pt-6.5 pb-7.5 sm:pt-7.5 sm:pb-8.5"
      aria-labelledby="home-welcome-title"
    >
      <div className={homeSectionRowClass}>
        <div className="min-w-0">
          <h2 id="home-welcome-title" className={sectionTitleClass}>
            {tri(
              lang,
              "O que dá pra fazer por aqui",
              "What you can do here",
              "Qué puedes hacer aquí",
            )}
          </h2>
          <p className={homeSectionLeadClass}>
            {tri(
              lang,
              "Tudo o que você viu acima, feito por quem joga. Crie a sua conta e comece pela biblioteca.",
              "Everything above was made by people who play. Create your account and start with your library.",
              "Todo lo de arriba lo hizo gente que juega. Crea tu cuenta y empieza por tu biblioteca.",
            )}
          </p>
        </div>
      </div>
      <ul className="m-0 grid list-none grid-cols-1 gap-2.5 p-0 sm:grid-cols-2 sm:gap-3 lg:grid-cols-3">
        {tiles.map(({ icon: Icon, title, text, href }) => (
          <li key={title} className="min-w-0">
            <Link
              href={href}
              prefetch={false}
              className="group/tile grid h-full grid-cols-[auto_minmax(0,1fr)] items-start gap-3 rounded-12 border border-edge bg-panel p-3.5 no-underline transition-colors duration-(--motion-quick) hover:border-dim hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright focus-visible:outline-solid sm:p-4"
            >
              <span
                className="grid size-9 place-items-center rounded-10 bg-brand-wash text-brand-tonal"
                aria-hidden
              >
                <Icon size={18} />
              </span>
              <span className="min-w-0">
                <span className="flex min-w-0 items-center gap-1.5 text-13 font-[640] tracking-[-0.01em] text-fg">
                  <span className="truncate">{title}</span>
                  <ArrowRight
                    size={13}
                    aria-hidden
                    className="flex-none text-muted transition-transform duration-(--motion-quick) group-hover/tile:translate-x-0.5"
                  />
                </span>
                <span className="mt-1 block text-12 leading-normal text-pretty text-dim">
                  {text}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <div className="mt-4.5 grid sm:flex">
        <Link
          href={login("")}
          className={buttonClass({ tone: "primary" })}
          data-ui
        >
          {tri(
            lang,
            "Criar minha conta",
            "Create my account",
            "Crear mi cuenta",
          )}
          <ArrowRight size={15} aria-hidden />
        </Link>
      </div>
    </section>
  );
}
