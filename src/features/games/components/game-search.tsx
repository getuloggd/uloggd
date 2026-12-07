"use client";
import { tabCountClass } from "@/components/ui/tabs";
import { getMediaUrl } from "@/features/media/media-url";
import {
  GameResult,
  gameResultRowClass,
} from "@/features/catalog/components/game-result";
import { readGameResultDetails } from "@/features/catalog/game-result-details";

import {
  api,
  isReadAccessFailure,
  settle as answered,
} from "@/shared/api/api-client";
import { avatarInitial } from "@/features/profile/avatar";

import * as Dialog from "@/components/ui/dialog";
import { rootVeilClass } from "@/components/ui/dialog-skin";
import { cn } from "@/shared/utils/utils";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Building2,
  ChevronRight,
  Clock3,
  LoaderCircle,
  Search,
  SearchX,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import type { KeyboardEvent } from "react";
import type { Dictionary } from "@/shared/i18n/dictionaries";
import type { GameSearchResult } from "@/integrations/igdb/igdb";
import type { LogoGround } from "@/features/catalog/logo-ground";
import { SpawndLogo } from "@/features/games/components/spawnd-logo";
import { VerifiedNameMark } from "@/features/profile/components/verified-badge";
import { LoadError } from "@/components/ui/load-error";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";

type SearchPerson = {
  id: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  verified: boolean;
};
type SearchCompany = {
  id: number;
  name: string;
  slug: string;
  logoUrl: string | null;
  /** The logo's plate (`logo-ground.ts`), null while it is not measured. */
  logoGround: LogoGround | null;
  foundedYear: number | null;
  games: number;
};
type SearchPayload = {
  results: GameSearchResult[];
  people: SearchPerson[];
  companies: SearchCompany[];
};

const emptyPayload: SearchPayload = { results: [], people: [], companies: [] };
/**
 * Answers already fetched this session, newest last. Bounded: a long session
 * of typing would otherwise keep every prefix of every query it ever saw.
 */
const searchCache = new Map<string, SearchPayload>();
const SEARCH_CACHE_LIMIT = 60;
function remember(key: string, payload: SearchPayload) {
  searchCache.delete(key);
  searchCache.set(key, payload);
  while (searchCache.size > SEARCH_CACHE_LIMIT)
    searchCache.delete(searchCache.keys().next().value!);
}

function useGameSearch(cacheScope: string) {
  const [query, setQuery] = useState("");
  const [payload, setPayload] = useState<SearchPayload>(emptyPayload);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">(
    "idle",
  );
  const currentQueryRef = useRef("");

  useEffect(() => {
    const clearPersonalizedCache = () => searchCache.clear();
    window.addEventListener("uloggd:cover-changed", clearPersonalizedCache);
    return () =>
      window.removeEventListener(
        "uloggd:cover-changed",
        clearPersonalizedCache,
      );
  }, []);

  useEffect(() => {
    const normalized = query.trim().toLocaleLowerCase();
    if (normalized.length < 2) return;
    const cacheKey = `${cacheScope}:${normalized}`;

    const controller = new AbortController();
    const timeout = window.setTimeout(async () => {
      const cached = searchCache.get(cacheKey);
      if (cached) {
        if (currentQueryRef.current !== normalized) return;
        setPayload(cached);
        setStatus("ready");
        return;
      }
      setStatus("loading");
      try {
        const response = await fetch(
          `/api/igdb/search?q=${encodeURIComponent(normalized)}`,
          {
            signal: controller.signal,
          },
        );
        if (!response.ok) throw new Error("Search request failed");
        const data = (await response.json()) as Partial<SearchPayload>;
        const next: SearchPayload = {
          results: Array.isArray(data.results) ? data.results : [],
          people: Array.isArray(data.people) ? data.people : [],
          companies: Array.isArray(data.companies) ? data.companies : [],
        };
        remember(cacheKey, next);
        if (currentQueryRef.current !== normalized) return;
        setPayload(next);
        setStatus("ready");
      } catch (error) {
        if (
          (error as Error).name !== "AbortError" &&
          currentQueryRef.current === normalized
        ) {
          setPayload(emptyPayload);
          setStatus("error");
        }
      }
    }, 280);

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [cacheScope, query]);

  const updateQuery = useCallback(
    (value: string) => {
      const normalized = value.trim().toLocaleLowerCase();
      const cached = searchCache.get(`${cacheScope}:${normalized}`);
      currentQueryRef.current = normalized;
      setQuery(value);
      // The previous answer stays on screen while the next one loads, dimmed,
      // instead of the panel flashing to a spinner on every keystroke.
      if (normalized.length < 2) setPayload(emptyPayload);
      else if (cached) setPayload(cached);
      setStatus(normalized.length < 2 ? "idle" : cached ? "ready" : "loading");
    },
    [cacheScope],
  );

  return {
    query,
    setQuery: updateQuery,
    results: payload.results,
    people: payload.people,
    companies: payload.companies,
    status,
  };
}

