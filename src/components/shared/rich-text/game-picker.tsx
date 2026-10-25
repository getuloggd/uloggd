"use client";

import { Check, Search, X } from "lucide-react";
import Image from "next/image";
import { useRef, useState } from "react";
import { buttonClass } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/field";
import { useCatalogSearch } from "@/features/catalog/use-catalog-search";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { slugTitle } from "@/shared/utils/slug-title";
import { useFocusWhenDrawn } from "./focus-when-drawn";
import type { PickedGame } from "./game-slugs";

/**
 * The catalogue search a game card or grid is filled from, inside a
 * popover: the same search and rows as the studio's game picker
 * (`useCatalogSearch`). A card takes the game tapped; a grid gathers games
 * and inserts them together, keeping a favourite's crown.
 */
export function GamePicker({
  lang,
  multiple,
  initial = [],
  editing = false,
  onPick,
  onCancel,
}: {
  lang: UiLang;
  multiple: boolean;
  initial?: PickedGame[];
  /** Changing the games of a shortcode already there. */
  editing?: boolean;
  onPick: (games: PickedGame[]) => void;
  onCancel: () => void;
}) {
  const t = uiText(lang);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<PickedGame[]>(initial);
  const search = useCatalogSearch(query);
  const field = useRef<HTMLInputElement>(null);
  useFocusWhenDrawn(field);
  const short = query.trim().length < 2;

  function toggle(game: { slug: string; name: string }) {
    if (!multiple) {
      onPick([{ slug: game.slug, favorite: false, name: game.name }]);
      return;
    }
    setPicked((current) =>
      current.some((one) => one.slug === game.slug)
        ? current.filter((one) => one.slug !== game.slug)
        : [...current, { slug: game.slug, favorite: false, name: game.name }],
    );
  }

  return (
    <div className="grid gap-2.5">
      <label className="relative flex items-center">
        <Search
          size={15}
          aria-hidden
          className="pointer-events-none absolute left-3 text-muted"
        />
        <input
          type="search"
          className={fieldClass({ size: "md", className: "pl-9" })}
          value={query}
          ref={field}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t.search}
          aria-label={tri(
            lang,
            "Buscar jogos",
            "Search games",
            "Buscar juegos",
          )}
        />
      </label>
      {/* A card being changed: the game it holds now, which the search
          below would otherwise not show (a card takes the game tapped). */}
      {!multiple && editing && initial[0] && (
        <p className="min-w-0 truncate text-12 text-muted">
          {tri(lang, "Agora: ", "Now: ", "Ahora: ")}
          <span className="text-fg">
            {initial[0].name ?? slugTitle(initial[0].slug)}
          </span>
        </p>
      )}
      {multiple && picked.length > 0 && (
        <ul
          className="flex flex-wrap gap-1.5"
          aria-label={tri(lang, "Escolhidos", "Picked", "Elegidos")}
        >
          {picked.map((game) => (
            <li
              key={game.slug}
              className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-6 border border-line bg-inset py-0.5 pr-0.5 pl-2 text-11 text-fg"
            >
              <span className="min-w-0 truncate">
                {game.name ?? slugTitle(game.slug)}
              </span>
              <button
                type="button"
                data-ui
                aria-label={tri(
                  lang,
                  `Tirar ${game.name ?? slugTitle(game.slug)}`,
                  `Take out ${game.name ?? slugTitle(game.slug)}`,
                  `Quitar ${game.name ?? slugTitle(game.slug)}`,
                )}
                className="grid size-6 flex-none cursor-pointer place-items-center rounded-5 text-muted hover:bg-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-bright"
                onClick={() =>
                  setPicked((current) =>
                    current.filter((one) => one.slug !== game.slug),
                  )
                }
              >
                <X size={12} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div
        className="-mx-1 max-h-72 min-h-24 overflow-y-auto overscroll-contain px-1"
        aria-busy={search.loading || undefined}
      >
        {short ? (
          <p className="py-6 text-center text-12 text-muted">
            {tri(
              lang,
              "Digite pelo menos duas letras.",
              "Type at least two letters.",
              "Escribe al menos dos letras.",
            )}
          </p>
        ) : search.error ? (
          <p className="py-6 text-center text-12 text-muted">
            {t.couldNotLoad}{" "}
            <button
              type="button"
              data-ui
              onClick={search.reload}
              className="cursor-pointer font-semibold text-brand-bright underline"
            >
              {t.tryAgain}
            </button>
          </p>
        ) : search.loading ? (
          <ul className="flex flex-col gap-1" aria-hidden>
            {Array.from({ length: 4 }, (_, index) => (
              <li key={index} className="flex items-center gap-3 p-1.5">
                <span className="skeleton-block h-13 w-10 rounded-5" />
                <span className="skeleton-block h-3.5 w-40" />
              </li>
            ))}
          </ul>
        ) : search.results.length === 0 ? (
          <p className="py-6 text-center text-12 text-muted">
            {tri(
              lang,
              "Nenhum jogo encontrado.",
              "No games found.",
              "No se encontraron juegos.",
            )}
          </p>
        ) : (
          <ul className="flex flex-col gap-1">
            {search.results.map((game) => {
              const chosen = picked.some((one) => one.slug === game.slug);
              return (
                <li key={game.igdbId}>
                  <button
                    type="button"
                    data-ui
                    aria-pressed={multiple ? chosen : undefined}
                    onClick={() => toggle(game)}
                    className="flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-9 p-1.5 text-left transition-colors duration-(--motion-quick) hover:bg-hover focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-bright aria-pressed:bg-brand-wash"
                  >
                    {game.coverUrl ? (
                      <Image
                        src={game.coverUrl}
                        alt=""
                        width={40}
                        height={53}
                        unoptimized
                        className="h-13 w-10 flex-none rounded-5 object-cover"
                      />
                    ) : (
                      <span className="h-13 w-10 flex-none rounded-5 bg-raised" />
                    )}
                    <span className="min-w-0 flex-1 truncate text-13 text-fg">
                      {game.name}
                    </span>
                    {chosen && (
                      <Check
                        size={16}
                        aria-hidden
                        className="mr-1 flex-none text-brand-bright"
                      />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          data-ui
          className={buttonClass({ tone: "quiet", size: "sm" })}
          onClick={onCancel}
        >
          {t.cancel}
        </button>
        {multiple && (
          <button
            type="button"
            data-ui
            disabled={picked.length === 0}
            className={buttonClass({ tone: "primary", size: "sm" })}
            onClick={() => onPick(picked)}
          >
            {editing ? t.apply : t.insert}
          </button>
        )}
      </div>
    </div>
  );
}
