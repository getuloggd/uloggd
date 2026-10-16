import Form from "next/form";
import Link from "next/link";
import { Gamepad2, Search, X } from "lucide-react";
import { arcadeDirectoryHref } from "@/features/arcade/arcade-links";
import type { DirectoryResponse } from "@/features/arcade/contracts";
import { ServerReadError } from "@/components/ui/server-read-error";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  DirectoryCard,
  DirectoryCardSkeleton,
  directoryGridClass,
} from "./directory-card";
import { DirectoryMore } from "./directory-more";
import { ARCADE_NAME } from "./store-words";

/** The directory's column, with the catalogue's gutters. */
export const arcadeColumnClass =
  "flex w-full min-w-0 flex-col gap-6 px-3 pt-5 pb-12 sm:px-6 sm:pb-16 lg:px-8";

const searchFieldClass = cn(
  "min-h-11 w-full min-w-0 rounded-10 border border-field bg-inset py-0 pr-10 pl-9.5 text-13 text-fg outline-none",
  "transition-colors duration-(--motion-quick) placeholder:text-muted hover:border-field-hover focus:border-brand",
  "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand [&::-webkit-search-cancel-button]:hidden",
);

function Intro({ lang }: { lang: UiLang }) {
  return (
    <header className="flex max-w-[680px] flex-col gap-2">
      <h1 className="m-0 text-[clamp(1.75rem,3.4vw,2.25rem)] leading-[1.1] font-[740] tracking-[-0.035em] text-fg">
        {ARCADE_NAME}
      </h1>
      <p className="m-0 text-14 leading-relaxed text-pretty text-dim sm:text-15">
        {tri(
          lang,
          "Jogos de navegador feitos pela comunidade. Cada um roda no site do próprio desenvolvedor e passa pela revisão do uloggd antes de aparecer aqui.",
          "Browser games made by the community. Each runs on its developer's own site and is reviewed by uloggd before it appears here.",
          "Juegos de navegador hechos por la comunidad. Cada uno funciona en el sitio de su desarrollador y pasa la revisión de uloggd antes de aparecer aquí.",
        )}
      </p>
    </header>
  );
}

/**
 * Name search, as a real form: it works before the page hydrates, and
 * `next/form` turns the submit into a client navigation once it has. An
 * empty search goes back to the whole directory.
 */
function SearchForm({ lang, query }: { lang: UiLang; query: string }) {
  const label = tri(
    lang,
    "Buscar jogos do Arcade",
    "Search Arcade games",
    "Buscar juegos de Arcade",
  );
  return (
    <Form
      action={arcadeDirectoryHref(lang)}
      role="search"
      className="flex w-full max-w-[560px] min-w-0 items-center gap-2"
    >
      <label className="relative flex min-w-0 flex-1 items-center">
        <Search
          size={16}
          aria-hidden
          className="pointer-events-none absolute left-3.5 text-muted"
        />
        <input
          type="search"
          name="q"
          defaultValue={query}
          maxLength={80}
          placeholder={tri(
            lang,
            "Nome do jogo",
            "Game name",
            "Nombre del juego",
          )}
          aria-label={label}
          className={searchFieldClass}
          data-ui
        />
        {query && (
          <Link
            href={arcadeDirectoryHref(lang)}
            className="absolute right-1 grid size-9 place-items-center rounded-8 text-muted transition-colors duration-(--motion-quick) hover:bg-hover hover:text-fg"
            aria-label={tri(
              lang,
              "Limpar a busca",
              "Clear the search",
              "Borrar la búsqueda",
            )}
            data-ui
          >
            <X size={15} aria-hidden />
          </Link>
        )}
      </label>
      <button
        type="submit"
        className="inline-flex min-h-11 flex-none items-center justify-center rounded-10 border border-control bg-raised px-4 text-13 font-semibold text-fg transition-[background-color,border-color] duration-(--motion-quick) hover:border-line-strong hover:bg-hover focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright"
        data-ui
      >
        {uiText(lang).search}
      </button>
    </Form>
  );
}

/**
 * `/arcade`: every listed game, newest approval first, with a search by
 * name. The order is the server's (`arcade_directory`); the page only draws
 * it.
 */