/**
 * Every row the panel offers, in the order they appear, across the games,
 * companies and people sections.
 *
 * Arrow keys used to walk the games array alone, so the people a search
 * surfaced were reachable with a mouse and invisible to a keyboard. Both the
 * key handler and the renderer derive their indices from this one function,
 * because two orderings that must agree will not stay agreed if written twice.
 *
 * Lists are deliberately not here. This panel answers "take me to a game, a
 * company or a person"; finding a list is what the search page is for. A
 * section of them made the quick answer slower to read and cost a database
 * query on every keystroke.
 */
export type SearchOption = {
  href: string;
  /** Games are remembered as recently viewed; the other kinds are not. */
  game?: GameSearchResult;
};

type SearchSection = "games" | "companies" | "people";

const fold = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * The sections in the order the panel shows them. Games lead, as they are
 * what the header is mostly for, unless the query is a company's whole name:
 * "nintendo" finds a dozen games with the word in them, and Nintendo itself
 * was under all twelve, past the bottom of the panel.
 */
export function searchSections(
  query: string,
  companies: { name: string }[],
): SearchSection[] {
  const typed = fold(query.trim());
  return companies.some((company) => fold(company.name) === typed)
    ? ["companies", "games", "people"]
    : ["games", "companies", "people"];
}

/** Where each section's rows start in the one sequence the arrows walk. */
function sectionStarts(
  sections: SearchSection[],
  sizes: Record<SearchSection, number>,
) {
  const starts = { games: 0, companies: 0, people: 0 };
  let next = 0;
  for (const section of sections) {
    starts[section] = next;
    next += sizes[section];
  }
  return starts;
}

export function navigableOptions(
  lang: UiLang,
  query: string,
  recent: GameSearchResult[],
  results: GameSearchResult[],
  companies: SearchCompany[],
  people: SearchPerson[],
): SearchOption[] {
  if (query.trim().length < 2)
    return recent.map((game) => ({
      href: `/${lang}/game/${game.slug}`,
      game,
    }));
  const rows: Record<SearchSection, SearchOption[]> = {
    games: results.map((game) => ({
      href: `/${lang}/game/${game.slug}`,
      game,
    })),
    companies: companies.map((company) => ({
      href: `/${lang}/company/${company.slug}`,
    })),
    people: people.map((person) => ({ href: `/${lang}/u/${person.username}` })),
  };
  return searchSections(query, companies).flatMap((section) => rows[section]);
}

/**
 * The typed words where a word of the name starts, in a slightly heavier
 * weight. Accents and case are ignored; a word that does not appear as typed
 * is simply not marked, so the name always reads whole.
 */
export function highlightMatch(name: string, query: string) {
  const words = fold(query)
    .split(/[^\p{L}\p{N}]+/u)
    // A lone letter marks nothing; a lone digit is the sequel ("3").
    .filter((word) => word.length >= 2 || /\p{N}/u.test(word));
  if (!words.length) return name;
  const folded = fold(name);
  // NFD can change length; only mark when the folded name lines up.
  if (folded.length !== name.length) return name;
  const marked = new Array<boolean>(name.length).fill(false);
  for (const word of words) {
    let from = 0;
    while (from < folded.length) {
      const at = folded.indexOf(word, from);
      if (at < 0) break;
      if (at === 0 || /[^\p{L}\p{N}]/u.test(folded[at - 1]))
        for (let index = at; index < at + word.length; index++)
          marked[index] = true;
      from = at + 1;
    }
  }
  if (!marked.includes(true)) return name;
  const parts: React.ReactNode[] = [];
  let start = 0;
  for (let index = 1; index <= name.length; index++)
    if (index === name.length || marked[index] !== marked[start]) {
      const text = name.slice(start, index);
      parts.push(
        marked[start] ? (
          <b key={start} className="search-result-hit">
            {text}
          </b>
        ) : (
          text
        ),
      );
      start = index;
    }
  return parts;
}

