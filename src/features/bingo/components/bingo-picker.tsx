"use client";

import { Check, LoaderCircle, Plus, Search } from "lucide-react";
import Image from "next/image";
import { useState } from "react";
import * as Dialog from "@/components/ui/dialog";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogFooterBarClass,
} from "@/components/ui/dialog-skin";
import { eyebrowClass } from "@/components/ui/eyebrow";
import { fieldClass } from "@/components/ui/field";
import { LoadError } from "@/components/ui/load-error";
import { EditorDialogHeader } from "@/components/shared/editor-dialog";
import { editorDialogClass } from "@/components/shared/editor-dialog-class";
import { useCatalogSearch } from "@/features/catalog/use-catalog-search";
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
        <button
          type="button"
          data-ui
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
          className={cn(
            "flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-9 p-1.5 text-left",
            "transition-colors duration-(--motion-quick) hover:not-disabled:bg-hover",
            "focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-bright",
            "disabled:cursor-default",
          )}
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
          <span
            className={cn(
              "min-w-0 flex-1 truncate text-13 text-fg",
              there && "text-dim",
            )}
          >
            {game.name}
          </span>
          {there ? (
            <span className="mr-1 inline-flex flex-none items-center gap-1 text-11 font-semibold text-success">
              <Check size={14} aria-hidden />
              {tri(lang, "Na cartela", "On the card", "En el cartón")}
            </span>
          ) : (
            <Plus
              size={16}
              aria-hidden
              className="mr-1.5 flex-none text-muted"
            />
          )}
        </button>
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
          className={editorDialogClass({ size: "md" })}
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
          <div className="flex-none px-5 pt-4 pb-2">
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
                onChange={(event) => setQuery(event.target.value)}
                placeholder={tri(
                  lang,
                  "Buscar jogos",
                  "Search games",
                  "Buscar juegos",
                )}
                aria-label={tri(
                  lang,
                  "Buscar jogos para a cartela",
                  "Search games for the card",
                  "Buscar juegos para el cartón",
                )}
                maxLength={80}
                enterKeyHint="search"
                autoFocus
              />
            </label>
            {many && full && (
              <p className="m-0 mt-2 text-12 text-dim" role="status">
                {tri(
                  lang,
                  "A cartela está cheia: 24 jogos.",
                  "The card is full: 24 games.",
                  "El cartón está lleno: 24 juegos.",
                )}
              </p>
            )}
          </div>
          {/* A height of its own, so the sheet does not jump as the
              library and the search come in. */}
          <div
            className="h-[min(26rem,55dvh)] min-h-0 flex-none overflow-y-auto overscroll-contain px-3.5 pb-4"
            aria-busy={
              loadingLibrary || (!short && search.loading) || undefined
            }
          >
            {library.error != null && (
              <div className="px-1.5 py-2">
                <LoadError lang={lang} onRetry={library.reload} />
              </div>
            )}
            {loadingLibrary ? (
              <ul className="m-0 flex list-none flex-col gap-1 p-0" aria-hidden>
                {Array.from({ length: 5 }, (_, index) => (
                  <li key={index} className="flex items-center gap-3 p-1.5">
                    <span className="skeleton-block h-13 w-10 rounded-5" />
                    <span className="skeleton-block h-3.5 w-40" />
                  </li>
                ))}
              </ul>
            ) : (
              mine.length > 0 && (
                <ul className="m-0 flex list-none flex-col gap-1 p-0">
                  {mine.map((game) => row(game, "library"))}
                </ul>
              )
            )}
            {catalog.length > 0 && (
              <>
                <div className={cn(eyebrowClass, "mx-1.5 mt-3 mb-1")}>
                  {tri(lang, "Do catálogo", "From the catalog", "Del catálogo")}
                </div>
                <ul className="m-0 flex list-none flex-col gap-1 p-0">
                  {catalog.map((game) => row(game, "catalog"))}
                </ul>
              </>
            )}
            {!short && search.loading && (
              <p className="m-0 flex items-center gap-2 px-1.5 py-3 text-12 text-muted">
                <LoaderCircle className="spin" size={13} aria-hidden />
                {t.searching}
              </p>
            )}
            {!short && search.error && (
              <div className="px-1.5 py-2">
                <LoadError lang={lang} onRetry={search.reload} />
              </div>
            )}
            {!loadingLibrary &&
              library.error == null &&
              !mine.length &&
              !catalog.length &&
              (short || (!search.loading && !search.error)) && (
                <p className="m-0 py-8 text-center text-12 text-muted">
                  {short
                    ? tri(
                        lang,
                        "Digite para buscar em todo o catálogo.",
                        "Type to search the whole catalog.",
                        "Escribe para buscar en todo el catálogo.",
                      )
                    : tri(
                        lang,
                        "Nenhum jogo encontrado.",
                        "No game found.",
                        "Ningún juego encontrado.",
                      )}
                </p>
              )}
          </div>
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
