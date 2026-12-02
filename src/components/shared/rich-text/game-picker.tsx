"use client";

import { X } from "lucide-react";
import { useState } from "react";
import { buttonClass } from "@/components/ui/button";
import { LoadError } from "@/components/ui/load-error";
import { useCatalogSearch } from "@/features/catalog/use-catalog-search";
import {
  GameResultSkeleton,
  GameRowButton,
} from "@/features/catalog/components/game-result";
import {
  GamePickerBody,
  GamePickerNote,
  GamePickerSearch,
  useGamePickerKeys,
} from "@/features/catalog/components/game-picker-frame";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { slugTitle } from "@/shared/utils/slug-title";
import { useFocusWhenDrawn } from "./focus-when-drawn";
import type { PickedGame } from "./game-slugs";

/**
 * The catalogue search a game card or grid is filled from, inside a
 * popover: the same search and rows as the studio's game picker
 * (`useCatalogSearch`), in the shared result rows (`GameRowButton`) that
 * tell same-named games apart. A card takes the game tapped; a grid gathers games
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
  const {
    fieldRef: field,
    listRef,
    onFieldKeyDown,
    onListKeyDown,
  } = useGamePickerKeys();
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
      <GamePickerSearch
        value={query}
        onChange={setQuery}
        lang={lang}
        ref={field}
        onKeyDown={onFieldKeyDown}
        manualFocus
        placeholder={t.search}
        label={tri(lang, "Buscar jogos", "Search games", "Buscar juegos")}
        className="border-0 p-0 sm:p-0"
      />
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
      <GamePickerBody
        listRef={listRef}
        onKeyDown={onListKeyDown}
        busy={search.loading}
        className="-mx-1 max-h-80 min-h-24 flex-none px-1 pt-0 pb-0 sm:px-1 sm:pb-0"
      >
        {short ? (
          <GamePickerNote className="py-6">
            {tri(
              lang,
              "Digite pelo menos duas letras.",
              "Type at least two letters.",
              "Escribe al menos dos letras.",
            )}
          </GamePickerNote>
        ) : search.error ? (
          <div className="py-2">
            <LoadError lang={lang} onRetry={search.reload} />
          </div>
        ) : search.loading ? (
          <GameResultSkeleton rows={4} />
        ) : search.results.length === 0 ? (
          <GamePickerNote className="py-6" status>
            {tri(
              lang,
              "Nenhum jogo encontrado.",
              "No games found.",
              "No se encontraron juegos.",
            )}
          </GamePickerNote>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
            {search.results.map((game) => {
              const chosen = picked.some((one) => one.slug === game.slug);
              return (
                <li key={game.igdbId}>
                  <GameRowButton
                    name={game.name}
                    coverUrl={game.coverUrl}
                    fallbackUrl={game.fallbackUrl}
                    details={search.details.get(game.igdbId)}
                    lang={lang}
                    aria-pressed={multiple ? chosen : undefined}
                    onClick={() => toggle(game)}
                    className="aria-pressed:bg-brand-wash"
                    state={multiple ? (chosen ? "picked" : "pick") : "open"}
                    stateLabel={multiple ? undefined : t.insert}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </GamePickerBody>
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