/** A group's name over its rows, in normal case, staying at the top. */
const groupLabelClass =
  "sticky top-0 z-1 flex min-h-9 items-center justify-between gap-2 px-2 pt-2 pb-1 text-11 font-semibold text-muted";

/** What the panel says instead of rows: loading, nothing found, a hint. */
const messageClass =
  "flex min-h-28 items-center justify-center gap-2 px-6 py-6 text-center text-12 text-pretty text-muted";

/** A row of the panel: the shared result row, dimmed while the next loads. */
const optionClass = gameResultRowClass(
  "[[data-loading]_&]:opacity-55 pointer-coarse:min-h-16",
);

function SpawndBadge({ lang }: { lang: UiLang }) {
  return (
    <span
      className="search-result-spawnd flex-none"
      aria-label={tri(
        lang,
        "Jogável no spawnd",
        "Playable on spawnd",
        "Jugable en spawnd",
      )}
    >
      <SpawndLogo compact />
      <span className="max-sm:sr-only">{uiText(lang).playable}</span>
    </span>
  );
}

function ResultList({
  dictionary: d,
  results,
  people,
  companies,
  status,
  query,
  activeIndex,
  onActiveIndex,
  listId,
  lang,
  mobile,
  onSelect,
  onNavigate,
  recent,
  recentLoading,
  recentError,
  onRetryRecent,
  onClearRecent,
}: {
  dictionary: Dictionary;
  results: GameSearchResult[];
  people: SearchPerson[];
  companies: SearchCompany[];
  status: "idle" | "loading" | "ready" | "error";
  query: string;
  activeIndex: number;
  onActiveIndex: (index: number) => void;
  listId: string;
  lang: UiLang;
  mobile: boolean;
  onSelect?: (game: GameSearchResult) => void;
  onNavigate?: () => void;
  recent: GameSearchResult[];
  recentLoading: boolean;
  recentError: boolean;
  onRetryRecent: () => void;
  onClearRecent: () => void | Promise<void>;
}) {
  const t = uiText(lang);
  // The label's fill is the surface under it, so rows scroll under it unseen.
  const label = cn(
    groupLabelClass,
    mobile ? "bg-canvas" : "bg-(--overlay-panel-sticky)",
  );
  if (
    status === "loading" &&
    !results.length &&
    !people.length &&
    !companies.length
  ) {
    return (
      <div className={messageClass} role="status">
        <LoaderCircle className="spin" size={17} aria-hidden />
        {d.search.loading}
      </div>
    );
  }
  if (status === "error")
    return (
      <div className={cn(messageClass, "text-danger")} role="alert">
        {d.search.error}
      </div>
    );
  // Recently viewed is fetched (view history, then IGDB) before the panel can
  // list anything, so an empty panel here means "still loading", not "empty".
  if (query.trim().length < 2 && recentLoading && !recent.length)
    return (
      <div className={messageClass}>
        <LoaderCircle className="spin" size={17} aria-hidden />
        {d.search.loading}
      </div>
    );
  if (query.trim().length < 2 && recentError && !recent.length)
    return (
      <div className="p-2">
        <LoadError
          lang={lang}
          what={tri(
            lang,
            "o histórico de jogos",
            "the game history",
            "el historial de juegos",
          )}
          onRetry={onRetryRecent}
        />
      </div>
    );
  if (query.trim().length < 2)
    return recent.length ? (
      <div>
        {recentError && (
          <div className="p-2">
            <LoadError
              lang={lang}
              what={tri(
                lang,
                "o histórico de jogos",
                "the game history",
                "el historial de juegos",
              )}
              onRetry={onRetryRecent}
            />
          </div>
        )}
        <div className={label}>
          <span className="inline-flex items-center gap-1.5">
            <Clock3 size={13} aria-hidden />
            {tri(
              lang,
              "Vistos recentemente",
              "Recently viewed",
              "Vistos recientemente",
            )}
          </span>
          <button
            type="button"
            data-ui
            className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-6 px-1.5 text-11 font-semibold text-muted transition-colors duration-(--motion-quick) hover:bg-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-bright pointer-coarse:min-h-9"
            onClick={() => void onClearRecent()}
          >
            <Trash2 size={12} aria-hidden />
            {t.clear}
          </button>
        </div>
        <div
          role="listbox"
          id={listId}
          aria-label={tri(
            lang,
            "Jogos recentes",
            "Recent games",
            "Juegos recientes",
          )}
          className="flex flex-col gap-0.5"
        >
          {recent.map((game, index) => (
            <Link
              prefetch={false}
              key={game.id}
              id={`${listId}-${index}`}
              role="option"
              data-ui
              aria-selected={activeIndex === index}
              onMouseEnter={() => onActiveIndex(index)}
              href={`/${lang}/game/${game.slug}`}
              className={optionClass}
              onClick={() => onSelect?.(game)}
            >
              <GameResult
                name={game.name}
                coverUrl={game.coverUrl}
                fallbackUrl={
                  (game as { fallbackCoverUrl?: string }).fallbackCoverUrl
                }
                details={readGameResultDetails(
                  game as unknown as Record<string, unknown>,
                )}
                lang={lang}
              />
              {game.spawndAvailable && <SpawndBadge lang={lang} />}
            </Link>
          ))}
        </div>
      </div>
    ) : (
      <div className={cn(messageClass, "flex-col")}>
        <Search size={18} aria-hidden className="text-dim" />
        {d.search.start}
      </div>
    );
  if (
    status === "ready" &&
    results.length === 0 &&
    people.length === 0 &&
    companies.length === 0
  )
    return (
      <div className={cn(messageClass, "flex-col")} role="status">
        <SearchX size={18} aria-hidden className="text-dim" />
        {d.search.empty}
      </div>
    );

  // One listbox for the whole panel, with a labelled group per section.
  // Separate listboxes could not carry a single active option between them,
  // which is what `aria-activedescendant` on the input has to point at.
  const peopleLabel = t.people;
  const companiesLabel = tri(lang, "Empresas", "Companies", "Empresas");
  const sections = searchSections(query, companies);
  const starts = sectionStarts(sections, {
    games: results.length,
    companies: companies.length,
    people: people.length,
  });
  // A section's label sits a step under the one above it, never over the top.
  const sectionLabel = (section: SearchSection) =>
    cn(label, sections.indexOf(section) > 0 && "mt-1");
  const blocks: Record<SearchSection, React.ReactNode> = {
    games: (
      <>
        {results.length > 0 && (
          <div className={sectionLabel("games")} aria-hidden="true">
            <span>{t.games}</span>
            {status === "loading" ? (
              <LoaderCircle className="spin" size={12} />
            ) : (
              <span className={tabCountClass()}>{results.length}</span>
            )}
          </div>
        )}
        <div
          role="group"
          aria-label={d.search.results}
          className="flex flex-col gap-0.5"
        >
          {results.map((game, offset) => {
            const index = starts.games + offset;
            return (
              <Link
                prefetch={false}
                key={game.id}
                id={`${listId}-${index}`}
                href={`/${lang}/game/${game.slug}`}
                role="option"
                data-ui
                aria-selected={activeIndex === index}
                aria-label={d.search.openGame.replace("{game}", game.name)}
                onMouseEnter={() => onActiveIndex(index)}
                className={optionClass}
                onClick={() => onSelect?.(game)}
              >
                <GameResult
                  name={game.name}
                  highlighted={highlightMatch(game.name, query)}
                  coverUrl={game.coverUrl}
                  fallbackUrl={
                    (game as { fallbackCoverUrl?: string }).fallbackCoverUrl
                  }
                  details={readGameResultDetails(
                    game as unknown as Record<string, unknown>,
                  )}
                  lang={lang}
                />
                {game.spawndAvailable && <SpawndBadge lang={lang} />}
              </Link>
            );
          })}
        </div>
      </>
    ),
    companies: companies.length > 0 && (
      <>
        <div className={sectionLabel("companies")} aria-hidden="true">
          <span>{companiesLabel}</span>
          <span className={tabCountClass()}>{companies.length}</span>
        </div>
        <div
          role="group"
          aria-label={companiesLabel}
          className="flex flex-col gap-0.5"
        >
          {companies.map((company, offset) => {
            const index = starts.companies + offset;
            return (
              <Link
                prefetch={false}
                key={company.id}
                id={`${listId}-${index}`}
                role="option"
                data-ui
                aria-selected={activeIndex === index}
                onMouseEnter={() => onActiveIndex(index)}
                href={`/${lang}/company/${company.slug}`}
                className={optionClass}
                onClick={onNavigate}
              >
                {/* The logo whole, on the plate its page gives it; the
                    raised step until that is known, as the search page. */}
                <span
                  className={cn(
                    "relative grid size-10 flex-none place-items-center overflow-hidden rounded-8 border border-edge text-muted",
                    company.logoGround === "light"
                      ? "bg-(--logo-plate)"
                      : company.logoGround === "dark"
                        ? "bg-(--logo-plate-dark)"
                        : "bg-raised",
                  )}
                >
                  {company.logoUrl ? (
                    <Image
                      src={company.logoUrl}
                      alt=""
                      fill
                      sizes="40px"
                      unoptimized
                      className="object-contain p-1"
                    />
                  ) : (
                    <Building2 size={17} aria-hidden />
                  )}
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <strong className="min-w-0 truncate text-13 font-semibold text-fg">
                    {highlightMatch(company.name, query)}
                  </strong>
                  <span className="min-w-0 truncate text-11 text-dim">
                    {[
                      company.foundedYear,
                      tri(
                        lang,
                        `${company.games} ${company.games === 1 ? "jogo" : "jogos"}`,
                        `${company.games} ${company.games === 1 ? "game" : "games"}`,
                        `${company.games} ${company.games === 1 ? "juego" : "juegos"}`,
                      ),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
              </Link>
            );
          })}
        </div>
      </>
    ),
    people: people.length > 0 && (
      <>
        <div className={sectionLabel("people")} aria-hidden="true">
          <span>{peopleLabel}</span>
          <span className={tabCountClass()}>{people.length}</span>
        </div>
        <div
          role="group"
          aria-label={peopleLabel}
          className="flex flex-col gap-0.5"
        >
          {people.map((person, offset) => {
            const index = starts.people + offset;
            return (
              <Link
                prefetch={false}
                key={person.id}
                id={`${listId}-${index}`}
                role="option"
                data-ui
                aria-selected={activeIndex === index}
                onMouseEnter={() => onActiveIndex(index)}
                href={`/${lang}/u/${person.username}`}
                className={optionClass}
                onClick={onNavigate}
              >
                <span className="relative grid size-10 flex-none place-items-center overflow-hidden rounded-full bg-inset text-13 font-semibold text-muted">
                  {person.avatarUrl ? (
                    <Image
                      src={getMediaUrl(person.avatarUrl)}
                      alt=""
                      fill
                      sizes="40px"
                      unoptimized
                      className="object-cover"
                    />
                  ) : (
                    avatarInitial(person)
                  )}
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <strong className="flex min-w-0 items-center gap-1.5 text-13 font-semibold text-fg">
                    <span className="min-w-0 truncate">
                      {person.displayName || `@${person.username}`}
                    </span>
                    {/* A mark, not the button: the whole row is one link
                          acting as a listbox option, and it closes on click. */}
                    {person.verified && <VerifiedNameMark />}
                  </strong>
                  <span className="min-w-0 truncate text-11 text-dim">
                    @{person.username}
                  </span>
                </span>
              </Link>
            );
          })}
        </div>
      </>
    ),
  };
  return (
    <div
      className="search-results"
      role="listbox"
      id={listId}
      aria-label={d.search.results}
      aria-busy={status === "loading" || undefined}
      data-loading={status === "loading" || undefined}
    >
      {sections.map((section) => (
        <Fragment key={section}>{blocks[section]}</Fragment>
      ))}
    </div>
  );
}

function SearchSurface({
  dictionary: d,
  mobile = false,
  lang,
  onSelect,
  cacheScope,
  signedIn,
}: {
  dictionary: Dictionary;
  mobile?: boolean;
  lang: UiLang;
  onSelect?: () => void;
  cacheScope: string;
  /**
   * Whether there is anybody to have a history. The recent list is the viewer's
   * own view log, so asking for it signed out earned a 401 on every page load
   * of the site, for every visitor who had not joined.
   */
  signedIn: boolean;
}) {
  const router = useRouter();
  const { query, setQuery, results, people, companies, status } =
    useGameSearch(cacheScope);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [expanded, setExpanded] = useState(mobile);
  const [recent, setRecent] = useState<GameSearchResult[]>([]);
  const [recentLoading, setRecentLoading] = useState(true);
  const [recentError, setRecentError] = useState(false);
  const [recentAttempt, setRecentAttempt] = useState(0);
  const optionCount = navigableOptions(
    lang,
    query,
    recent,
    results,
    companies,
    people,
  ).length;
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const settle = () => {
      if (active) setRecentLoading(false);
    };
    if (!signedIn) {
      settle();
      return;
    }
    void (async () => {
      // Recently viewed comes from the view history (record_content_view on the
      // game pages), so it's the same list everywhere and follows the account
      // across devices. RLS scopes the rows to the signed-in viewer already.
      const { data, error: historyError } = await answered(
        api.get<{ data: { game_igdb_id: number }[] }>("/history?limit=6"),
      );
      if (historyError) {
        if (active) {
          if (isReadAccessFailure(historyError)) setRecent([]);
          setRecentError(true);
          settle();
        }
        return;
      }
      const ids = (data ?? []).map((row) => row.game_igdb_id);
      if (!active) return;
      if (!ids.length) {
        setRecent([]);
        setRecentError(false);
        return settle();
      }
      try {
        const response = await fetch(`/api/igdb/search?ids=${ids.join(",")}`, {
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("history unavailable");
        const payload = (await response.json()) as {
          results?: GameSearchResult[];
        };
        if (!Array.isArray(payload.results))
          throw new Error("history unavailable");
        const byId = new Map(
          (payload.results ?? []).map((game) => [game.id, game]),
        );
        const ordered = ids
          .map((id) => byId.get(id))
          .filter((game): game is GameSearchResult => Boolean(game));
        if (!active) return;
        setRecent(ordered);
        setRecentError(false);
        settle();
      } catch (error) {
        // An abort means the surface went away; leave the spinner in place
        // rather than flashing "no history" on the way out.
        if ((error as Error).name !== "AbortError" && active) {
          setRecentError(true);
          settle();
        }
      }
    })();
    return () => {
      active = false;
      controller.abort();
    };
    // Signing in or out remounts the header, but naming it here means the list
    // is read the moment there is somebody to read it for.
  }, [signedIn, recentAttempt]);
  // Optimistic bump, opening the game records the real view server-side.
  const remember = useCallback((game: GameSearchResult) => {
    setRecent((current) =>
      [game, ...current.filter((item) => item.id !== game.id)].slice(0, 6),
    );
  }, []);
  const clearRecent = useCallback(async () => {
    // The builder is lazy: it only sends the request when something awaits it.
    // This was `void`ed, which discards it without ever executing, so the list
    // vanished from the screen and came back on the next open. Nothing failed
    // and nothing logged, because nothing had happened.
    const previous = recent;
    setRecent([]);
    setRecentLoading(false);
    const { error } = await answered(api.delete<{ data: unknown }>("/history"));
    // Put them back rather than leave the screen claiming a history was cleared
    // that is still there.
    if (error) setRecent(previous);
  }, [recent]);
  useEffect(() => {
    if (mobile) window.setTimeout(() => inputRef.current?.focus(), 80);
  }, [mobile]);
  useEffect(() => {
    if (mobile) return;
    function focusSearch(event: globalThis.KeyboardEvent) {
      const target = event.target as HTMLElement;
      if (
        event.key === "/" &&
        !target.closest("input, textarea, [contenteditable='true']")
      ) {
        event.preventDefault();
        setExpanded(true);
        inputRef.current?.focus();
      }
    }
    window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, [mobile]);
  useEffect(() => {
    if (mobile) return;
    function closeOutside(event: Event) {
      if (!containerRef.current?.contains(event.target as Node)) {
        setExpanded(false);
        setActiveIndex(-1);
      }
    }
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
    };
  }, [mobile]);

  // The option the arrows reached stays in view inside the panel; "nearest"
  // moves the list only as far as needed and never scrolls the page.
  useEffect(() => {
    if (activeIndex < 0) return;
    document
      .getElementById(`${listId}-${activeIndex}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, listId]);

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      // Walks games, companies and people as one sequence, so every row the
      // panel shows can be reached without a mouse.
      const options = navigableOptions(
        lang,
        query,
        recent,
        results,
        companies,
        people,
      );
      if (event.key === "ArrowDown" && options.length) {
        event.preventDefault();
        setActiveIndex((current) => (current + 1) % options.length);
      } else if (event.key === "ArrowUp" && options.length) {
        event.preventDefault();
        setActiveIndex((current) =>
          current <= 0 ? options.length - 1 : current - 1,
        );
      } else if (event.key === "Enter" && activeIndex >= 0) {
        event.preventDefault();
        const selected = options[activeIndex];
        if (!selected) return;
        // Only games belong in recently viewed, so the other kinds skip it.
        if (selected.game) remember(selected.game);
        router.push(selected.href);
        setExpanded(false);
        onSelect?.();
      } else if (event.key === "Enter" && query.trim().length >= 2) {
        event.preventDefault();
        router.push(`/${lang}/search?q=${encodeURIComponent(query.trim())}`);
        setExpanded(false);
        onSelect?.();
      } else if (event.key === "Escape" && !mobile) {
        setExpanded(false);
        inputRef.current?.blur();
      }
    },
    [
      activeIndex,
      companies,
      lang,
      mobile,
      onSelect,
      people,
      query,
      recent,
      remember,
      results,
      router,
    ],
  );

  const advancedHref = `/${lang}/search${query.trim() ? `?q=${encodeURIComponent(query.trim())}` : ""}`;
  const advancedLabel = tri(
    lang,
    "Abrir busca avançada",
    "Open advanced search",
    "Abrir búsqueda avanzada",
  );
  const closeAfterNavigation = () => {
    setExpanded(false);
    onSelect?.();
  };
  const list = (
    <ResultList
      dictionary={d}
      results={results}
      people={people}
      companies={companies}
      status={status}
      query={query}
      activeIndex={activeIndex}
      onActiveIndex={setActiveIndex}
      listId={listId}
      lang={lang}
      mobile={mobile}
      recent={recent}
      recentLoading={recentLoading}
      recentError={recentError}
      onRetryRecent={() => {
        setRecentLoading(true);
        setRecentAttempt((attempt) => attempt + 1);
      }}
      onClearRecent={clearRecent}
      onSelect={(game) => {
        remember(game);
        closeAfterNavigation();
      }}
      onNavigate={closeAfterNavigation}
    />
  );

  return (
    <div
      ref={containerRef}
      className={
        mobile ? "flex min-h-0 flex-1 flex-col" : "desktop-search-surface"
      }
    >
      <div
        className={cn(
          "flex items-center gap-2",
          mobile && "flex-none border-b border-line px-3 py-2.5",
        )}
      >
        <label
          className={cn(
            "flex min-w-0 flex-1 cursor-text items-center gap-2 rounded-10 border border-field bg-(--field-fill) pr-1 pl-3 text-muted transition-colors duration-(--motion-quick)",
            "hover:not-focus-within:border-field-hover focus-within:border-brand-bright",
            "has-[:focus-visible]:outline-solid has-[:focus-visible]:outline-1 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-brand-bright",
            mobile ? "h-12" : "h-10",
          )}
        >
          <Search size={mobile ? 18 : 16} aria-hidden className="flex-none" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => {
              setActiveIndex(-1);
              setQuery(event.target.value);
              setExpanded(true);
            }}
            onFocus={() => setExpanded(true)}
            onKeyDown={handleKeyDown}
            placeholder={d.search.placeholder}
            aria-label={d.search.label}
            role="combobox"
            aria-autocomplete="list"
            aria-controls={listId}
            aria-expanded={expanded}
            enterKeyHint="search"
            autoComplete="off"
            // Results can shrink while a row is active, so this points at an
            // option only while that option still exists. A dangling reference
            // makes a screen reader announce nothing at all.
            aria-activedescendant={
              activeIndex >= 0 && activeIndex < optionCount
                ? `${listId}-${activeIndex}`
                : undefined
            }
            className={cn(
              "h-full min-w-0 flex-1 border-0 bg-transparent text-fg outline-none placeholder:text-muted",
              // 16px on a phone, or iOS zooms the page into the field.
              mobile ? "text-16" : "text-13",
            )}
          />
          {query ? (
            <button
              type="button"
              data-ui
              onClick={() => {
                setActiveIndex(-1);
                setQuery("");
                inputRef.current?.focus();
              }}
              aria-label={d.search.clear}
              className="grid size-8 flex-none cursor-pointer place-items-center rounded-8 text-muted transition-colors duration-(--motion-quick) hover:bg-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-bright pointer-coarse:size-10"
            >
              <X size={16} aria-hidden />
            </button>
          ) : (
            !mobile && (
              <kbd className="mr-1 grid h-6 min-w-6 flex-none place-items-center rounded-6 border border-line bg-raised px-1.5 font-sans text-11 font-medium text-muted">
                /
              </kbd>
            )
          )}
        </label>
        {mobile && (
          <Dialog.Close
            data-ui
            aria-label={d.search.close}
            className="grid size-11 flex-none cursor-pointer place-items-center rounded-10 text-dim transition-colors duration-(--motion-quick) hover:bg-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-bright"
          >
            <X size={20} aria-hidden />
          </Dialog.Close>
        )}
      </div>
      {mobile ? (
        <>
          <div className="mobile-search-results min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-2">
            {list}
          </div>
          <Link
            data-ui
            href={advancedHref}
            onClick={closeAfterNavigation}
            className="flex min-h-13 flex-none items-center gap-2.5 border-t border-line px-4 text-13 font-semibold text-dim transition-colors duration-(--motion-quick) hover:bg-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-bright"
          >
            <SlidersHorizontal size={16} aria-hidden />
            <span className="min-w-0 flex-1 truncate">{advancedLabel}</span>
            <ChevronRight size={16} aria-hidden className="text-muted" />
          </Link>
        </>
      ) : (
        expanded && (
          <div className="desktop-search-dropdown absolute top-[calc(100%+8px)] left-0 z-2 flex max-h-[min(560px,calc(100dvh-88px))] w-full min-w-[min(460px,calc(100vw-32px))] flex-col overflow-hidden rounded-12 border border-control bg-(--overlay-panel) shadow-[0_20px_54px_var(--overlay-shadow)] transition-[opacity,translate] duration-(--motion-quick) ease-(--ease-out) starting:-translate-y-1 starting:opacity-0">
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1.5 pb-1.5 [scrollbar-width:thin]">
              {list}
            </div>
            <div className="flex flex-none items-center justify-between gap-3 border-t border-line px-1.5 py-1.5">
              <Link
                data-ui
                href={advancedHref}
                onClick={closeAfterNavigation}
                className="inline-flex min-h-8 items-center gap-2 rounded-8 px-2 text-12 font-semibold text-dim transition-colors duration-(--motion-quick) hover:bg-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-bright"
              >
                <SlidersHorizontal size={14} aria-hidden />
                {advancedLabel}
                <ChevronRight size={14} aria-hidden className="text-muted" />
              </Link>
              <span
                aria-hidden
                className="hidden items-center gap-1.5 pr-1.5 text-11 text-muted lg:inline-flex"
              >
                <kbd className={keyClass}>↑</kbd>
                <kbd className={keyClass}>↓</kbd>
                {tri(lang, "navegar", "move", "moverse")}
                <kbd className={cn(keyClass, "ml-1.5")}>Enter</kbd>
                {tri(lang, "abrir", "open", "abrir")}
                <kbd className={cn(keyClass, "ml-1.5")}>Esc</kbd>
                {tri(lang, "fechar", "close", "cerrar")}
              </span>
            </div>
          </div>
        )
      )}
    </div>
  );
}

/** A key named in the dropdown's footer. */
const keyClass =
  "grid h-5 min-w-5 place-items-center rounded-4 border border-line bg-raised px-1 font-sans text-10 font-medium text-dim";

export function DesktopGameSearch({
  dictionary,
  lang,
  cacheScope,
  signedIn,
}: {
  dictionary: Dictionary;
  lang: UiLang;
  cacheScope: string;
  signedIn: boolean;
}) {
  return (
    <SearchSurface
      dictionary={dictionary}
      lang={lang}
      cacheScope={cacheScope}
      signedIn={signedIn}
    />
  );
}

/**
 * The header search on a phone: a button that opens the search over the
 * whole screen, the field at its top beside the close button, recently
 * viewed or the results filling the rest, and the advanced search at its
 * foot. It was a sheet with a title and a line of description over a
 * boxed field; the field is what the sheet is for, so it comes first and
 * takes the keyboard at once.
 */
export function MobileGameSearch({
  dictionary: d,
  lang,
  cacheScope,
  signedIn,
}: {
  dictionary: Dictionary;
  lang: UiLang;
  cacheScope: string;
  signedIn: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <button
          className="mobile-search-trigger"
          aria-label={d.platform.openSearch}
        >
          <Search size={21} />
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay
          className={cn("search-modal-backdrop", rootVeilClass("search"))}
        />
        <Dialog.Content className="mobile-search-modal">
          <Dialog.Title className="sr-only">
            {d.search.mobileTitle}
          </Dialog.Title>
          <Dialog.Description className="sr-only">
            {d.search.mobileDescription}
          </Dialog.Description>
          <SearchSurface
            dictionary={d}
            lang={lang}
            cacheScope={cacheScope}
            signedIn={signedIn}
            mobile
            onSelect={() => setOpen(false)}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