export function ArcadeDirectory({
  lang,
  query,
  page,
}: {
  lang: UiLang;
  query: string;
  /** Null when the directory could not be read. */
  page: DirectoryResponse | null;
}) {
  return (
    <main className={arcadeColumnClass}>
      <Intro lang={lang} />
      <SearchForm lang={lang} query={query} />
      {page === null ? (
        <ServerReadError
          lang={lang}
          what={tri(lang, "os jogos", "the games", "los juegos")}
        />
      ) : page.data.length === 0 ? (
        <div className="flex flex-col items-center gap-4 rounded-16 border border-dashed border-line-strong px-6 py-14 text-center">
          <span
            className="grid size-14 place-items-center rounded-16 bg-brand-wash text-brand-bright"
            aria-hidden
          >
            <Gamepad2 size={26} />
          </span>
          <div className="flex flex-col gap-1.5">
            <h2 className="m-0 text-17 font-semibold text-balance text-fg">
              {query
                ? tri(
                    lang,
                    `Nenhum jogo com "${query}" no nome`,
                    `No game named "${query}"`,
                    `Ningún juego con "${query}" en el nombre`,
                  )
                : tri(
                    lang,
                    "Nenhum jogo no Arcade ainda",
                    "No games in Arcade yet",
                    "Todavía no hay juegos en Arcade",
                  )}
            </h2>
            <p className="m-0 max-w-[420px] text-13 leading-relaxed text-dim">
              {query
                ? tri(
                    lang,
                    "Confira a grafia ou busque por outra parte do nome.",
                    "Check the spelling or search for another part of the name.",
                    "Revisa la ortografía o busca otra parte del nombre.",
                  )
                : tri(
                    lang,
                    "Os jogos aparecem aqui depois de revisados.",
                    "Games appear here once they are reviewed.",
                    "Los juegos aparecen aquí después de revisarse.",
                  )}
            </p>
          </div>
        </div>
      ) : (
        <section
          className="flex flex-col gap-3"
          aria-label={uiText(lang).games}
        >
          <ul className={directoryGridClass}>
            {page.data.map((item) => (
              <DirectoryCard key={item.slug} item={item} lang={lang} />
            ))}
          </ul>
          {/* Keyed on what it continues: a new search keeps this tree
              (search params do not reset a page's state), and would
              otherwise keep the last query's games and cursor. */}
          {page.next && (
            <DirectoryMore
              key={`${query}:${page.next}`}
              lang={lang}
              query={query}
              cursor={page.next}
            />
          )}
        </section>
      )}
    </main>
  );
}

/**
 * `/arcade` while it loads: the heading, the search and a page of cards.
 *
 * The heading's lines are drawn in boxes of their own height (the title's
 * 1.1, the description's 1.625, at their font sizes), with the bars inside:
 * bars as tall as a guess left the search and the cards 12px above where
 * the page puts them. The description is two lines from 621px and three on
 * a phone.
 */
export function ArcadeDirectorySkeleton() {
  return (
    <main className={arcadeColumnClass} aria-busy="true" aria-hidden>
      <span className="flex max-w-[680px] flex-col gap-2">
        <span className="flex h-[1.1em] items-center text-[clamp(1.75rem,3.4vw,2.25rem)]">
          <span className="skeleton-block h-[0.8em] w-36 rounded-8" />
        </span>
        <span className="block text-14 sm:text-15">
          <span className="flex h-[1.625em] items-center">
            <span className="skeleton-block h-4 w-full max-w-[600px]" />
          </span>
          <span className="flex h-[1.625em] items-center">
            <span className="skeleton-block h-4 w-full sm:w-[70%]" />
          </span>
          <span className="flex h-[1.625em] items-center sm:hidden">
            <span className="skeleton-block h-4 w-[55%]" />
          </span>
        </span>
      </span>
      <span className="flex w-full max-w-[560px] items-center gap-2">
        <span className="skeleton-block h-11 flex-1 rounded-10" />
        <span className="skeleton-block h-11 w-22 flex-none rounded-10" />
      </span>
      <ul className={directoryGridClass}>
        {Array.from({ length: 8 }, (_, index) => (
          <DirectoryCardSkeleton key={index} />
        ))}
      </ul>
    </main>
  );
}
