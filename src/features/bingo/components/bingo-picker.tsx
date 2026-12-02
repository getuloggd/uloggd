"use client";

import { Search, SearchX } from "lucide-react";
import { useState } from "react";
import * as Dialog from "@/components/ui/dialog";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogFooterBarClass,
} from "@/components/ui/dialog-skin";
import { LoadError } from "@/components/ui/load-error";
import { EditorDialogHeader } from "@/components/shared/editor-dialog";
import { editorDialogClass } from "@/components/shared/editor-dialog-class";
import { useCatalogSearch } from "@/features/catalog/use-catalog-search";
import { readGameResultDetails } from "@/features/catalog/game-result-details";
import {
  GameResultSkeleton,
  GameRowButton,
} from "@/features/catalog/components/game-result";
import {
  GamePickerBody,
  GamePickerNote,
  GamePickerSearch,
  GamePickerSection,
  gamePickerHeightClass,
  useGamePickerKeys,
} from "@/features/catalog/components/game-picker-frame";
import type { LibraryGame } from "@/features/library/server/library-pool";
import { BINGO_GAMES } from "@/features/lists/lists-types";
import { cellPlaceLabel } from "@/features/bingo/components/bingo-board";
import { useApi } from "@/shared/hooks/use-api";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/** A game chosen for the card, from the library or the catalogue. */
export type BingoPick = {
  igdbId: number;
  slug: string;
  name: string;
  coverUrl: string;
  fallbackUrl: string;
};

/**
 * Chooses games for a bingo card: any game at all, since a card has no
 * library rule. Opening it reads the editor's own library once and filters
 * it as they type, and typing two letters or more also searches the whole
 * catalogue, as adding to a collection does (`ListAddGame`), in the dialog
 * skin's editor (`editorDialogClass`).
 *
 * Opened from an empty cell (`cell`), the game chosen goes into that cell
 * and the dialog closes. Opened from "Adicionar jogos" (`cell` null), each
 * game goes into the first free cell and the dialog stays open for the
 * next, until the card is full. A game already on the card says so and
 * cannot be chosen again.
 */
