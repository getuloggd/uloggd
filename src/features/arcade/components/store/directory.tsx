import Form from "next/form";
import Link from "next/link";
import { Gamepad2, Search, X } from "lucide-react";
import { arcadeDirectoryHref } from "@/features/arcade/arcade-links";
import type { DirectoryResponse } from "@/features/arcade/contracts";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader, pageColumnClass } from "@/components/shared/page-sections";
import { ServerReadError } from "@/components/ui/server-read-error";
import { SearchSubmit } from "@/features/search/components/search-submit";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  DirectoryCard,
  DirectoryCardSkeleton,
  directoryGridClass,
} from "./directory-card";
import { DirectoryMore } from "./directory-more";
import { ARCADE_NAME } from "./store-words";

/**
 * The directory's and the store page's column: the page column every in-app
 * page opens in (`pageColumnClass`, its gutters and its top), with the room
 * between its parts that a page of cards needs at every width, where the
 * long-form pages open up between their sections.
 */
export const arcadeColumnClass = cn(pageColumnClass, "min-w-0 gap-6 md:gap-6");

/**
 * The search box, as every other search on the site draws it (the captures',
 * the lists', the blocked accounts'): the field's well and outline around
 * the magnifier, the words and the one search button (`SearchSubmit`)
 * inside it, with a field's focus edge while anything in it has the
 * keyboard.
 */
const searchFieldClass = cn(
  "flex min-h-11 w-full max-w-[560px] min-w-0 items-center gap-2 rounded-9 border border-field bg-(--field-fill) py-1 pr-1 pl-3 text-muted",
  "transition-colors duration-(--motion-quick) hover:not-focus-within:border-field-hover focus-within:border-brand-bright",
  "has-[:focus-visible]:outline-solid has-[:focus-visible]:outline-1 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-brand-bright",
);

function Intro({ lang }: { lang: UiLang }) {
  return (
    <PageHeader
      title={ARCADE_NAME}
      lead={tri(
        lang,
        "Jogos de navegador feitos pela comunidade. Cada um roda no site do próprio desenvolvedor e passa pela revisão do uloggd antes de aparecer aqui.",
        "Browser games made by the community. Each runs on its developer's own site and is reviewed by uloggd before it appears here.",
        "Juegos de navegador hechos por la comunidad. Cada uno funciona en el sitio de su desarrollador y pasa la revisión de uloggd antes de aparecer aquí.",
      )}
    />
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
      className={searchFieldClass}
    >
      {/* The whole box up to the buttons focuses the field. */}
      <label className="flex min-w-0 flex-1 cursor-text items-center gap-2 self-stretch">
        <Search size={15} aria-hidden className="flex-none" />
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
          className="min-w-0 flex-1 self-stretch border-0 bg-transparent text-13 text-fg outline-none placeholder:text-muted [&::-webkit-search-cancel-button]:hidden"
          data-ui
        />
      </label>
      {query && (
        <Link
          href={arcadeDirectoryHref(lang)}
          className="grid size-7 flex-none place-items-center rounded-6 text-muted transition-colors duration-(--motion-quick) hover:bg-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright pointer-coarse:size-8.5"
          aria-label={tri(
            lang,
            "Limpar a busca",
            "Clear the search",
            "Borrar la búsqueda",
          )}
          data-ui
        >
          <X size={14} aria-hidden />
        </Link>
      )}
      <SearchSubmit lang={lang} className="self-stretch" />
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
        <EmptyState
          icon={Gamepad2}
          title={
            query ? (
              // A search is up to 80 characters with no space to break at.
              <span className="wrap-anywhere">
                {tri(
                  lang,
                  `Nenhum jogo com "${query}" no nome`,
                  `No game named "${query}"`,
                  `Ningún juego con "${query}" en el nombre`,
                )}
              </span>
            ) : (
              tri(
                lang,
                "Nenhum jogo no Arcade ainda",
                "No games in Arcade yet",
                "Todavía no hay juegos en Arcade",
              )
            )
          }
          lead={
            query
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
                )
          }
        />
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
 * The heading is `PageHeaderSkeleton`'s, line for line: the title's line
 * (32px, 36px from 621px), then the description's 24px lines with the bars
 * inside, so the search and the cards land where the page puts them. The
 * description is two lines from 621px and three on a phone, one more than
 * `PageHeaderSkeleton` can say, so the lines are drawn here.
 */
export function ArcadeDirectorySkeleton() {
  return (
    <main className={arcadeColumnClass} aria-busy="true" aria-hidden>
      <span className="flex min-w-0 flex-col gap-2">
        <span className="skeleton-block h-8 w-36 sm:h-9" />
        <span className="block max-w-[640px]">
          <span className="flex h-6 items-center">
            <span className="skeleton-block h-4 w-full" />
          </span>
          <span className="flex h-6 items-center">
            <span className="skeleton-block h-4 w-full sm:w-[70%]" />
          </span>
          <span className="flex h-6 items-center sm:hidden">
            <span className="skeleton-block h-4 w-[55%]" />
          </span>
        </span>
      </span>
      <span className="skeleton-block h-11 w-full max-w-[560px] rounded-9" />
      <ul className={directoryGridClass}>
        {Array.from({ length: 8 }, (_, index) => (
          <DirectoryCardSkeleton key={index} />
        ))}
      </ul>
    </main>
  );
}
