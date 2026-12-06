"use client";

import { api, ApiError, settle } from "@/shared/api/api-client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as Dialog from "@/components/ui/dialog";
import { rootVeilClass } from "@/components/ui/dialog-skin";
import { cn } from "@/shared/utils/utils";
import * as DropdownMenu from "@/components/ui/dropdown-menu";
import {
  ArrowDownAZ,
  ArrowDownUp,
  ArrowUpAZ,
  Check,
  GripVertical,
  Layers3,
  ListFilter,
  LoaderCircle,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { SafeImage } from "@/features/media/components/safe-image";
import { LoadError } from "@/components/ui/load-error";
import { useCatalogSearch } from "@/features/catalog/use-catalog-search";
import {
  GameResultSkeleton,
  GameRowButton,
} from "@/features/catalog/components/game-result";
import { tabCountClass } from "@/components/ui/tabs";
import {
  sortTierlistGames,
  type TierlistSortMode as SortMode,
} from "@/features/tierlists/tierlist-sort";
import {
  readableInk,
  TIER_COLORS,
  TIER_LABEL_MAX,
} from "@/features/tierlists/tier-color";
import {
  pyramidBoardClass,
  pyramidCoverClass,
  pyramidCoverImageClass,
  pyramidEmptyClass,
  pyramidLabelClass,
  pyramidPlacesClass,
  pyramidRowClass,
  tierColorStyle,
  tierCoverClass,
  tierCoverImageClass,
  tierEditorBarClass,
  tierEditLabelClass,
  tierEditRowClass,
  tierEditToolsClass,
  tierGamesClass,
  tierLabelClass,
  tierLabelToolSizeClass,
  tierNameClass,
  tierPoolClass,
  tierPoolGamesClass,
  tierSaveStateClass,
} from "@/features/tierlists/tier-board-classes";
import {
  isPyramid,
  placeInPyramid,
  pyramidCapacity,
  pyramidDrop,
  settlePyramid,
  tierCapacities,
} from "@/features/tierlists/pyramid";
import type {
  TierlistData,
  TierlistGame,
  TierlistTier,
} from "@/features/tierlists/tierlists";
import {
  POOL_SHELVES,
  hiddenByShelf,
  usePoolShelves,
  type PoolShelf,
} from "@/features/tierlists/pool-filter";
import type { TierShape } from "@/features/lists/lists-types";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { eyebrowClass } from "@/components/ui/eyebrow";
import { Tooltip } from "@/components/ui/tooltip";
import { iconButtonClass } from "@/components/ui/button";
import { PyramidCount, TierCount } from "./tierlist-board";
import { queueListSave } from "@/features/lists/list-saves";
import {
  dragItem,
  dropHit,
  dropSlot,
  dropZone,
  useDragEngine,
  type DragDrop,
} from "@/components/shared/drag/use-drag-engine";
import type { DropTarget } from "@/components/shared/drag/drag-geometry";

// "pool" or "tier:<id>", the zone a game currently sits in.
const POOL = "pool";
const tierZone = (id: string) => `tier:${id}`;

/**
 * A tier being edited is the board's row with its tools after the games
 * (`tierEditRowClass`, which its placeholder draws too). The tier being
 * dragged stays where it is, faded, while a line between the rows shows
 * where it will go: moving rows of fifty covers around under the pointer
 * shifted the whole page at every one it passed. Lifted from the keyboard
 * it is ringed, and moves as the arrows move it.
 */
const editRowClass = cn(
  tierEditRowClass,
  "data-drag-source:opacity-55",
  "data-lifted:relative data-lifted:z-2 data-lifted:outline-2 data-lifted:outline-offset-2 data-lifted:outline-brand data-lifted:outline-solid",
);
/**
 * The drop zone: the board's covers, lit in the accent while a game is over
 * the row, at once (a fade here trailed behind the pointer).
 */
const editGamesClass = cn(
  tierGamesClass,
  "data-drop-over:bg-brand-wash data-drop-over:outline-1 data-drop-over:-outline-offset-1 data-drop-over:outline-brand data-drop-over:outline-solid",
);
/**
 * A cover that can be dragged, in a tier or in the pool. While it is
 * dragged its place closes up (`hidden`): the ghost is the cover, and a
 * faded copy left behind read as a second one. A finger scrolls over it
 * until it holds it (`touch-manipulation`, the drag engine's long press).
 */
const editCoverClass = cn(
  tierCoverClass,
  "cursor-grab touch-manipulation select-none [-webkit-touch-callout:none] data-drag-source:hidden",
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright focus-visible:outline-solid",
  "data-lifted:outline-2 data-lifted:outline-offset-2 data-lifted:outline-brand data-lifted:outline-solid",
);
const editCoverImageClass = cn(
  tierCoverImageClass,
  "pointer-events-none select-none [-webkit-touch-callout:none]",
);
const editToolClass = iconButtonClass({ size: "sm" });

/**
 * The small button at the top of a tier's colour block: the grip that moves
 * the tier, and on a pyramid, whose rows stay where they are, the pencil
 * that edits its name and colour.
 */
const labelToolClass = cn(
  "grid place-items-center rounded-6 text-current opacity-75 transition-opacity duration-(--motion-quick) hover:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-bright focus-visible:outline-solid",
  tierLabelToolSizeClass,
);

/**
 * A pyramid's places while it is edited (`tier-board-classes.ts`): its
 * covers are held and dragged as the board's are, the one being dragged
 * faded where it was; while a game is over the row, the cover it will go
 * before is ringed in the accent, the empty place it will fill is lit, and
 * the row's last game, when the row is full, fades, since it will go down
 * to the row below.
 */
const editPyramidPlacesClass = cn(
  pyramidPlacesClass,
  "rounded-8 transition-colors duration-(--motion-quick) data-active:bg-brand-wash",
);
const editPyramidCoverClass = cn(
  pyramidCoverClass,
  "cursor-grab touch-manipulation select-none [-webkit-touch-callout:none] transition-opacity duration-(--motion-quick)",
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright focus-visible:outline-solid",
  "data-drag-source:opacity-30 data-pushed:opacity-45 data-lifted:outline-2 data-lifted:outline-offset-2 data-lifted:outline-brand data-lifted:outline-solid",
  "data-drop-before:outline-2 data-drop-before:outline-offset-2 data-drop-before:outline-brand data-drop-before:outline-solid",
);
const editPyramidImageClass = cn(
  pyramidCoverImageClass,
  "pointer-events-none select-none [-webkit-touch-callout:none]",
);
const editPyramidEmptyClass = cn(
  pyramidEmptyClass,
  "transition-colors duration-(--motion-quick) data-target:border-solid data-target:border-brand data-target:bg-brand-wash",
);

/**
 * One save of the board, at the revision the editor holds when it goes, which
 * then takes the revision the save answers.
 */
async function sendBoard(
  listId: string,
  body: object,
  revision: { current: number | undefined },
) {
  const answer = await settle(
    api.put<{ data: { revision?: number } }>(`/lists/${listId}/tiers`, {
      ...body,
      ...(revision.current === undefined ? {} : { revision: revision.current }),
    }),
  );
  if (typeof answer.data?.revision === "number")
    revision.current = answer.data.revision;
  return answer;
}

function newId() {
  return crypto.randomUUID();
}

/**
 * A pyramid's zones as its placement (`pyramid.ts`), settled to the rows'
 * capacities, or with a game put where it was dropped, and back as zones.
 * Every game stays somewhere: what a full row pushes past the bottom goes
 * back to the pool.
 */
function withPyramid(
  zones: Record<string, number[]>,
  tiers: TierlistTier[],
  capacities: (number | null)[],
  move?: { igdbId: number; to: string; index: number },
) {
  const keys = tiers.map((tier) => tierZone(tier.id));
  const placement = {
    rows: keys.map((key) => zones[key] ?? []),
    pool: zones[POOL] ?? [],
  };
  const placed = move
    ? placeInPyramid(
        placement,
        move.igdbId,
        move.to === POOL ? "pool" : keys.indexOf(move.to),
        move.index,
        capacities,
      )
    : settlePyramid(placement, capacities);
  const next: Record<string, number[]> = { ...zones, [POOL]: placed.pool };
  keys.forEach((key, index) => {
    next[key] = placed.rows[index];
  });
  return next;
}

export function TierlistEditor({
  listId,
  initial,
  shape,
  lang,
  onBoardChanged,
}: {
  listId: string;
  initial: TierlistData;
  /**
   * Somebody else saved the board since this editor read it, and this save
   * was refused (0157): the editor that holds this one reads the board again
   * and says so.
   */
  onBoardChanged?: () => void;
  /**
   * A pyramid keeps its five rows where they are, each holding as many
   * games as its place (`pyramid.ts`): nothing adds, removes, moves or
   * sorts a row, and its name and colour stay the author's to change.
   */
  shape?: TierShape;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const router = useRouter();
  const rootRef = useRef<HTMLDivElement>(null);
  const pyramid = isPyramid(shape);

  // Every game the board knows about, tiered or pooled, keyed by igdb id.
  const [extraGames, setExtraGames] = useState<TierlistGame[]>([]);

  const gamesById = useMemo(() => {
    const map = new Map<number, TierlistGame>();
    for (const item of initial.items) map.set(item.igdbId, item);
    for (const game of initial.pool) map.set(game.igdbId, game);
    for (const game of initial.hiddenPool ?? []) map.set(game.igdbId, game);
    for (const game of extraGames) map.set(game.igdbId, game);
    return map;
  }, [initial, extraGames]);

  const [tiers, setTiers] = useState<TierlistTier[]>(initial.tiers);
  // A pyramid's rows never change places, so their capacities are fixed
  // from the start, in the order the board was read in.
  const [capacities] = useState(() => tierCapacities(initial.tiers, shape));
  // Ordered igdb ids per zone. Built once from the reconciled initial data.
  const [zones, setZones] = useState<Record<string, number[]>>(() => {
    const next: Record<string, number[]> = { [POOL]: [] };
    for (const tier of initial.tiers) next[tierZone(tier.id)] = [];
    for (const item of initial.items)
      (next[tierZone(item.tierId)] ??= []).push(item.igdbId);
    next[POOL] = initial.pool.map((game) => game.igdbId);
    // The database never keeps a pyramid's row over its places, but the
    // editor starts from what it was handed settled all the same, so it
    // can never send one.
    return pyramid ? withPyramid(next, initial.tiers, capacities) : next;
  });

  const [poolQuery, setPoolQuery] = useState("");
  const catalogSearch = useCatalogSearch(poolQuery);
  const { results: catalog, loading: searchingCatalog } = catalogSearch;
  const [editingTier, setEditingTier] = useState<TierlistTier | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const version = useRef(0);
  // The board's revision as this editor last read or saved it (0157), sent
  // with every save; absent from a server before it, which saves without.
  const revision = useRef(initial.revision);
  const markDirty = useCallback(() => {
    version.current += 1;
    setDirty(true);
    setSaved(false);
  }, []);

  // Out of the tier and back with the unranked games: the only way to take a
  // game off a tier used to be dragging it back, which nobody found.
  const unrank = useCallback(
    (igdbId: number) => {
      setZones((current) => {
        const next: Record<string, number[]> = {};
        for (const [zone, ids] of Object.entries(current))
          next[zone] = ids.filter((id) => id !== igdbId);
        next[POOL] = [igdbId, ...(next[POOL] ?? [])];
        return next;
      });
      markDirty();
    },
    [markDirty],
  );

  // A game brought in from the catalog search, not from the library: taking
  // it out of the board removes it altogether.
  const dropExtra = useCallback(
    (igdbId: number) => {
      setZones((current) => {
        const next: Record<string, number[]> = {};
        for (const [zone, ids] of Object.entries(current))
          next[zone] = ids.filter((id) => id !== igdbId);
        return next;
      });
      setExtraGames((current) =>
        current.filter((game) => game.igdbId !== igdbId),
      );
      markDirty();
    },
    [markDirty],
  );
  const poolSearchRef = useRef<HTMLInputElement>(null);

  // The pool's filter: shelves of the editor's library it leaves out (the
  // backlog, what is shelved), kept on this device for every board, and the
  // games taken out of this board's pool for good (0149), kept in the
  // database, which come back from the same menu.
  const [hiddenShelves, toggleShelf] = usePoolShelves();
  const [setAside, setSetAside] = useState<number[]>(() =>
    (initial.hiddenPool ?? []).map((game) => game.igdbId),
  );
  const [showSetAside, setShowSetAside] = useState(false);
  const setPoolHidden = useCallback(
    async (igdbId: number, hidden: boolean) => {
      const move = (hide: boolean) => {
        setSetAside((current) =>
          hide
            ? [...current.filter((id) => id !== igdbId), igdbId]
            : current.filter((id) => id !== igdbId),
        );
        setZones((current) => {
          const pool = (current[POOL] ?? []).filter((id) => id !== igdbId);
          return { ...current, [POOL]: hide ? pool : [igdbId, ...pool] };
        });
      };
      move(hidden);
      const { error: failed } = await settle(
        api.patch(`/lists/${listId}/tiers/pool`, {
          igdb_id: igdbId,
          hidden,
        }),
      );
      if (failed) {
        move(!hidden);
        setError(
          tri(
            lang,
            "Não deu para mudar a pool. Tente de novo.",
            "The pool could not be changed. Try again.",
            "No se pudo cambiar el pool. Inténtalo de nuevo.",
          ),
        );
      }
    },
    [listId, lang],
  );

  const shortQuery = poolQuery.trim().length < 2;

  const catalogMatches = useMemo(
    () =>
      shortQuery ? [] : catalog.filter((game) => !gamesById.has(game.igdbId)),
    [catalog, gamesById, shortQuery],
  );

  const addFromCatalog = useCallback(
    (game: TierlistGame) => {
      setExtraGames((current) =>
        current.some((entry) => entry.igdbId === game.igdbId)
          ? current
          : [...current, game],
      );
      setZones((current) => {
        const pool = current[POOL] ?? [];
        if (pool.includes(game.igdbId)) return current;
        return { ...current, [POOL]: [...pool, game.igdbId] };
      });
      markDirty();
    },
    [markDirty],
  );

  // ── Dragging ─────────────────────────────────────────────────────────
  // The shared drag engine (`components/shared/drag`) draws the ghost, the
  // line and the scroll, and says where things are; the editor only moves
  // what was dropped. Covers are the "game" group, in the tiers and the
  // pool; the tiers themselves are the "tier" group.
  //
  // The board as it was when a drag began, which Esc after keyboard moves
  // goes back to (a pyramid's pushes cannot be undone one by one).
  const beforeDrag = useRef<{
    tiers: TierlistTier[];
    zones: Record<string, number[]>;
  } | null>(null);
  // A pyramid draws its own drop: the cover it goes before is ringed and
  // the one a full row pushes down fades, from the target as it changes.
  const [pyramidTarget, setPyramidTarget] = useState<DropTarget | null>(null);

  const tierLabelOf = (zone: string) =>
    tiers.find((tier) => tierZone(tier.id) === zone)?.label ?? "";

  const { active, handle } = useDragEngine({
    rootRef,
    lang,
    groups: {
      game: { indicator: !pyramid },
      tier: { touch: "immediate" },
    },
    name: (drag) =>
      drag.group === "tier"
        ? `Tier ${tierLabelOf(tierZone(drag.id))}`
        : (gamesById.get(Number(drag.id))?.name ?? ""),
    where: (drag, { zone, index, count }) => {
      const place = tri(
        lang,
        `posição ${index + 1} de ${count}`,
        `position ${index + 1} of ${count}`,
        `posición ${index + 1} de ${count}`,
      );
      if (drag.group === "tier")
        return place.charAt(0).toUpperCase() + place.slice(1);
      const label = tierLabelOf(zone);
      const where =
        zone === POOL
          ? tri(
              lang,
              "Fora das tiers",
              "Outside the tiers",
              "Fuera de las tiers",
            )
          : tri(
              lang,
              `Na tier ${label}`,
              `In tier ${label}`,
              `En la tier ${label}`,
            );
      return `${where}, ${place}`;
    },
    onStart: () => {
      beforeDrag.current = { tiers, zones };
    },
    onTarget: pyramid ? (_, target) => setPyramidTarget(target) : undefined,
    onDrop: (drop) => {
      setPyramidTarget(null);
      if (drop.via === "pointer") applyDrop(drop);
    },
    onKeyboardMove: applyDrop,
    onCancel: (drag) => {
      setPyramidTarget(null);
      const before = beforeDrag.current;
      if (drag.via !== "keyboard" || !before) return;
      setTiers(before.tiers);
      setZones(before.zones);
      markDirty();
    },
  });

  function applyDrop({ group, id, target }: DragDrop) {
    if (group === "tier") {
      setTiers((current) => {
        const dragged = current.find((tier) => tier.id === id);
        if (!dragged) return current;
        const next = current.filter((tier) => tier.id !== id);
        next.splice(target.index, 0, dragged);
        return next;
      });
      markDirty();
      return;
    }
    moveGame(Number(id), target);
  }

  function moveGame(igdbId: number, target: DropTarget) {
    const to = target.zone;
    if (pyramid) {
      // Into a full row the game takes its place and pushes the row's last
      // one down, row after row, past the bottom back to the pool. The
      // index counts the row's empty places after its covers.
      setZones((current) =>
        withPyramid(current, tiers, capacities, {
          igdbId,
          to,
          index: target.index,
        }),
      );
      markDirty();
      return;
    }
    setZones((current) => {
      const next: Record<string, number[]> = {};
      for (const [zone, ids] of Object.entries(current))
        next[zone] = ids.filter((id) => id !== igdbId);
      // Before the game it was dropped in front of, found by id: the pool
      // on screen may be filtered by the search, so an index into what is
      // shown is not an index into the pool.
      const list = [...(next[to] ?? [])];
      const before =
        target.beforeId === null ? -1 : list.indexOf(Number(target.beforeId));
      list.splice(before < 0 ? list.length : before, 0, igdbId);
      next[to] = list;
      return next;
    });
    markDirty();
  }

  /** Lifted from the keyboard: ringed while the arrows move it. */
  const lifted = (group: string, id: string | number) =>
    (active?.via === "keyboard" &&
      active.group === group &&
      active.id === String(id)) ||
    undefined;

  // ── Tier CRUD ──────────────────────────────────────────────────────────
  function addTier() {
    const id = newId();
    const label = String.fromCharCode(65 + (tiers.length % 26)); // A, B, C…
    const color = TIER_COLORS[tiers.length % TIER_COLORS.length];
    setTiers((current) => [
      ...current,
      { id, label, color, position: current.length },
    ]);
    setZones((current) => ({ ...current, [tierZone(id)]: [] }));
    markDirty();
  }

  function deleteTier(tierId: string) {
    // Games in a removed tier are not lost, they go back to the pool.
    setZones((current) => {
      const next = { ...current };
      const stranded = next[tierZone(tierId)] ?? [];
      next[POOL] = [...stranded, ...next[POOL]];
      delete next[tierZone(tierId)];
      return next;
    });
    setTiers((current) => current.filter((tier) => tier.id !== tierId));
    markDirty();
  }

  function saveTierEdit(next: TierlistTier) {
    setTiers((current) =>
      current.map((tier) => (tier.id === next.id ? next : tier)),
    );
    setEditingTier(null);
    markDirty();
  }

  function sortTier(tierId: string, mode: SortMode) {
    setZones((current) => {
      const ids = current[tierZone(tierId)] ?? [];
      const games = ids
        .map((id) => gamesById.get(id))
        .filter((game): game is TierlistGame => Boolean(game));
      return {
        ...current,
        [tierZone(tierId)]: sortTierlistGames(games, mode, lang).map(
          (game) => game.igdbId,
        ),
      };
    });
    markDirty();
  }

  // ── Save ────────────────────────────────────────────────────────────────
  // The board as it stands, as the save sends it.
  function payload() {
    return {
      tiers: tiers.map((tier, index) => ({
        id: tier.id,
        label: tier.label,
        color: tier.color,
        position: index,
      })),
      items: tiers.flatMap((tier) =>
        (zones[tierZone(tier.id)] ?? []).map((igdbId, index) => {
          const game = gamesById.get(igdbId);
          return {
            tier_id: tier.id,
            igdb_id: igdbId,
            game_slug: game?.slug ?? "",
            position: index,
          };
        }),
      ),
    };
  }

  // The newest change sent or on its way (`version`), and -1 when the last
  // one sent failed, so leaving the editor sends it again.
  const queuedVersion = useRef(0);
  const mounted = useRef(false);

  async function save() {
    if (saving) return;
    const sending = version.current;
    queuedVersion.current = sending;
    setSaving(true);
    setError(null);
    const body = payload();
    // Queued behind any write to this list still on its way, and waited on
    // by what reads the list back (`list-saves.ts`). The revision is read
    // when the save goes, so one queued behind another sends the revision
    // that one answered.
    const { error: saveError } = await queueListSave(listId, () =>
      sendBoard(listId, body, revision),
    );
    if (saveError) {
      if (queuedVersion.current === sending) queuedVersion.current = -1;
      if (!mounted.current) return;
      // A pyramid the database refused (`list-refusals.ts`) is said as
      // what was wrong with it; nothing of it was written.
      const refusal =
        saveError instanceof ApiError ? saveError.extra.reason : null;
      // Somebody else saved in between: nothing of this was written, and
      // the board is read again rather than this one forced over theirs.
      if (refusal === "board_changed" && onBoardChanged) {
        // Nothing left to send on the way out: it would be refused again.
        queuedVersion.current = version.current;
        setSaving(false);
        onBoardChanged();
        return;
      }
      setError(
        refusal === "pyramid_row_full"
          ? tri(
              lang,
              "Não foi possível salvar a pirâmide: uma fileira passou do número de lugares.",
              "Could not save the pyramid: a row went over its number of places.",
              "No se pudo guardar la pirámide: una fila superó su número de lugares.",
            )
          : refusal === "pyramid_rows"
            ? tri(
                lang,
                "Não foi possível salvar a pirâmide: ela tem sempre cinco fileiras.",
                "Could not save the pyramid: it always has five rows.",
                "No se pudo guardar la pirámide: siempre tiene cinco filas.",
              )
            : tri(
                lang,
                "Não foi possível salvar a tierlist.",
                "Could not save the tierlist.",
                "No se pudo guardar la tierlist.",
              ),
      );
      setSaving(false);
      return;
    }
    // Left already: the board that replaced the editor reads the list again
    // once this has landed, and asks for the page itself.
    if (!mounted.current) return;
    setSaving(false);
    // Changed again while this was in flight: stay dirty, and the effect
    // below sends the newer state.
    if (version.current !== sending) return;
    setDirty(false);
    setSaved(true);
    router.refresh();
  }

  // Saved as you go, like a list: a moment after the last change, never in
  // the middle of a drag. There is no save button to forget.
  const saveRef = useRef(save);
  const payloadRef = useRef(payload);
  useEffect(() => {
    saveRef.current = save;
    payloadRef.current = payload;
  });
  useEffect(() => {
    if (!dirty || saving || active || error) return;
    const timer = window.setTimeout(() => void saveRef.current(), 700);
    return () => window.clearTimeout(timer);
  }, [dirty, saving, active, error, tiers, zones]);
  // Leaving the editor, for the board or for another page, used to drop a
  // change made in the moment before the autosave: unmounting cleared its
  // timer and nothing sent it. What has not been sent yet goes now, queued
  // after any save on its way, once; the board and the page's statistics
  // read the list back only after it (`whenListSaved`).
  useEffect(() => {
    mounted.current = true;
    const versions = version;
    const queued = queuedVersion;
    const latest = payloadRef;
    return () => {
      mounted.current = false;
      if (versions.current === queued.current) return;
      const body = latest.current();
      queued.current = versions.current;
      void queueListSave(listId, () => sendBoard(listId, body, revision));
    };
  }, [listId]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const filteredPool = useMemo(() => {
    const query = poolQuery.trim().toLocaleLowerCase();
    const ids = zones[POOL] ?? [];
    const games = ids
      .map((id) => gamesById.get(id))
      .filter((game): game is TierlistGame => Boolean(game));
    const shown = games.filter((game) => !hiddenByShelf(game, hiddenShelves));
    return query
      ? shown.filter((game) => game.name.toLocaleLowerCase().includes(query))
      : shown;
  }, [zones, gamesById, poolQuery, hiddenShelves]);
  const setAsideGames = useMemo(
    () =>
      setAside
        .map((id) => gamesById.get(id))
        .filter((game): game is TierlistGame => Boolean(game)),
    [setAside, gamesById],
  );

  return (
    <div
      className="tierlist-editor"
      ref={rootRef}
      data-dragging={active ? active.group : undefined}
    >
      <div className={tierEditorBarClass}>
        <p>
          {pyramid
            ? tri(
                lang,
                "Arraste os jogos para a pirâmide. Numa fileira cheia, o último desce para a de baixo.",
                "Drag games into the pyramid. In a full row, the last one moves down to the next.",
                "Arrastra los juegos a la pirámide. En una fila llena, el último baja a la siguiente.",
              )
            : tri(
                lang,
                "Arraste os jogos para as tiers",
                "Drag games into the tiers",
                "Arrastra los juegos a las tiers",
              )}
        </p>
        <span
          className={tierSaveStateClass}
          role="status"
          data-state={
            error
              ? "error"
              : saving || dirty
                ? "saving"
                : saved
                  ? "saved"
                  : undefined
          }
        >
          {error ? (
            <button
              type="button"
              onClick={() => {
                setError(null);
                void save();
              }}
            >
              {tri(lang, "Tentar de novo", "Try again", "Reintentar")}
            </button>
          ) : saving || dirty ? (
            <>
              <LoaderCircle className="spin" size={13} aria-hidden />
              {t.saving}
            </>
          ) : saved ? (
            <>
              <Check size={13} aria-hidden />
              {tri(lang, "Tudo salvo", "All saved", "Todo guardado")}
            </>
          ) : null}
        </span>
      </div>
      {error && (
        <p className="tierlist-editor-error" role="alert">
          {error}
        </p>
      )}

      {pyramid ? (
        // The pyramid as the board draws it (`PyramidBoard`), its places
        // the drop targets: the whole row takes a game, its colour block
        // included, since the top rows are narrow. The pencil edits the
        // row's name and colour; there is no grip, sort or delete, and no
        // "Nova tier", since the five rows are the pyramid.
        <div className={pyramidBoardClass} data-pyramid>
          {tiers.map((tier, row) => {
            const zone = tierZone(tier.id);
            const ids = zones[zone] ?? [];
            const capacity = capacities[row] ?? pyramidCapacity(row);
            const held =
              active?.via === "pointer" && active.group === "game"
                ? Number(active.id)
                : null;
            const isDropZone = held !== null && pyramidTarget?.zone === zone;
            const others = ids.filter((id) => id !== held);
            const drop =
              isDropZone && pyramidTarget
                ? pyramidDrop(others.length, capacity, pyramidTarget.index)
                : null;
            const empty = Math.max(0, capacity - ids.length);
            return (
              <div
                className={pyramidRowClass}
                style={tierColorStyle(tier.color)}
                key={tier.id}
                data-tier-row={tier.id}
                data-capacity={capacity}
                data-zone={zone}
                {...dropZone("game", zone)}
              >
                <div className={pyramidLabelClass}>
                  <button
                    type="button"
                    data-ui
                    className={labelToolClass}
                    aria-label={tri(
                      lang,
                      "Editar tier",
                      "Edit tier",
                      "Editar tier",
                    )}
                    onClick={() => setEditingTier(tier)}
                  >
                    <Pencil size={13} aria-hidden />
                  </button>
                  <Tooltip label={tier.label}>
                    <span className={tierNameClass(tier.label)} data-tier-name>
                      {tier.label}
                    </span>
                  </Tooltip>
                  <PyramidCount
                    count={ids.length}
                    capacity={capacity}
                    lang={lang}
                  />
                </div>
                <div
                  className={editPyramidPlacesClass}
                  data-active={isDropZone || undefined}
                >
                  {ids.map((igdbId) => {
                    const game = gamesById.get(igdbId);
                    if (!game) return null;
                    // Its place among the row's other games, the count a
                    // drop is measured in.
                    const place = others.indexOf(igdbId);
                    return (
                      <Tooltip key={igdbId} label={game.name}>
                        <span
                          className={editPyramidCoverClass}
                          data-cover={igdbId}
                          {...dragItem("game", igdbId)}
                          {...handle("game", igdbId)}
                          role="button"
                          tabIndex={0}
                          aria-label={game.name}
                          data-lifted={lifted("game", igdbId)}
                          data-drop-before={
                            (drop && place >= 0 && drop.place === place) ||
                            undefined
                          }
                          data-pushed={
                            (drop?.pushes && place === others.length - 1) ||
                            undefined
                          }
                          data-context-kind="tierlist-item"
                          data-context-title={game.name}
                          onContextMenu={(event) => event.preventDefault()}
                        >
                          <button
                            type="button"
                            className="sr-only"
                            data-context-action="delete"
                            tabIndex={-1}
                            aria-label={tri(
                              lang,
                              "Remover da tierlist",
                              "Remove from the tierlist",
                              "Quitar de la tierlist",
                            )}
                            onClick={() => unrank(igdbId)}
                          />
                          <SafeImage
                            src={game.coverUrl}
                            fallbackSrc={game.fallbackUrl}
                            alt={game.name}
                            width={84}
                            height={112}
                            unoptimized
                            draggable={false}
                            className={editPyramidImageClass}
                          />
                        </span>
                      </Tooltip>
                    );
                  })}
                  {Array.from({ length: empty }, (_, place) => (
                    <span
                      className={editPyramidEmptyClass}
                      key={place}
                      data-slot
                      {...dropSlot("game", `${tier.id}:${place}`)}
                      data-target={
                        (place === 0 && drop?.place === others.length) ||
                        undefined
                      }
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div
          className="tierlist-rows"
          {...dropZone("tier", "tiers", "vertical")}
        >
          {tiers.map((tier) => {
            const zone = tierZone(tier.id);
            const ids = zones[zone] ?? [];
            return (
              <div
                className={editRowClass}
                style={tierColorStyle(tier.color)}
                key={tier.id}
                data-tier-row={tier.id}
                {...dragItem("tier", tier.id)}
                {...dropHit("game", zone)}
                data-lifted={lifted("tier", tier.id)}
              >
                <div
                  className={cn(tierLabelClass, tierEditLabelClass)}
                  data-drag-ghost
                >
                  <button
                    type="button"
                    data-ui
                    className={cn(labelToolClass, "cursor-grab touch-none")}
                    aria-label={tri(
                      lang,
                      "Mover tier",
                      "Move tier",
                      "Mover tier",
                    )}
                    {...handle("tier", tier.id)}
                    onContextMenu={(event) => event.preventDefault()}
                  >
                    <GripVertical size={14} aria-hidden />
                  </button>
                  <Tooltip label={tier.label}>
                    <span className={tierNameClass(tier.label)} data-tier-name>
                      {tier.label}
                    </span>
                  </Tooltip>
                  <TierCount count={ids.length} lang={lang} />
                </div>
                <div
                  className={editGamesClass}
                  data-zone={zone}
                  {...dropZone("game", zone)}
                >
                  {ids.map((igdbId) => {
                    const game = gamesById.get(igdbId);
                    if (!game) return null;
                    return (
                      // Wraps the existing span rather than the image, so the
                      // pointer handlers that drive the drag stay on the element
                      // that already had them and are merged, not replaced.
                      <Tooltip key={igdbId} label={game.name}>
                        <span
                          className={editCoverClass}
                          data-cover={igdbId}
                          {...dragItem("game", igdbId)}
                          {...handle("game", igdbId)}
                          role="button"
                          tabIndex={0}
                          aria-label={game.name}
                          data-lifted={lifted("game", igdbId)}
                          data-context-kind="tierlist-item"
                          data-context-title={game.name}
                          onContextMenu={(event) => event.preventDefault()}
                        >
                          <button
                            type="button"
                            className="sr-only"
                            data-context-action="delete"
                            tabIndex={-1}
                            aria-label={tri(
                              lang,
                              "Remover da tierlist",
                              "Remove from the tierlist",
                              "Quitar de la tierlist",
                            )}
                            onClick={() => unrank(igdbId)}
                          />
                          <SafeImage
                            src={game.coverUrl}
                            fallbackSrc={game.fallbackUrl}
                            alt={game.name}
                            width={84}
                            height={112}
                            unoptimized
                            draggable={false}
                            className={editCoverImageClass}
                          />
                        </span>
                      </Tooltip>
                    );
                  })}
                </div>
                <div className={tierEditToolsClass}>
                  <TierSortMenu
                    tierId={tier.id}
                    onSort={sortTier}
                    lang={lang}
                  />
                  <button
                    type="button"
                    data-ui
                    className={editToolClass}
                    aria-label={tri(
                      lang,
                      "Editar tier",
                      "Edit tier",
                      "Editar tier",
                    )}
                    onClick={() => setEditingTier(tier)}
                  >
                    <Pencil size={13} aria-hidden />
                  </button>
                  <button
                    type="button"
                    data-ui
                    className={cn(
                      editToolClass,
                      "hover:not-disabled:text-danger",
                    )}
                    aria-label={tri(
                      lang,
                      "Excluir tier",
                      "Delete tier",
                      "Eliminar tier",
                    )}
                    onClick={() => deleteTier(tier.id)}
                    disabled={tiers.length <= 1}
                  >
                    <Trash2 size={13} aria-hidden />
                  </button>
                </div>
              </div>
            );
          })}
          <button type="button" className="tierlist-add-tier" onClick={addTier}>
            <Plus size={14} />{" "}
            {tri(lang, "Nova tier", "New tier", "Nueva tier")}
          </button>
        </div>
      )}

      <div className={tierPoolClass}>
        <header>
          <div>
            <Layers3 size={14} aria-hidden />
            <h3>{t.games}</h3>
            <small>{filteredPool.length}</small>
            <button
              type="button"
              className="tierlist-pool-add"
              onClick={() => {
                poolSearchRef.current?.focus();
                poolSearchRef.current?.scrollIntoView({ block: "nearest" });
              }}
            >
              <Plus size={13} aria-hidden />
              {tri(lang, "Adicionar jogo", "Add a game", "Añadir juego")}
            </button>
            <PoolFilterMenu
              lang={lang}
              hiddenShelves={hiddenShelves}
              onShelf={toggleShelf}
              setAsideCount={setAsideGames.length}
              showSetAside={showSetAside}
              onShowSetAside={setShowSetAside}
            />
          </div>
          <label className="tierlist-pool-search">
            <Search size={14} aria-hidden />
            <input
              ref={poolSearchRef}
              value={poolQuery}
              onChange={(event) => setPoolQuery(event.target.value)}
              placeholder={tri(
                lang,
                "Buscar ou adicionar jogo",
                "Search or add a game",
                "Buscar o añadir juego",
              )}
              aria-label={tri(
                lang,
                "Buscar jogos na biblioteca e no catálogo",
                "Search games in your library and the catalog",
                "Buscar juegos en tu biblioteca y el catálogo",
              )}
            />
          </label>
        </header>
        <div
          className={tierPoolGamesClass}
          data-zone={POOL}
          {...dropZone("game", POOL)}
        >
          {filteredPool.map((game) => (
            <Tooltip key={game.igdbId} label={game.name}>
              <span
                className={editCoverClass}
                data-cover={game.igdbId}
                {...dragItem("game", game.igdbId)}
                {...handle("game", game.igdbId)}
                role="button"
                tabIndex={0}
                aria-label={game.name}
                data-lifted={lifted("game", game.igdbId)}
                data-context-kind="tierlist-item"
                data-context-title={game.name}
                onContextMenu={(event) => event.preventDefault()}
              >
                {extraGames.some((extra) => extra.igdbId === game.igdbId) ? (
                  <button
                    type="button"
                    className="sr-only"
                    data-context-action="delete"
                    tabIndex={-1}
                    aria-label={tri(
                      lang,
                      "Remover da tierlist",
                      "Remove from the tierlist",
                      "Quitar de la tierlist",
                    )}
                    onClick={() => dropExtra(game.igdbId)}
                  />
                ) : (
                  <button
                    type="button"
                    className="sr-only"
                    data-context-action="delete"
                    tabIndex={-1}
                    aria-label={tri(
                      lang,
                      "Tirar da pool desta tierlist",
                      "Take out of this tierlist's pool",
                      "Quitar del pool de esta tierlist",
                    )}
                    onClick={() => void setPoolHidden(game.igdbId, true)}
                  />
                )}
                <SafeImage
                  src={game.coverUrl}
                  fallbackSrc={game.fallbackUrl}
                  alt={game.name}
                  width={84}
                  height={112}
                  unoptimized
                  draggable={false}
                  className={editCoverImageClass}
                />
              </span>
            </Tooltip>
          ))}
          {showSetAside &&
            setAsideGames.map((game) => (
              <Tooltip
                key={`aside-${game.igdbId}`}
                label={tri(
                  lang,
                  `Devolver ${game.name} à pool`,
                  `Put ${game.name} back in the pool`,
                  `Devolver ${game.name} al pool`,
                )}
              >
                <button
                  type="button"
                  data-ui
                  data-pool-aside={game.igdbId}
                  className={cn(
                    tierCoverClass,
                    "cursor-pointer border-0 p-0 opacity-45 grayscale transition-[opacity,filter] duration-(--motion-quick) hover:opacity-100 hover:grayscale-0 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright focus-visible:outline-solid motion-reduce:transition-none",
                  )}
                  aria-label={tri(
                    lang,
                    `Devolver ${game.name} à pool`,
                    `Put ${game.name} back in the pool`,
                    `Devolver ${game.name} al pool`,
                  )}
                  onClick={() => void setPoolHidden(game.igdbId, false)}
                >
                  <SafeImage
                    src={game.coverUrl}
                    fallbackSrc={game.fallbackUrl}
                    alt=""
                    width={84}
                    height={112}
                    unoptimized
                    draggable={false}
                    className={editCoverImageClass}
                  />
                </button>
              </Tooltip>
            ))}
          {!filteredPool.length &&
            !catalogMatches.length &&
            !searchingCatalog &&
            !catalogSearch.error && (
              <p className="tierlist-pool-empty">
                {poolQuery.trim() || zones[POOL]?.length
                  ? tri(
                      lang,
                      "Nada encontrado.",
                      "Nothing found.",
                      "Nada encontrado.",
                    )
                  : tri(
                      lang,
                      "Todos os jogos da biblioteca já estão classificados.",
                      "Every library game is ranked.",
                      "Todos los juegos de la biblioteca están clasificados.",
                    )}
              </p>
            )}
        </div>
        {catalogSearch.error && (
          <LoadError lang={lang} onRetry={catalogSearch.reload} />
        )}
        {(catalogMatches.length > 0 || (searchingCatalog && !shortQuery)) && (
          <section className="mt-3 border-t border-line pt-2">
            <h4
              className={cn(
                eyebrowClass,
                "m-0 flex items-center gap-2 px-2 pt-1 pb-1.5",
              )}
            >
              {searchingCatalog
                ? t.searching
                : tri(lang, "Do catálogo", "From the catalog", "Del catálogo")}
              {!searchingCatalog && (
                <span className={tabCountClass()}>{catalogMatches.length}</span>
              )}
            </h4>
            {searchingCatalog && !catalogMatches.length ? (
              <GameResultSkeleton rows={3} />
            ) : (
              // Rows rather than bare covers: a game and its port share a
              // cover, and only the year, platforms and kind tell them apart.
              <ul className="m-0 grid list-none gap-0.5 p-0 md:grid-cols-2">
                {catalogMatches.map((game) => (
                  <li key={game.igdbId} className="min-w-0">
                    <GameRowButton
                      data-from="catalog"
                      name={game.name}
                      coverUrl={game.coverUrl}
                      fallbackUrl={game.fallbackUrl}
                      details={catalogSearch.details.get(game.igdbId)}
                      lang={lang}
                      onClick={() => addFromCatalog(game)}
                      aria-label={tri(
                        lang,
                        `Adicionar ${game.name}`,
                        `Add ${game.name}`,
                        `Añadir ${game.name}`,
                      )}
                      state="add"
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>

      <TierEditDialog
        tier={editingTier}
        lang={lang}
        onCancel={() => setEditingTier(null)}
        onSave={saveTierEdit}
      />
    </div>
  );
}

function TierSortMenu({
  tierId,
  onSort,
  lang,
}: {
  tierId: string;
  onSort: (tierId: string, mode: SortMode) => void;
  lang: UiLang;
}) {
  const options: { mode: SortMode; label: string; icon: typeof ArrowDownAZ }[] =
    [
      { mode: "az", label: "A–Z", icon: ArrowDownAZ },
      { mode: "za", label: "Z–A", icon: ArrowUpAZ },
      {
        mode: "newest",
        label: tri(lang, "Mais novos", "Newest", "Más nuevos"),
        icon: Sparkles,
      },
      {
        mode: "oldest",
        label: tri(lang, "Mais antigos", "Oldest", "Más antiguos"),
        icon: Sparkles,
      },
    ];
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          data-ui
          className={editToolClass}
          aria-label={tri(lang, "Ordenar tier", "Sort tier", "Ordenar tier")}
        >
          <ArrowDownUp size={13} />
        </button>
      </DropdownMenu.Trigger>
      {/* Portaled: the tier row clips its overflow for the rounded label, which
          used to cut this menu in half. */}
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={6} collisionPadding={12}>
          {options.map(({ mode, label, icon: Icon }) => (
            <DropdownMenu.Item key={mode} onSelect={() => onSort(tierId, mode)}>
              <Icon size={13} /> {label}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/**
 * Was a bare div wearing a dialog role, with the overlay closing it on click
 * and the panel stopping the event from reaching it. That looks like a dialog
 * and is not one: focus stays behind it, Escape does nothing, the page under
 * it still scrolls, and the title is not announced. The shared dialog brings
 * all four, so the tier that is being edited keeps its own key and the panel
 * remounts with fresh drafts each time one is opened.
 *
 * The popup stays in the portal while the dialog closes, and the tier with
 * it. Base UI takes the portal and its veil away only once the popup's exit
 * animation has run, and it looks for that animation on the popup: a popup
 * that left with the tier, the moment Salvar, Cancelar or Escape cleared it,
 * had none to run, so the veil stayed over the page and took every click
 * after it.
 */
function TierEditDialog({
  tier,
  lang,
  onCancel,
  onSave,
}: {
  tier: TierlistTier | null;
  lang: UiLang;
  onCancel: () => void;
  onSave: (tier: TierlistTier) => void;
}) {
  // Kept through the closing animation, as the accounts dialog keeps its
  // title. Null only before the first opening, when the portal is not drawn.
  const [shown, setShown] = useState(tier);
  if (tier && tier !== shown) setShown(tier);
  return (
    <Dialog.Root
      open={Boolean(tier)}
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay
          className={cn("tierlist-dialog-overlay", rootVeilClass("frame"))}
        />
        <Dialog.Content
          className="tierlist-dialog"
          aria-describedby={undefined}
        >
          {shown && (
            <TierEditPanel
              key={shown.id}
              tier={shown}
              lang={lang}
              onSave={onSave}
            />
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function TierEditPanel({
  tier,
  lang,
  onSave,
}: {
  tier: TierlistTier;
  lang: UiLang;
  onSave: (tier: TierlistTier) => void;
}) {
  const t = uiText(lang);
  const [label, setLabel] = useState(tier.label);
  const [color, setColor] = useState(tier.color);
  return (
    <>
      <header>
        <Dialog.Title>
          {tri(lang, "Editar tier", "Edit tier", "Editar tier")}
        </Dialog.Title>
        <Dialog.Close aria-label={t.close}>
          <X size={17} />
        </Dialog.Close>
      </header>
      <label className="tierlist-dialog-field">
        <span>{tri(lang, "Rótulo", "Label", "Etiqueta")}</span>
        <input
          value={label}
          maxLength={TIER_LABEL_MAX}
          autoFocus
          onChange={(event) => setLabel(event.target.value)}
        />
      </label>
      <span className="tierlist-dialog-swatches">
        {TIER_COLORS.map((preset) => (
          <button
            key={preset}
            type="button"
            style={{ background: preset }}
            data-selected={preset === color || undefined}
            aria-label={preset}
            onClick={() => setColor(preset)}
          />
        ))}
        <label className="tierlist-dialog-custom" style={{ background: color }}>
          <Pencil size={12} style={{ color: readableInk(color) }} />
          <input
            type="color"
            value={color}
            onChange={(event) => setColor(event.target.value)}
          />
        </label>
      </span>
      <footer>
        <Dialog.Close>{t.cancel}</Dialog.Close>
        <button
          type="button"
          className="tierlist-dialog-save"
          disabled={!label.trim()}
          onClick={() =>
            onSave({
              ...tier,
              label: label.trim().slice(0, TIER_LABEL_MAX),
              color,
            })
          }
        >
          {t.save}
        </button>
      </footer>
    </>
  );
}

/**
 * The pool's filter: shelves of the editor's library to leave out, and the
 * games taken out of this board's pool, shown again dimmed so each can be
 * put back with a click.
 */
function PoolFilterMenu({
  lang,
  hiddenShelves,
  onShelf,
  setAsideCount,
  showSetAside,
  onShowSetAside,
}: {
  lang: UiLang;
  hiddenShelves: readonly PoolShelf[];
  onShelf: (shelf: PoolShelf, on: boolean) => void;
  setAsideCount: number;
  showSetAside: boolean;
  onShowSetAside: (on: boolean) => void;
}) {
  const labels: Record<PoolShelf, string> = {
    BACKLOG: "Backlog",
    ON_HOLD: tri(lang, "Pausados", "Shelved", "En pausa"),
    DROPPED: tri(lang, "Abandonados", "Abandoned", "Abandonados"),
    WISHLIST: uiText(lang).wishlist,
  };
  const mark = (on: boolean) =>
    on ? (
      <Check size={14} aria-hidden />
    ) : (
      <span aria-hidden className="size-3.5" />
    );
  const active = hiddenShelves.length + (showSetAside ? 1 : 0);
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className="tierlist-pool-add"
          data-pool-filter={active ? "" : undefined}
        >
          <ListFilter size={13} aria-hidden />
          {tri(lang, "Filtrar", "Filter", "Filtrar")}
          {active > 0 && <span className={tabCountClass()}>{active}</span>}
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="start"
          sideOffset={6}
          collisionPadding={12}
        >
          <DropdownMenu.Label>
            {tri(
              lang,
              "Esconder da pool",
              "Hide from the pool",
              "Ocultar del pool",
            )}
          </DropdownMenu.Label>
          {POOL_SHELVES.map((shelf) => {
            const on = hiddenShelves.includes(shelf);
            return (
              <DropdownMenu.CheckboxItem
                key={shelf}
                checked={on}
                onCheckedChange={(next) => onShelf(shelf, next)}
              >
                {mark(on)} {labels[shelf]}
              </DropdownMenu.CheckboxItem>
            );
          })}
          <DropdownMenu.Separator />
          <DropdownMenu.CheckboxItem
            checked={showSetAside}
            disabled={!setAsideCount && !showSetAside}
            onCheckedChange={(next) => onShowSetAside(next)}
          >
            {mark(showSetAside)}{" "}
            {tri(
              lang,
              `Mostrar os tirados da pool (${setAsideCount})`,
              `Show the ones taken out (${setAsideCount})`,
              `Mostrar los quitados del pool (${setAsideCount})`,
            )}
          </DropdownMenu.CheckboxItem>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
