"use client";

import { api, ApiError, settle } from "@/shared/api/api-client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { edgeScrollDelta } from "@/shared/utils/edge-scroll";
import { createPortal } from "react-dom";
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
import type { TierShape } from "@/features/lists/lists-types";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { eyebrowClass } from "@/components/ui/eyebrow";
import { Tooltip } from "@/components/ui/tooltip";
import { iconButtonClass } from "@/components/ui/button";
import { PyramidCount, TierCount } from "./tierlist-board";
import { queueListSave } from "@/features/lists/list-saves";

// "pool" or "tier:<id>", the zone a game currently sits in.
const POOL = "pool";
const tierZone = (id: string) => `tier:${id}`;

/**
 * A tier being edited is the board's row with its tools after the games
 * (`tierEditRowClass`, which its placeholder draws too). The tier being
 * dragged reads as lifted, not faded away, while the rows reflow live
 * around it.
 */
const editRowClass = cn(
  tierEditRowClass,
  "transition-[box-shadow,opacity] duration-(--motion-quick)",
  "data-dragging:relative data-dragging:z-2 data-dragging:opacity-90 data-dragging:outline-2 data-dragging:outline-offset-2 data-dragging:outline-brand data-dragging:outline-solid",
);
/** The drop zone: the board's covers, lit in the accent while a game is over it. */
const editGamesClass = cn(
  tierGamesClass,
  "transition-colors duration-(--motion-quick) data-active:bg-brand-wash data-active:outline-1 data-active:-outline-offset-1 data-active:outline-brand data-active:outline-solid",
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
  "cursor-grab touch-none select-none [-webkit-touch-callout:none] transition-opacity duration-(--motion-quick)",
  "data-[dragging=true]:opacity-30 data-pushed:opacity-45",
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

type Drag =
  | { kind: "game"; igdbId: number; zone: string }
  | { kind: "tier"; tierId: string }
  | null;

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
}: {
  listId: string;
  initial: TierlistData;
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

  const [drag, setDrag] = useState<Drag>(null);
  const [dropTarget, setDropTarget] = useState<{
    zone: string;
    index: number;
  } | null>(null);
  const [ghost, setGhost] = useState<{ x: number; y: number } | null>(null);

  const [poolQuery, setPoolQuery] = useState("");
  const catalogSearch = useCatalogSearch(poolQuery);
  const { results: catalog, loading: searchingCatalog } = catalogSearch;
  const [editingTier, setEditingTier] = useState<TierlistTier | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const version = useRef(0);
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

  // Live references the rAF auto-scroll loop reads without re-subscribing. The
  // drag handlers also set dragRef imperatively so the loop sees a drag the
  // same frame it starts; these effects keep the refs honest afterwards.
  const dragRef = useRef<Drag>(null);
  const tiersRef = useRef(tiers);
  const pointerRef = useRef({ x: 0, y: 0 });
  const rafRef = useRef(0);
  // The tier order at the moment a tier drag began, so live reordering is
  // always derived from a stable base instead of a mutating one (no jitter).
  const baseTiersRef = useRef<TierlistTier[]>([]);

  useEffect(() => {
    dragRef.current = drag;
  }, [drag]);
  useEffect(() => {
    tiersRef.current = tiers;
  }, [tiers]);
  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

  // The sticky site header sits over the top of the viewport; sampling a point
  // under it hits the header instead of a tier, which is what made the drop
  // indicator flicker near the top. Every hit test is pushed below it.
  function headerBottom() {
    const header = document.querySelector<HTMLElement>(".content-header");
    return header ? header.getBoundingClientRect().bottom : 0;
  }

  // ── Game drag ────────────────────────────────────────────────────────────
  function gameTargetFromPoint(clientX: number, clientY: number) {
    const sampleY = Math.max(clientY, headerBottom() + 6);
    const zoneEl = document
      .elementFromPoint(clientX, sampleY)
      ?.closest<HTMLElement>("[data-zone]");
    if (!zoneEl) return null;
    const zone = zoneEl.dataset.zone!;
    // A pyramid's empty places (`data-slot`) count as places after its
    // covers, so a game let go over one lands at the end of the row.
    const covers = [
      ...zoneEl.querySelectorAll<HTMLElement>("[data-cover], [data-slot]"),
    ].filter((cover) => cover.dataset.dragging !== "true");
    if (!covers.length) return { zone, index: 0 };
    // Nearest cover centre wins, then before/after by pointer x, robust when
    // covers wrap onto several rows.
    let best = 0;
    let bestDist = Infinity;
    covers.forEach((cover, index) => {
      const rect = cover.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dist = (cx - clientX) ** 2 + (cy - clientY) ** 2;
      if (dist < bestDist) {
        bestDist = dist;
        const after = clientX > cx;
        best = index + (after ? 1 : 0);
      }
    });
    return { zone, index: best };
  }

  // Re-evaluates the drop for the current pointer position. Called on move and
  // by the auto-scroll loop, so the indicator stays live even when the finger
  // holds still at an edge while the page scrolls under it.
  function applyMove(x: number, y: number) {
    const current = dragRef.current;
    if (!current) return;
    if (current.kind === "game") {
      // Keep the last valid target when the point resolves to nothing (over a
      // gutter or the header) so the indicator never blinks off mid-drag.
      const target = gameTargetFromPoint(x, y);
      if (target) setDropTarget(target);
    } else {
      applyTierOrder(x, Math.max(y, headerBottom() + 6), current.tierId);
    }
  }

  // Tiers reorder live as you drag, the rearrangement itself is the preview,
  // the same way a real tier maker shows it. Derived from the frozen base order
  // so passing a row back and forth never oscillates.
  function applyTierOrder(x: number, y: number, tierId: string) {
    const root = rootRef.current;
    if (!root) return;
    const base = baseTiersRef.current;
    const dragged = base.find((tier) => tier.id === tierId);
    if (!dragged) return;
    const rows = [...root.querySelectorAll<HTMLElement>("[data-tier-row]")];
    let index = 0;
    for (const el of rows) {
      if (el.dataset.tierRow === tierId) continue;
      const rect = el.getBoundingClientRect();
      if (y < rect.top + rect.height / 2) break;
      index += 1;
    }
    const without = base.filter((tier) => tier.id !== tierId);
    const next = [...without.slice(0, index), dragged, ...without.slice(index)];
    const same =
      tiersRef.current.length === next.length &&
      tiersRef.current.every((tier, i) => tier.id === next[i].id);
    if (same) return;
    setTiers(next);
    markDirty();
  }

  // When the pointer entered an edge band, and the last frame's time.
  const edgeRef = useRef({ since: 0, frame: 0 });

  function autoScroll(now: number) {
    if (!dragRef.current) {
      rafRef.current = 0;
      edgeRef.current = { since: 0, frame: 0 };
      return;
    }
    const { x, y } = pointerRef.current;
    // The top band starts below the sticky header so the page already scrolls
    // by the time the finger reaches it (see edgeScrollDelta for the ramp).
    const elapsed = now - (edgeRef.current.frame || now);
    edgeRef.current.frame = now;
    const dy = edgeScrollDelta({
      y,
      top: headerBottom(),
      bottom: window.innerHeight,
      heldMs: edgeRef.current.since ? now - edgeRef.current.since : 0,
      elapsedMs: elapsed || 16,
    });
    if (dy !== 0) {
      edgeRef.current.since ||= now;
      window.scrollBy(0, dy);
      applyMove(x, y);
    } else edgeRef.current.since = 0;
    rafRef.current = requestAnimationFrame(autoScroll);
  }

  function trackPointer(x: number, y: number) {
    pointerRef.current = { x, y };
    if (!rafRef.current) rafRef.current = requestAnimationFrame(autoScroll);
  }

  function onPointerMove(event: React.PointerEvent) {
    if (!drag) return;
    setGhost({ x: event.clientX, y: event.clientY });
    trackPointer(event.clientX, event.clientY);
    applyMove(event.clientX, event.clientY);
  }

  function moveGame(igdbId: number, from: string, to: string, index: number) {
    if (pyramid) {
      // Into a full row the game takes its place and pushes the row's last
      // one down, row after row, past the bottom back to the pool.
      setZones((current) =>
        withPyramid(current, tiers, capacities, { igdbId, to, index }),
      );
      markDirty();
      return;
    }
    setZones((current) => {
      const next = { ...current };
      const source = next[from].filter((id) => id !== igdbId);
      const target = from === to ? source : [...(next[to] ?? [])];
      // Dropping onto its own zone: the index was computed with the card still
      // counted, so clamp against the shortened array.
      const clamped = Math.min(index, target.length);
      target.splice(clamped, 0, igdbId);
      next[from] = source;
      next[to] = target;
      return next;
    });
    markDirty();
  }

  function stopDrag() {
    dragRef.current = null;
    cancelAnimationFrame(rafRef.current);
    rafRef.current = 0;
    setDrag(null);
    setDropTarget(null);
    setGhost(null);
  }

  function endGameDrag() {
    if (drag?.kind === "game" && dropTarget) {
      moveGame(drag.igdbId, drag.zone, dropTarget.zone, dropTarget.index);
    }
    stopDrag();
  }

  function endTierDrag() {
    // The order is already applied live; nothing to commit here.
    stopDrag();
  }

  function startGameDrag(
    event: React.PointerEvent,
    igdbId: number,
    zone: string,
  ) {
    event.preventDefault();
    rootRef.current?.setPointerCapture(event.pointerId);
    const next: Drag = { kind: "game", igdbId, zone };
    dragRef.current = next;
    setDrag(next);
    setGhost({ x: event.clientX, y: event.clientY });
    trackPointer(event.clientX, event.clientY);
  }

  function startTierDrag(event: React.PointerEvent, tierId: string) {
    event.preventDefault();
    rootRef.current?.setPointerCapture(event.pointerId);
    baseTiersRef.current = tiers;
    const next: Drag = { kind: "tier", tierId };
    dragRef.current = next;
    setDrag(next);
    setGhost({ x: event.clientX, y: event.clientY });
    trackPointer(event.clientX, event.clientY);
  }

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
    // by what reads the list back (`list-saves.ts`).
    const { error: saveError } = await queueListSave(listId, () =>
      settle(api.put<{ data: unknown }>(`/lists/${listId}/tiers`, body)),
    );
    if (saveError) {
      if (queuedVersion.current === sending) queuedVersion.current = -1;
      if (!mounted.current) return;
      // A pyramid the database refused (`list-refusals.ts`) is said as
      // what was wrong with it; nothing of it was written.
      const refusal =
        saveError instanceof ApiError ? saveError.extra.reason : null;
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
    if (!dirty || saving || drag || error) return;
    const timer = window.setTimeout(() => void saveRef.current(), 700);
    return () => window.clearTimeout(timer);
  }, [dirty, saving, drag, error, tiers, zones]);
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
      void queueListSave(listId, () =>
        settle(api.put<{ data: unknown }>(`/lists/${listId}/tiers`, body)),
      );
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
    return query
      ? games.filter((game) => game.name.toLocaleLowerCase().includes(query))
      : games;
  }, [zones, gamesById, poolQuery]);

  const draggedGame = drag?.kind === "game" ? gamesById.get(drag.igdbId) : null;
  const draggedTier =
    drag?.kind === "tier"
      ? tiers.find((tier) => tier.id === drag.tierId)
      : null;
  const draggedTierCount = draggedTier
    ? (zones[tierZone(draggedTier.id)] ?? []).length
    : 0;

  // Portaled to the body so the fixed ghost is positioned against the viewport.
  // The route wrapper keeps a residual transform from its enter animation, and
  // a fixed child of a transformed element anchors to that element instead
  // which is why the ghost drifted from the finger on mobile.
  const ghostNode =
    ghost && (draggedGame || draggedTier) ? (
      <div
        className="tierlist-ghost"
        style={{ left: ghost.x, top: ghost.y }}
        aria-hidden
      >
        {draggedGame ? (
          <span className="tierlist-ghost-cover">
            <SafeImage
              src={draggedGame.coverUrl}
              fallbackSrc={draggedGame.fallbackUrl}
              alt=""
              width={84}
              height={112}
              unoptimized
              draggable={false}
            />
          </span>
        ) : (
          draggedTier && (
            <span
              className="tierlist-ghost-tier"
              style={{
                background: draggedTier.color,
                color: readableInk(draggedTier.color),
              }}
            >
              <b>{draggedTier.label}</b>
              <small>{draggedTierCount}</small>
            </span>
          )
        )}
      </div>
    ) : null;

  return (
    <div
      className="tierlist-editor"
      ref={rootRef}
      data-dragging={drag ? drag.kind : undefined}
      onPointerMove={onPointerMove}
      onPointerUp={() => {
        if (drag?.kind === "game") endGameDrag();
        else if (drag?.kind === "tier") endTierDrag();
      }}
      onPointerCancel={stopDrag}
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
            const held = drag?.kind === "game" ? drag.igdbId : null;
            const isDropZone = held !== null && dropTarget?.zone === zone;
            const others = ids.filter((id) => id !== held);
            const drop =
              isDropZone && dropTarget
                ? pyramidDrop(others.length, capacity, dropTarget.index)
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
                          data-dragging={held === igdbId ? "true" : undefined}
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
                          onPointerDown={(event) =>
                            startGameDrag(event, igdbId, zone)
                          }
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
        <div className="tierlist-rows">
          {tiers.map((tier) => {
            const zone = tierZone(tier.id);
            const ids = zones[zone] ?? [];
            const isDropZone =
              drag?.kind === "game" && dropTarget?.zone === zone;
            return (
              <div
                className={editRowClass}
                style={tierColorStyle(tier.color)}
                key={tier.id}
                data-tier-row={tier.id}
                data-dragging={
                  (drag?.kind === "tier" && drag.tierId === tier.id) ||
                  undefined
                }
              >
                <div className={cn(tierLabelClass, tierEditLabelClass)}>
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
                    onPointerDown={(event) => startTierDrag(event, tier.id)}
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
                  data-active={isDropZone || undefined}
                >
                  {ids.map((igdbId, index) => {
                    const game = gamesById.get(igdbId);
                    if (!game) return null;
                    const showBefore =
                      isDropZone && dropTarget?.index === index;
                    return (
                      // Wraps the existing span rather than the image, so the
                      // pointer handlers that drive the drag stay on the element
                      // that already had them and are merged, not replaced.
                      <Tooltip key={igdbId} label={game.name}>
                        <span
                          className="tierlist-cover tierlist-cover-drag"
                          data-cover={igdbId}
                          data-dragging={
                            drag?.kind === "game" && drag.igdbId === igdbId
                              ? "true"
                              : undefined
                          }
                          data-drop-before={showBefore || undefined}
                          data-context-kind="tierlist-item"
                          data-context-title={game.name}
                          onPointerDown={(event) =>
                            startGameDrag(event, igdbId, zone)
                          }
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
                          />
                        </span>
                      </Tooltip>
                    );
                  })}
                  {isDropZone && dropTarget?.index === ids.length && (
                    <span className="tierlist-drop-tail" aria-hidden />
                  )}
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
          data-active={
            (drag?.kind === "game" && dropTarget?.zone === POOL) || undefined
          }
        >
          {filteredPool.map((game) => (
            <Tooltip key={game.igdbId} label={game.name}>
              <span
                className="tierlist-cover tierlist-cover-drag"
                data-cover={game.igdbId}
                data-dragging={
                  drag?.kind === "game" && drag.igdbId === game.igdbId
                    ? "true"
                    : undefined
                }
                data-context-kind="tierlist-item"
                data-context-title={game.name}
                onPointerDown={(event) =>
                  startGameDrag(event, game.igdbId, POOL)
                }
                onContextMenu={(event) => event.preventDefault()}
              >
                {extraGames.some((extra) => extra.igdbId === game.igdbId) && (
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
                )}
                <SafeImage
                  src={game.coverUrl}
                  fallbackSrc={game.fallbackUrl}
                  alt={game.name}
                  width={84}
                  height={112}
                  unoptimized
                  draggable={false}
                />
              </span>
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

      {ghostNode &&
        typeof document !== "undefined" &&
        createPortal(ghostNode, document.body)}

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
