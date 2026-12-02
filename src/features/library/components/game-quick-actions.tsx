"use client";

import { StatusDot } from "./status-dot";

import * as DropdownMenu from "@/components/ui/dropdown-menu";
import {
  Check,
  ChevronRight,
  Gamepad2,
  Gift,
  Heart,
  ListPlus,
  LoaderCircle,
  MoreHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { useState } from "react";
import { StarRating } from "./star-rating";
import { AddGameToListDialog } from "@/features/lists/components/add-game-to-list-dialog";
import {
  statusLabels,
  type GameState,
  type GameStatus,
} from "@/features/games/game-actions";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { ConfirmDialog, ConfirmList } from "./confirm-dialog";

/**
 * Statuses behind the submenu.
 *
 * "Playing" is not here: it is the one status people set constantly and the
 * only one that answers "what am I on right now", so it sits out in the menu
 * body instead of two levels in.
 */
const STATUSES: GameStatus[] = ["COMPLETED", "ON_HOLD", "DROPPED"];

/**
 * The quick-actions menu, everywhere it appears.
 *
 * This is `QuickGameCard`'s menu lifted out whole rather than a second one
 * built to look like it. It first shipped as a rebuilt copy for the home
 * shelf, which is the mistake this replaces: two menus for one set of actions
 * drift the moment either is touched, and a person who learns the menu on a
 * library card should find the same one on a shelf.
 *
 * The card passes `rating` and `onRemove` because it owns those; a shelf
 * cover has room for neither and simply omits them.
 */
// A flag in the menu, checked: tinted in its own state's colour, with the
// tick in a small chip at the end. The base is the accent, for any flag that
// has no colour of its own.
const CHECKED =
  "-outline-offset-1 data-checked:bg-brand-wash data-checked:text-fg data-checked:outline data-checked:outline-brand/18 data-checked:[&>svg:first-child]:text-brand-tonal [&>span:last-child]:ml-auto [&>span:last-child]:grid [&>span:last-child]:size-4.5 [&>span:last-child]:place-items-center [&>span:last-child]:rounded-5 [&>span:last-child]:bg-brand/20 [&>span:last-child]:text-brand-tonal";
const CHECK = {
  playing: `${CHECKED} data-checked:bg-playing-soft data-checked:text-playing data-checked:outline-playing-border`,
  wishlist: `${CHECKED} data-checked:bg-wishlist-soft data-checked:text-wishlist data-checked:outline-wishlist-border`,
  liked: `${CHECKED} data-checked:bg-liked-soft data-checked:text-liked data-checked:outline-liked-border data-checked:[&>svg:first-child]:text-liked data-checked:[&>span:last-child]:bg-liked-soft data-checked:[&>span:last-child]:text-liked`,
};

export function GameQuickActions({
  lang,
  game,
  state,
  pending,
  update,
  rate,
  onRemove,
  removable = false,
  triggerClassName = "quick-more-trigger",
  triggerSize = 16,
  side = "right",
  align = "end",
}: {
  lang: UiLang;
  game: { id: number; slug: string; name: string; releaseYear?: number | null };
  state: GameState;
  pending: string | null;
  update: (
    action:
      "status" | "clear_status" | "playing" | "backlog" | "wishlist" | "liked",
    value: boolean | GameStatus,
  ) => void | Promise<void>;
  /** Omitted where there is no room for a rating row, like a shelf cover. */
  rate?: (value: number | null) => void | Promise<void>;
  onRemove?: () => void;
  removable?: boolean;
  triggerClassName?: string;
  triggerSize?: number;
  side?: "top" | "right" | "bottom" | "left";
  align?: "start" | "end";
}) {
  const t = uiText(lang);
  const labels = statusLabels(lang);
  const [listOpen, setListOpen] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <button
            className={triggerClassName}
            data-context-action="more"
            type="button"
            aria-label={t.moreActions}
            disabled={Boolean(pending)}
          >
            {pending && pending !== "status" && pending !== "backlog" ? (
              <LoaderCircle className="spin" size={triggerSize} aria-hidden />
            ) : (
              <MoreHorizontal size={triggerSize} />
            )}
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            className="min-w-44"
            side={side}
            sideOffset={6}
            align={align}
            collisionPadding={12}
          >
            <DropdownMenu.Sub>
              <DropdownMenu.SubTrigger>
                <StatusDot status={state?.status} />
                {state && state.status !== "BACKLOG"
                  ? labels[state.status]
                  : tri(lang, "Status", "Status", "Estado")}
                <ChevronRight size={13} />
              </DropdownMenu.SubTrigger>
              <DropdownMenu.Portal>
                <DropdownMenu.SubContent
                  className="min-w-44"
                  sideOffset={4}
                  collisionPadding={12}
                >
                  {STATUSES.map((status) => (
                    <DropdownMenu.Item
                      key={status}
                      onSelect={() => void update("status", status)}
                    >
                      <StatusDot status={status} />
                      {labels[status]}
                      {state?.status === status && (
                        <Check
                          size={14}
                          aria-hidden
                          className="ml-auto text-brand-bright"
                        />
                      )}
                    </DropdownMenu.Item>
                  ))}
                  {state?.status !== "BACKLOG" && (
                    <>
                      <DropdownMenu.Separator />
                      <DropdownMenu.Item
                        tone="muted"
                        onSelect={() => void update("status", "BACKLOG")}
                      >
                        <X size={13} />
                        {t.clearStatus}
                      </DropdownMenu.Item>
                    </>
                  )}
                </DropdownMenu.SubContent>
              </DropdownMenu.Portal>
            </DropdownMenu.Sub>
            {rate && (
              <>
                <DropdownMenu.Separator />
                <div className="px-2 pt-1.75 pb-2">
                  <span className="mb-1.25 block text-11 text-muted">
                    {tri(lang, "Sua nota", "Your rating", "Tu nota")}
                  </span>
                  <StarRating
                    value={state?.quick_rating ?? null}
                    onChange={rate}
                    disabled={Boolean(pending)}
                    compact
                    lang={lang}
                  />
                </div>
              </>
            )}
            <DropdownMenu.Separator />
            {/* The one status that earns a place out here, and the only control
              for it: the submenu above no longer offers it. */}
            <DropdownMenu.CheckboxItem
              className={CHECK.playing}
              data-action="playing"
              checked={state?.playing ?? false}
              onCheckedChange={(value) =>
                void update("playing", value === true)
              }
            >
              <Gamepad2 size={13} />
              {labels.PLAYING}
              <DropdownMenu.ItemIndicator>
                <Check size={13} />
              </DropdownMenu.ItemIndicator>
            </DropdownMenu.CheckboxItem>
            <DropdownMenu.Separator />
            <DropdownMenu.CheckboxItem
              className={CHECK.wishlist}
              data-action="wishlist"
              checked={state?.wishlist ?? false}
              onCheckedChange={(value) =>
                void update("wishlist", value === true)
              }
            >
              <Gift size={13} />
              {t.wishlist}
              <DropdownMenu.ItemIndicator>
                <Check size={13} />
              </DropdownMenu.ItemIndicator>
            </DropdownMenu.CheckboxItem>
            <DropdownMenu.Separator />
            <DropdownMenu.CheckboxItem
              className={CHECK.liked}
              data-action="liked"
              checked={state?.liked ?? false}
              data-liked={state?.liked || undefined}
              onCheckedChange={(value) => void update("liked", value === true)}
            >
              <Heart size={13} fill={state?.liked ? "currentColor" : "none"} />
              {/* "Favorito", the word the card's mark, the shelf and the
                  profile use for the same heart. */}
              {t.favorite}
              <DropdownMenu.ItemIndicator>
                <Check size={13} />
              </DropdownMenu.ItemIndicator>
            </DropdownMenu.CheckboxItem>
            <DropdownMenu.Separator />
            <DropdownMenu.Item onSelect={() => setListOpen(true)}>
              <ListPlus size={13} />
              {tri(
                lang,
                "Adicionar à lista",
                "Add to list",
                "Añadir a la lista",
              )}
            </DropdownMenu.Item>
            {removable && onRemove && (
              <>
                <DropdownMenu.Separator />
                <DropdownMenu.Item
                  tone="danger"
                  disabled={Boolean(pending)}
                  onSelect={() => setConfirmRemove(true)}
                >
                  <Trash2 size={13} />
                  {tri(
                    lang,
                    "Remover da biblioteca",
                    "Remove from library",
                    "Quitar de la biblioteca",
                  )}
                </DropdownMenu.Item>
              </>
            )}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <AddGameToListDialog
        game={game}
        lang={lang}
        open={listOpen}
        onOpenChange={setListOpen}
      />
      {/* It went on the first click, with no undo, and the menu item is one
          row under "Add to list". It asks now, and says that only the
          library's own marks go: what was written about the game stays. */}
      {removable && onRemove && (
        <ConfirmDialog
          open={confirmRemove}
          onOpenChange={setConfirmRemove}
          lang={lang}
          icon={<Trash2 size={20} />}
          title={tri(
            lang,
            `Remover ${game.name} da biblioteca?`,
            `Remove ${game.name} from your library?`,
            `¿Quitar ${game.name} de tu biblioteca?`,
          )}
          description={tri(
            lang,
            "Saem o status, a nota, a capa escolhida e as marcações de jogando, backlog, lista de desejos e favorito.",
            "The status, rating, chosen cover and the playing, backlog, wishlist and favorite marks go.",
            "Se van el estado, la nota, la portada elegida y las marcas de jugando, backlog, lista de deseos y favorito.",
          )}
          confirmLabel={t.remove}
          onConfirm={() => {
            setConfirmRemove(false);
            onRemove();
          }}
        >
          <p className="mt-3 mb-0 text-12 leading-relaxed text-pretty text-muted">
            {tri(
              lang,
              "Continuam guardados:",
              "These stay:",
              "Se quedan guardados:",
            )}
          </p>
          <ConfirmList
            items={[
              tri(lang, "suas cópias", "your copies", "tus copias"),
              tri(
                lang,
                "jornadas e sessões do diário",
                "runs and diary sessions",
                "recorridos y sesiones del diario",
              ),
              tri(
                lang,
                "avaliações, shots e clips",
                "reviews, shots and clips",
                "reseñas, shots y clips",
              ),
            ]}
          />
        </ConfirmDialog>
      )}
    </>
  );
}