export function BingoPicker({
  open,
  onOpenChange,
  cell,
  onCard,
  count,
  onPick,
  lang,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cell: number | null;
  /** The games on the card, by igdb id, those being added included. */
  onCard: ReadonlySet<number>;
  /** How many games the card holds. */
  count: number;
  onPick: (game: BingoPick) => void;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const [query, setQuery] = useState("");
  const library = useApi<{ data: LibraryGame[] }>(
    open ? "/library/pool" : null,
  );
  const search = useCatalogSearch(query, open);
  const { fieldRef, listRef, onFieldKeyDown, onListKeyDown } =
    useGamePickerKeys();
  const term = query.trim().toLocaleLowerCase();
  const short = term.length < 2;
  const owned = library.payload?.data ?? [];
  const known = new Set(owned.map((game) => game.igdbId));
  const mine = term
    ? owned.filter((game) => game.name.toLocaleLowerCase().includes(term))
    : owned;
  const catalog = short
    ? []
    : search.results.filter((game) => !known.has(game.igdbId));
  const full = count >= BINGO_GAMES;
  const many = cell === null;

  function row(game: BingoPick, from: "library" | "catalog") {
    const there = onCard.has(game.igdbId);
    return (
      <li key={`${from}-${game.igdbId}`}>
        <GameRowButton
          data-from={from}
          name={game.name}
          coverUrl={game.coverUrl}
          fallbackUrl={game.fallbackUrl}
          details={
            from === "catalog"
              ? search.details.get(game.igdbId)
              : readGameResultDetails(game)
          }
          lang={lang}
          disabled={there || (many && full)}
          onClick={() => onPick(game)}
          aria-label={
            there
              ? tri(
                  lang,
                  `${game.name}, já na cartela`,
                  `${game.name}, already on the card`,
                  `${game.name}, ya en el cartón`,
                )
              : tri(
                  lang,
                  `Adicionar ${game.name}`,
                  `Add ${game.name}`,
                  `Añadir ${game.name}`,
                )
          }
          state={there ? "added" : "add"}
          stateLabel={
            there
              ? tri(lang, "Na cartela", "On the card", "En el cartón")
              : undefined
          }
        />
      </li>
    );
  }

  const loadingLibrary = library.loading && !library.payload;
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) setQuery("");
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={dialogBackdropClass()} />
        <Dialog.Content
          className={cn(
            editorDialogClass({ size: "md" }),
            gamePickerHeightClass,
          )}
          aria-describedby={undefined}
          data-bingo-picker
        >
          <EditorDialogHeader
            kicker={
              cell === null
                ? `${count}/${BINGO_GAMES}`
                : `Bingo · ${cellPlaceLabel(cell, lang)}`
            }
            title={
              many
                ? tri(lang, "Adicionar jogos", "Add games", "Añadir juegos")
                : tri(lang, "Adicionar jogo", "Add a game", "Añadir juego")
            }
            closeLabel={t.close}
          />
          <GamePickerSearch
            value={query}
            onChange={setQuery}
            lang={lang}
            ref={fieldRef}
            onKeyDown={onFieldKeyDown}
            label={tri(
              lang,
              "Buscar jogos para a cartela",
              "Search games for the card",
              "Buscar juegos para el cartón",
            )}
            placeholder={tri(
              lang,
              "Buscar na biblioteca e no catálogo",
              "Search your library and the catalog",
              "Buscar en la biblioteca y el catálogo",
            )}
          >
            {many && full && (
              <p className="m-0 text-12 text-dim" role="status">
                {tri(
                  lang,
                  "A cartela está cheia: 24 jogos.",
                  "The card is full: 24 games.",
                  "El cartón está lleno: 24 juegos.",
                )}
              </p>
            )}
          </GamePickerSearch>
          <GamePickerBody
            listRef={listRef}
            onKeyDown={onListKeyDown}
            busy={loadingLibrary || (!short && search.loading)}
          >
            {library.error != null && (
              <div className="px-2 py-2">
                <LoadError lang={lang} onRetry={library.reload} />
              </div>
            )}
            {loadingLibrary ? (
              <GameResultSkeleton rows={5} />
            ) : (
              mine.length > 0 && (
                <GamePickerSection
                  label={tri(
                    lang,
                    "Na sua biblioteca",
                    "In your library",
                    "En tu biblioteca",
                  )}
                  count={mine.length}
                >
                  {mine.map((game) => row(game, "library"))}
                </GamePickerSection>
              )
            )}
            {catalog.length > 0 && (
              <GamePickerSection
                label={tri(
                  lang,
                  "Do catálogo",
                  "From the catalog",
                  "Del catálogo",
                )}
                count={catalog.length}
              >
                {catalog.map((game) => row(game, "catalog"))}
              </GamePickerSection>
            )}
            {!short && search.loading && !catalog.length && (
              <GameResultSkeleton rows={3} />
            )}
            {!short && search.error && (
              <div className="px-2 py-2">
                <LoadError lang={lang} onRetry={search.reload} />
              </div>
            )}
            {!loadingLibrary &&
              library.error == null &&
              !mine.length &&
              !catalog.length &&
              (short || (!search.loading && !search.error)) &&
              (short ? (
                <GamePickerNote icon={<Search size={18} />}>
                  {tri(
                    lang,
                    "Digite para buscar em todo o catálogo.",
                    "Type to search the whole catalog.",
                    "Escribe para buscar en todo el catálogo.",
                  )}
                </GamePickerNote>
              ) : (
                <GamePickerNote icon={<SearchX size={18} />} status>
                  {tri(
                    lang,
                    "Nenhum jogo encontrado.",
                    "No game found.",
                    "Ningún juego encontrado.",
                  )}
                </GamePickerNote>
              ))}
          </GamePickerBody>
          {many && (
            <footer className={dialogFooterBarClass}>
              <Dialog.Close
                type="button"
                className={dialogActionClass({ tone: "primary" })}
                data-ui
              >
                {tri(lang, "Concluído", "Done", "Hecho")}
              </Dialog.Close>
            </footer>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
