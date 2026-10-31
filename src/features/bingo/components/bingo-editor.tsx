"use client";

import { Check, LoaderCircle, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { buttonClass } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import {
  bingoCardClass,
  bingoCellClass,
  bingoEditorActionsClass,
  bingoEditorBarClass,
  bingoEditorHintClass,
  bingoGridClass,
} from "@/features/bingo/bingo-classes";
import {
  bingoCellOf,
  bingoGameCount,
  firstFreeCell,
  isGameCell,
  moveBingoCell,
  placeBingoGame,
  type BingoCells,
  type BingoGame,
} from "@/features/bingo/bingo-lines";
import {
  BingoCover,
  BingoFreeCell,
  cellPlaceLabel,
} from "@/features/bingo/components/bingo-board";
import {
  BingoPicker,
  type BingoPick,
} from "@/features/bingo/components/bingo-picker";
import { queueListSave } from "@/features/lists/list-saves";
import {
  BINGO_CELLS,
  BINGO_FREE_CELL,
  BINGO_GAMES,
} from "@/features/lists/lists-types";
import { SafeImage } from "@/features/media/components/safe-image";
import { api, ApiError, settle } from "@/shared/api/api-client";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { edgeScrollDelta } from "@/shared/utils/edge-scroll";
import { cn } from "@/shared/utils/utils";

type Drag = { from: number; over: number | null; x: number; y: number };

/** The sticky site header, which a point sampled under it would hit. */
function headerBottom() {
  const header = document.querySelector<HTMLElement>(".content-header");
  return header ? header.getBoundingClientRect().bottom : 0;
}

/** The cell under a point, if it can hold a game. */
function cellAt(x: number, y: number) {
  const target = document
    .elementFromPoint(x, Math.max(y, headerBottom() + 6))
    ?.closest<HTMLElement>("[data-bingo-cell]");
  const cell = target ? Number(target.dataset.bingoCell) : Number.NaN;
  return isGameCell(cell) ? cell : null;
}

/**
 * What the bar over the card says a press does now. On a full card there is
 * no empty square to press and "Adicionar jogos" is off, so it says the
 * card is full and what is left to do: the owner moves or removes a game, a
 * collaborator removes one they added, or learns that none is theirs. The
 * bar keeps its lines whatever this says (`bingoEditorHintClass`).
 */
export function bingoEditorHint({
  chosenName,
  isOwner,
  full,
  ownGames,
  lang,
}: {
  /** The game chosen, when one is. */
  chosenName: string | null;
  isOwner: boolean;
  /** All 24 cells hold a game. */
  full: boolean;
  /** The reader added at least one of the games on the card. */
  ownGames: boolean;
  lang: UiLang;
}) {
  if (chosenName !== null)
    return isOwner
      ? tri(
          lang,
          `Toque em outra casa para mover ${chosenName}.`,
          `Tap another square to move ${chosenName}.`,
          `Toca otra casilla para mover ${chosenName}.`,
        )
      : tri(
          lang,
          `${chosenName} selecionado.`,
          `${chosenName} selected.`,
          `${chosenName} seleccionado.`,
        );
  if (full)
    return isOwner
      ? tri(
          lang,
          "A cartela está cheia. Toque num jogo para trocá-lo de lugar ou removê-lo.",
          "The card is full. Tap a game to move or remove it.",
          "El cartón está lleno. Toca un juego para cambiarlo de lugar o quitarlo.",
        )
      : ownGames
        ? tri(
            lang,
            "A cartela está cheia. Toque num jogo seu para removê-lo.",
            "The card is full. Tap one of yours to remove it.",
            "El cartón está lleno. Toca uno tuyo para quitarlo.",
          )
        : tri(
            lang,
            "A cartela está cheia, e nenhum dos jogos nela é seu.",
            "The card is full, and none of its games are yours.",
            "El cartón está lleno y ninguno de sus juegos es tuyo.",
          );
  return isOwner
    ? tri(
        lang,
        "Toque numa casa vazia para adicionar um jogo, ou num jogo para trocá-lo de lugar.",
        "Tap an empty square to add a game, or a game to move it.",
        "Toca una casilla vacía para añadir un juego, o un juego para cambiarlo de lugar.",
      )
    : tri(
        lang,
        "Toque numa casa vazia para adicionar um jogo, ou num jogo seu para removê-lo.",
        "Tap an empty square to add a game, or one of yours to remove it.",
        "Toca una casilla vacía para añadir un juego, o uno tuyo para quitarlo.",
      );
}

/**
 * A bingo card being made, for its owner and the people they invited: the
 * card as readers see it, with every empty cell a way to add a game and
 * every game a way to change it. Each change is written at once, queued
 * behind the list's other writes (`queueListSave`), so the board and the
 * page read after leaving wait for it, and shown before the answer comes
 * back; a refusal puts the card back and says why in the bar.
 *
 * - An empty cell opens the picker for that cell; "Adicionar jogos", under
 *   the card, opens it to fill the first free cells one after another.
 * - A game is chosen by pressing it (`aria-pressed`), and pressed again or
 *   Esc lets it go. Chosen, it can be removed from under the card, by the
 *   owner or by whoever added it.
 * - Only the owner moves games, as only the owner orders a collection: with
 *   a game chosen, pressing another cell moves it there, or swaps the two
 *   (`place_bingo_cell`). A mouse or a pen can drag it there instead. A
 *   finger does not drag: over a card that is most of a phone's screen a
 *   drag would fight the page's scroll, so a finger moves a game by
 *   pressing it and then its new cell, which is also the keyboard's way.
 *
 * `[data-bingo-cell]` is the specs' hook and the drag's target; no
 * stylesheet names it.
 */
export function BingoEditor({
  listId,
  cells,
  onCells,
  writing,
  onWriting,
  isOwner,
  lang,
}: {
  listId: string;
  cells: BingoCells;
  /** Changes the card on screen. */
  onCells: (update: (cells: BingoCells) => BingoCells) => void;
  /** Writes of this card on their way, from this tab. */
  writing: number;
  /** Told when a write leaves (1) and when it has settled (-1). */
  onWriting: (change: 1 | -1) => void;
  isOwner: boolean;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const router = useRouter();
  const [selected, setSelected] = useState<number | null>(null);
  const [picker, setPicker] = useState<{ open: boolean; cell: number | null }>({
    open: false,
    cell: null,
  });
  const [error, setError] = useState<string | null>(null);
  const [savedOnce, setSavedOnce] = useState(false);
  const [drag, setDrag] = useState<Drag | null>(null);

  const root = useRef<HTMLDivElement>(null);
  const latest = useRef(cells);
  const press = useRef<{ cell: number; x: number; y: number; id: number }>(
    null,
  );
  const dragging = useRef<Drag | null>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const frame = useRef(0);
  const edge = useRef({ since: 0, frame: 0 });
  const swallowClick = useRef(false);
  const placeholders = useRef(0);
  useEffect(() => {
    latest.current = cells;
  }, [cells]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  // Leaving while a write is out would lose it with the tab.
  useEffect(() => {
    if (!writing) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [writing]);

  const count = bingoGameCount(cells);
  const full = count >= BINGO_GAMES;
  const chosenGame = selected === null ? null : (cells[selected] ?? null);
  const chosen = chosenGame && !chosenGame.pending ? selected : null;
  const onCard = new Set(cells.flatMap((game) => (game ? [game.igdbId] : [])));

  /** One write, queued behind the list's others; its answer as a value. */
  async function write<T>(request: () => Promise<{ data: T }>) {
    onWriting(1);
    setError(null);
    const result = await settle(queueListSave(listId, request));
    onWriting(-1);
    if (!result.error) setSavedOnce(true);
    return result;
  }

  async function add(game: BingoPick, cell: number | null) {
    placeholders.current += 1;
    const placeholder: BingoGame = {
      igdbId: game.igdbId,
      slug: game.slug,
      name: game.name,
      coverUrl: game.coverUrl,
      fallbackUrl: game.fallbackUrl,
      itemId: `pending:${placeholders.current}`,
      mine: true,
      pending: true,
    };
    onCells((current) => {
      const target = cell ?? firstFreeCell(current);
      return target === null || current[target]
        ? current
        : placeBingoGame(current, target, placeholder);
    });
    const result = await write(() =>
      api.post<{ data: { id: string; cell: number | null } | null }>(
        `/lists/${listId}/items`,
        {
          igdb_id: game.igdbId,
          game_slug: game.slug,
          ...(cell === null ? {} : { cell }),
        },
      ),
    );
    const row = result.data;
    // Somebody else's game in the cell the database chose: the card on
    // screen is behind, so the page is asked for again.
    const behind =
      row &&
      isGameCell(row.cell) &&
      ![undefined, null, placeholder.itemId, row.id].includes(
        latest.current[row.cell]?.itemId,
      );
    onCells((current) => {
      const without = current.map((one) =>
        one?.itemId === placeholder.itemId ? null : one,
      );
      if (!row || !isGameCell(row.cell) || bingoCellOf(without, row.id) >= 0)
        return without;
      if (without[row.cell]) return without;
      return placeBingoGame(without, row.cell, {
        ...placeholder,
        itemId: row.id,
        pending: false,
      });
    });
    if (behind) router.refresh();
    if (!result.error) return;
    const reason =
      result.error instanceof ApiError ? result.error.extra.reason : null;
    setError(
      reason === "card_full"
        ? tri(
            lang,
            "A cartela já tem 24 jogos.",
            "The card already holds 24 games.",
            "El cartón ya tiene 24 juegos.",
          )
        : reason === "cell_taken"
          ? tri(
              lang,
              "Alguém pôs um jogo nessa casa antes. A cartela foi atualizada.",
              "Someone put a game in that square first. The card was updated.",
              "Alguien puso un juego en esa casilla antes. El cartón se actualizó.",
            )
          : tri(
              lang,
              `Não foi possível adicionar ${game.name}.`,
              `Could not add ${game.name}.`,
              `No se pudo añadir ${game.name}.`,
            ),
    );
    if (reason === "card_full" || reason === "cell_taken") router.refresh();
  }

  async function remove(cell: number) {
    const game = cells[cell];
    setSelected(null);
    if (!game || game.pending) return;
    onCells((current) =>
      current.map((one) => (one?.itemId === game.itemId ? null : one)),
    );
    const result = await write(() =>
      api.delete<{ data: unknown }>(`/lists/${listId}/items/${game.itemId}`),
    );
    if (!result.error) return;
    // The game goes back to its cell, unless another took it meanwhile: the
    // screen then cannot say where the game is, and the server's card can.
    if (latest.current[cell]) router.refresh();
    onCells((current) =>
      current[cell] ? current : placeBingoGame(current, cell, game),
    );
    setError(
      tri(
        lang,
        `Não foi possível remover ${game.name}.`,
        `Could not remove ${game.name}.`,
        `No se pudo quitar ${game.name}.`,
      ),
    );
  }

  async function move(from: number, to: number) {
    const game = cells[from];
    setSelected(null);
    if (!isOwner || !game || game.pending || !isGameCell(to) || from === to)
      return;
    if (cells[to]?.pending) return;
    onCells((current) => moveBingoCell(current, from, to));
    const result = await write(() =>
      api.patch<{ data: unknown }>(`/lists/${listId}/items/${game.itemId}`, {
        cell: to,
      }),
    );
    if (!result.error) return;
    // As in `remove`: back where it was, or the server's card when it has
    // been moved again meanwhile.
    if (latest.current[to]?.itemId !== game.itemId) router.refresh();
    onCells((current) =>
      current[to]?.itemId === game.itemId
        ? moveBingoCell(current, to, from)
        : current,
    );
    setError(
      tri(
        lang,
        `Não foi possível mover ${game.name}.`,
        `Could not move ${game.name}.`,
        `No se pudo mover ${game.name}.`,
      ),
    );
  }

  /** A cell pressed: chosen, let go, moved onto, or filled. */
  function pressCell(cell: number) {
    if (swallowClick.current) return;
    const game = cells[cell];
    if (chosen !== null) {
      if (cell === chosen) return setSelected(null);
      if (isOwner) return void move(chosen, cell);
      setSelected(null);
    }
    if (!game) return setPicker({ open: true, cell });
    if (!game.pending && (isOwner || game.mine)) setSelected(cell);
  }

  // ── Dragging, for the owner with a mouse or a pen ──────────────────────
  function startPress(event: PointerEvent, cell: number) {
    if (!isOwner || event.pointerType === "touch" || event.button !== 0) return;
    press.current = {
      cell,
      x: event.clientX,
      y: event.clientY,
      id: event.pointerId,
    };
  }

  function track(x: number, y: number) {
    const from = dragging.current?.from ?? press.current?.cell;
    if (from === undefined) return;
    const next = { from, over: cellAt(x, y), x, y };
    dragging.current = next;
    setDrag(next);
  }

  function autoScroll(now: number) {
    if (!dragging.current) {
      frame.current = 0;
      edge.current = { since: 0, frame: 0 };
      return;
    }
    const { x, y } = pointer.current;
    const elapsed = now - (edge.current.frame || now);
    edge.current.frame = now;
    const delta = edgeScrollDelta({
      y,
      top: headerBottom(),
      bottom: window.innerHeight,
      heldMs: edge.current.since ? now - edge.current.since : 0,
      elapsedMs: elapsed || 16,
    });
    if (delta) {
      edge.current.since ||= now;
      window.scrollBy(0, delta);
      track(x, y);
    } else edge.current.since = 0;
    frame.current = requestAnimationFrame(autoScroll);
  }

  function onPointerMove(event: PointerEvent) {
    const start = press.current;
    if (!start || start.id !== event.pointerId) return;
    const { clientX: x, clientY: y } = event;
    if (!dragging.current) {
      if (Math.hypot(x - start.x, y - start.y) < 6) return;
      root.current?.setPointerCapture(event.pointerId);
      setSelected(null);
    }
    pointer.current = { x, y };
    track(x, y);
    if (!frame.current) frame.current = requestAnimationFrame(autoScroll);
  }

  function finish(drop: boolean) {
    const current = dragging.current;
    press.current = null;
    if (!current) return;
    dragging.current = null;
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    setDrag(null);
    // The click that ends a drag is not a press of the cell under it.
    swallowClick.current = true;
    window.setTimeout(() => {
      swallowClick.current = false;
    }, 0);
    if (drop && current.over !== null && current.over !== current.from)
      void move(current.from, current.over);
  }

  const dragged = drag ? cells[drag.from] : null;
  const hint =
    error ||
    bingoEditorHint({
      chosenName: chosenGame && chosen !== null ? chosenGame.name : null,
      isOwner,
      full,
      ownGames: cells.some((game) => game?.mine),
      lang,
    });

  return (
    <div
      ref={root}
      data-bingo-editor
      data-dragging={drag ? "" : undefined}
      onPointerMove={onPointerMove}
      onPointerUp={() => finish(true)}
      onPointerCancel={() => finish(false)}
      onKeyDown={(event) => {
        if (event.key === "Escape" && chosen !== null) setSelected(null);
      }}
      className={cn("min-w-0", drag && "cursor-grabbing select-none")}
    >
      {/* What a press does now, or what went wrong, and the save state.
          Three lines kept on a phone and two wider, so the card under it
          does not move when the words change. */}
      <div className={bingoEditorBarClass}>
        <p
          className={cn(
            bingoEditorHintClass,
            "m-0 line-clamp-3 text-dim sm:line-clamp-2",
            error && "text-danger",
          )}
          role={error ? "alert" : "status"}
        >
          {hint}
        </p>
        <span
          className="flex flex-none items-center gap-1.5 text-11 leading-[1.4] font-semibold whitespace-nowrap text-muted"
          role="status"
        >
          <span className="text-fg tabular-nums">
            {count}/{BINGO_GAMES}
          </span>
          {writing > 0 ? (
            <>
              <LoaderCircle className="spin" size={13} aria-hidden />
              {t.saving}
            </>
          ) : savedOnce ? (
            <>
              <Check size={13} aria-hidden className="text-success" />
              <span className="max-[374px]:sr-only">
                {tri(lang, "Tudo salvo", "All saved", "Todo guardado")}
              </span>
            </>
          ) : null}
        </span>
      </div>

      <div className={bingoCardClass}>
        <div className={bingoGridClass}>
          {Array.from({ length: BINGO_CELLS }, (_, cell) => {
            if (cell === BINGO_FREE_CELL)
              return <BingoFreeCell key={cell} lang={lang} />;
            const game = cells[cell];
            const place = cellPlaceLabel(cell, lang);
            const target = drag?.over === cell && drag.from !== cell;
            const ring =
              "ring-2 ring-brand-bright ring-offset-2 ring-offset-panel";
            if (!game)
              return (
                <button
                  key={cell}
                  type="button"
                  data-ui
                  data-bingo-cell={cell}
                  onClick={() => pressCell(cell)}
                  aria-label={
                    chosenGame && chosen !== null && isOwner
                      ? tri(
                          lang,
                          `Mover ${chosenGame.name} para ${place}`,
                          `Move ${chosenGame.name} to ${place}`,
                          `Mover ${chosenGame.name} a ${place}`,
                        )
                      : tri(
                          lang,
                          `Adicionar um jogo em ${place}`,
                          `Add a game at ${place}`,
                          `Añadir un juego en ${place}`,
                        )
                  }
                  className={cn(
                    bingoCellClass,
                    "grid cursor-pointer place-items-center border border-dashed border-line-strong text-muted",
                    "transition-colors duration-(--motion-quick) hover:border-brand-bright hover:bg-brand-wash hover:text-brand-tonal",
                    "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
                    target && ring,
                  )}
                >
                  <Plus className="size-5 sm:size-6" aria-hidden />
                </button>
              );
            if (game.pending)
              return (
                <span
                  key={cell}
                  className={cn(bingoCellClass, "bg-raised")}
                  data-bingo-cell={cell}
                  aria-busy="true"
                >
                  <BingoCover game={game} />
                  <span className="absolute inset-0 grid place-items-center bg-black/45 text-white">
                    <LoaderCircle className="spin" size={18} aria-hidden />
                  </span>
                  <span className="sr-only">
                    {tri(
                      lang,
                      `Adicionando ${game.name}`,
                      `Adding ${game.name}`,
                      `Añadiendo ${game.name}`,
                    )}
                  </span>
                </span>
              );
            const label = `${game.name} (${place})`;
            // Somebody else's pick on a shared card is not a collaborator's
            // to change: it is a picture, as on the board.
            if (!isOwner && !game.mine)
              return (
                <Tooltip key={cell} label={game.name}>
                  <span
                    className={cn(bingoCellClass, "bg-raised")}
                    data-bingo-cell={cell}
                    role="img"
                    aria-label={label}
                  >
                    <BingoCover game={game} />
                  </span>
                </Tooltip>
              );
            return (
              <Tooltip key={cell} label={game.name}>
                <button
                  type="button"
                  data-ui
                  data-bingo-cell={cell}
                  aria-pressed={chosen === cell}
                  onClick={() => pressCell(cell)}
                  onPointerDown={(event) => startPress(event, cell)}
                  onContextMenu={(event) => {
                    if (isOwner) event.preventDefault();
                  }}
                  aria-label={
                    chosenGame && chosen !== null && chosen !== cell && isOwner
                      ? tri(
                          lang,
                          `Trocar ${chosenGame.name} com ${game.name}`,
                          `Swap ${chosenGame.name} with ${game.name}`,
                          `Cambiar ${chosenGame.name} por ${game.name}`,
                        )
                      : label
                  }
                  className={cn(
                    bingoCellClass,
                    "cursor-pointer bg-raised select-none [-webkit-touch-callout:none]",
                    isOwner && "pointer-fine:cursor-grab",
                    "transition-[opacity,box-shadow] duration-(--motion-quick)",
                    "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
                    "aria-pressed:ring-2 aria-pressed:ring-brand-bright aria-pressed:ring-offset-2 aria-pressed:ring-offset-panel",
                    drag?.from === cell && "opacity-40",
                    target && ring,
                  )}
                >
                  <BingoCover game={game} />
                </button>
              </Tooltip>
            );
          })}
        </div>
      </div>

      {/* What a chosen game allows, or adding, under the card: the row
          keeps its height either way. */}
      <div className={bingoEditorActionsClass}>
        {chosenGame && chosen !== null ? (
          <>
            {(isOwner || chosenGame.mine) && (
              <button
                type="button"
                data-ui
                className={buttonClass({
                  tone: "danger",
                  className: "max-w-full min-w-0",
                })}
                onClick={() => void remove(chosen)}
              >
                <Trash2 size={15} aria-hidden className="flex-none" />
                <span className="min-w-0 truncate">
                  {tri(
                    lang,
                    `Remover ${chosenGame.name}`,
                    `Remove ${chosenGame.name}`,
                    `Quitar ${chosenGame.name}`,
                  )}
                </span>
              </button>
            )}
            <button
              type="button"
              data-ui
              className={buttonClass({ tone: "quiet" })}
              onClick={() => setSelected(null)}
            >
              {t.cancel}
            </button>
          </>
        ) : (
          <button
            type="button"
            data-ui
            className={buttonClass()}
            disabled={full}
            onClick={() => setPicker({ open: true, cell: null })}
          >
            <Plus size={15} aria-hidden />
            {tri(lang, "Adicionar jogos", "Add games", "Añadir juegos")}
          </button>
        )}
      </div>

      <BingoPicker
        open={picker.open}
        onOpenChange={(open) => setPicker((current) => ({ ...current, open }))}
        cell={picker.cell}
        onCard={onCard}
        count={count}
        onPick={(game) => {
          const cell = picker.cell;
          if (cell !== null) setPicker({ open: false, cell });
          void add(game, cell);
        }}
        lang={lang}
      />

      {/* The game under the pointer, drawn over the page: portaled to the
          body so it is placed against the window, whatever transforms the
          page's frames carry. */}
      {drag &&
        dragged &&
        createPortal(
          <span
            className="pointer-events-none fixed z-(--layer-float) block w-21 -translate-1/2 rotate-[-3deg] overflow-hidden rounded-6 opacity-92 shadow-[0_12px_32px_rgb(0_0_0/0.45)]"
            style={{ left: drag.x, top: drag.y }}
            aria-hidden
          >
            {dragged.coverUrl ? (
              <SafeImage
                src={dragged.coverUrl}
                fallbackSrc={dragged.fallbackUrl}
                alt=""
                width={84}
                height={112}
                unoptimized
                draggable={false}
                className="block h-28 w-21 object-cover"
              />
            ) : (
              <span className="grid h-28 w-21 place-items-center bg-raised p-1 text-center text-11 font-semibold text-dim">
                {dragged.name}
              </span>
            )}
          </span>,
          document.body,
        )}
    </div>
  );
}
