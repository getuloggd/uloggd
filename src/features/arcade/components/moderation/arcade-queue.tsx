"use client";

import { LoaderCircle, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { LoadError } from "@/components/ui/load-error";
import { statusPillClass } from "@/components/ui/status-pill";
import { tabBarClass, tabClass } from "@/components/ui/tabs";
import { Tooltip } from "@/components/ui/tooltip";
import {
  ARCADE_ITEM_KINDS,
  type ArcadeItemKind,
  type ArcadeQueueItem,
  type ArcadeQueueKind,
  type ArcadeQueuePage,
} from "@/features/arcade/contracts";
import { ArcadeIcon } from "@/features/arcade/components/common/arcade-icon";
import { CaseSheet } from "@/features/moderation/components/case-sheet";
import {
  consoleButtonClass,
  consoleEmptyClass,
  consoleIconButtonClass,
} from "@/features/moderation/components/console-classes";
import { ModerationTime } from "@/features/moderation/components/moderation-time";
import { useWideConsole } from "@/features/moderation/components/use-wide-console";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { ArcadeCoverage } from "./arcade-coverage";
import {
  ArcadeItem,
  itemKindLabel,
  type ArcadeItemSummary,
} from "./arcade-item";
import { rereviewSourceLabel } from "./arcade-labels";
import {
  arcadeFailure,
  readArcadeQueue,
  type ArcadeAnswer,
  type ArcadeFailure,
} from "./arcade-request";
import { ArcadeRowSkeleton } from "./arcade-skeletons";

/** `release:<uuid>` into its parts, or null. */
export function parseArcadeItem(
  value: string | null,
): { kind: ArcadeItemKind; id: string } | null {
  if (!value) return null;
  const [kind, id] = value.split(":");
  return (ARCADE_ITEM_KINDS as readonly string[]).includes(kind) && id
    ? { kind: kind as ArcadeItemKind, id }
    : null;
}

export const arcadeItemKey = (
  item: Pick<ArcadeQueueItem, "item_kind" | "id">,
) => `${item.item_kind}:${item.id}`;

/**
 * The tab that lists an item of this kind while it waits, as the server's
 * queue sorts them: releases and store page revisions in Esperando,
 * re-reviews in Re-revisões. Minhas lists any kind the reader claimed.
 */
export function queueForItem(kind: ArcadeItemKind): ArcadeQueueKind {
  return kind === "rereview" ? "rereview" : "pending";
}

/** Whether a tab can list an item of this kind. */
export function queueListsItem(
  queue: ArcadeQueueKind,
  kind: ArcadeItemKind,
): boolean {
  return queue === "mine" || queueForItem(kind) === queue;
}

/**
 * The review queue: releases, store page revisions and re-reviews waiting,
 * the reader's own claims, and the re-reviews scheduled, each saying why it
 * waits, under the quarter's coverage. The list sits beside the open review
 * from `lg`; below it the review opens in the console's sheet, closed with
 * its X.
 */
export function ArcadeQueue({
  lang,
  selected,
  onSelect,
  onOpenGame,
}: {
  lang: UiLang;
  /** The open review, as `<kind>:<uuid>`. */
  selected: string | null;
  onSelect: (key: string | null) => void;
  /** A game in the coverage list: its waiting re-review, or its page in Publicados. */
  onOpenGame: (appId: string, waiting: boolean) => void;
}) {
  const open = parseArcadeItem(selected);
  // A review opened by its address starts on the tab that lists it, so the
  // list beside it is its own.
  const [queue, setQueue] = useState<ArcadeQueueKind>(() =>
    open ? queueForItem(open.kind) : "pending",
  );
  const [items, setItems] = useState<ArcadeQueueItem[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [failure, setFailure] = useState<ArcadeFailure | null>(null);
  const [more, setMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // The coverage strip reads again with the queue's refresh and after a
  // decision, which moves its figures.
  const [coverageKey, setCoverageKey] = useState(0);
  const wide = useWideConsole();
  const rowRef = useRef<HTMLElement | null>(null);

  // A review opened later from outside the list (a link, the back button)
  // brings its tab only when the tab on screen cannot list it. A row picked
  // from a list always fits that list, and picking a tab leaves the open
  // review alone, so the reviewer's choice of tab is never overruled.
  const [seenSelected, setSeenSelected] = useState(selected);
  if (seenSelected !== selected) {
    setSeenSelected(selected);
    if (open && !queueListsItem(queue, open.kind)) {
      setItems(null);
      setQueue(queueForItem(open.kind));
    }
  }

  const apply = useCallback((answer: ArcadeAnswer<ArcadeQueuePage> | null) => {
    if (!answer) return;
    if (answer.ok) {
      setItems(answer.data.data);
      setNext(answer.data.next);
      setFailure(null);
    } else setFailure(answer);
  }, []);
  const load = useCallback(
    async (kind: ArcadeQueueKind) =>
      apply(await readArcadeQueue(kind, null).catch(() => null)),
    [apply],
  );

  useEffect(() => {
    const controller = new AbortController();
    void readArcadeQueue(queue, null, controller.signal)
      .catch(() => null)
      .then((answer) => apply(answer));
    return () => controller.abort();
  }, [apply, queue]);

  async function loadMore() {
    if (!next || more) return;
    setMore(true);
    const answer = await readArcadeQueue(queue, next);
    setMore(false);
    if (answer.ok) {
      setItems((current) => [...(current ?? []), ...answer.data.data]);
      setNext(answer.data.next);
    } else setFailure(answer);
  }

  async function refresh() {
    setRefreshing(true);
    setCoverageKey((count) => count + 1);
    await load(queue);
    setRefreshing(false);
  }

  const summaryFor = (key: string | null): ArcadeItemSummary | null => {
    const row = items?.find((one) => arcadeItemKey(one) === key);
    return row
      ? { name: row.name, icon_url: row.icon_url, number: row.number }
      : null;
  };

  const queues: [ArcadeQueueKind, string][] = [
    ["pending", tri(lang, "Esperando", "Waiting", "En espera")],
    ["mine", tri(lang, "Minhas", "Mine", "Mías")],
    ["rereview", tri(lang, "Re-revisões", "Re-reviews", "Nuevas revisiones")],
  ];

  const item = open && (
    <ArcadeItem
      key={selected}
      lang={lang}
      kind={open.kind}
      id={open.id}
      summary={summaryFor(selected)}
      onDecided={() => {
        onSelect(null);
        setCoverageKey((count) => count + 1);
        void load(queue);
      }}
    />
  );

  return (
    <div data-arcade-queue>
      <div className="flex min-w-0 items-center gap-2 border-b border-line px-1 sm:px-1.5">
        <nav
          className={tabBarClass({ className: "min-w-0 flex-1 border-b-0" })}
          aria-label={tri(lang, "Fila", "Queue", "Cola")}
        >
          {queues.map(([kind, label]) => (
            <button
              key={kind}
              type="button"
              className={tabClass()}
              aria-pressed={queue === kind}
              data-ui
              onClick={() => {
                if (kind === queue) return;
                setItems(null);
                setQueue(kind);
              }}
            >
              {label}
            </button>
          ))}
        </nav>
        <Tooltip
          label={tri(
            lang,
            "Atualizar a fila",
            "Refresh the queue",
            "Actualizar la cola",
          )}
        >
          <button
            type="button"
            className={consoleIconButtonClass("mr-1.5")}
            aria-label={tri(
              lang,
              "Atualizar a fila",
              "Refresh the queue",
              "Actualizar la cola",
            )}
            disabled={refreshing}
            data-ui
            onClick={() => void refresh()}
          >
            {refreshing ? (
              <LoaderCircle className="spin" size={16} aria-hidden />
            ) : (
              <RefreshCw size={16} aria-hidden />
            )}
          </button>
        </Tooltip>
      </div>

      {queue === "rereview" && (
        <ArcadeCoverage
          lang={lang}
          refreshKey={coverageKey}
          onOpen={onOpenGame}
        />
      )}

      <div className="lg:grid lg:grid-cols-[minmax(320px,380px)_minmax(0,1fr)] xl:grid-cols-[400px_minmax(0,1fr)]">
        <div className="min-w-0 lg:border-r lg:border-line">
          {failure && !items ? (
            <div className="p-3 sm:p-4">
              <LoadError
                lang={lang}
                message={arcadeFailure(failure, lang)}
                onRetry={() => void load(queue)}
              />
            </div>
          ) : !items ? (
            <div aria-busy="true">
              {Array.from({ length: 6 }, (_, index) => (
                <ArcadeRowSkeleton key={index} index={index} />
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="p-3 sm:p-4">
              <p className={consoleEmptyClass}>
                {queue === "mine"
                  ? tri(
                      lang,
                      "Nenhuma revisão com você.",
                      "No review is yours right now.",
                      "Ninguna revisión contigo.",
                    )
                  : queue === "rereview"
                    ? tri(
                        lang,
                        "Nenhuma re-revisão agendada.",
                        "No re-review scheduled.",
                        "Ninguna nueva revisión programada.",
                      )
                    : tri(
                        lang,
                        "Nada esperando revisão.",
                        "Nothing waiting for review.",
                        "Nada esperando revisión.",
                      )}
              </p>
            </div>
          ) : (
            <ul className="m-0 grid min-w-0 list-none p-0">
              {items.map((row) => {
                const key = arcadeItemKey(row);
                const current = key === selected;
                const source =
                  row.item_kind === "rereview"
                    ? rereviewSourceLabel(row.rereview_source, lang)
                    : null;
                return (
                  <li
                    key={key}
                    className="min-w-0 border-b border-line last:border-b-0"
                  >
                    <button
                      type="button"
                      className={cn(
                        "grid w-full min-w-0 cursor-pointer grid-cols-[32px_minmax(0,1fr)_auto] items-center gap-x-3 px-3.5 py-2.5 text-left transition-colors duration-(--motion-quick)",
                        "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-bright",
                        current ? "bg-hover" : "hover:bg-quiet-hover",
                      )}
                      aria-current={current || undefined}
                      data-ui
                      data-arcade-row={key}
                      onClick={(event) => {
                        rowRef.current = event.currentTarget;
                        onSelect(current && wide ? null : key);
                      }}
                    >
                      <ArcadeIcon src={row.icon_url} size={32} />
                      <span className="grid min-w-0 gap-0.5">
                        <span className="truncate text-13 font-semibold text-fg">
                          {row.name}
                        </span>
                        <span className="flex min-w-0 items-center gap-1.5 text-11 text-muted">
                          <span className="truncate">
                            {itemKindLabel(row.item_kind, row.number, lang)}
                          </span>
                          {source && (
                            // In the meta line, not a pill: the row keeps its
                            // height at 390 px.
                            <>
                              <span aria-hidden>·</span>
                              <span
                                className="truncate"
                                data-rereview-source={row.rereview_source}
                              >
                                {source}
                              </span>
                            </>
                          )}
                          {row.network?.flagged && (
                            // A network denylist entry matches the host
                            // (0131): the review says which and why.
                            <>
                              <span aria-hidden>·</span>
                              <span
                                className="flex-none text-warning"
                                data-network-flagged
                              >
                                {tri(
                                  lang,
                                  "Rede marcada",
                                  "Network flagged",
                                  "Red marcada",
                                )}
                              </span>
                            </>
                          )}
                          <span aria-hidden>·</span>
                          <ModerationTime
                            value={row.submitted_at}
                            lang={lang}
                          />
                        </span>
                      </span>
                      <span className="flex flex-col items-end gap-1">
                        {row.claimed_by_me ? (
                          <span className={statusPillClass({ tone: "brand" })}>
                            {tri(lang, "Com você", "Yours", "Contigo")}
                          </span>
                        ) : row.approved_by_me ? (
                          // The approver's re-review goes to someone else.
                          <span
                            className={statusPillClass()}
                            data-approved-by-me
                          >
                            {tri(
                              lang,
                              "Você aprovou",
                              "You approved it",
                              "Lo aprobaste",
                            )}
                          </span>
                        ) : row.claimed_until ? (
                          <span className={statusPillClass()}>
                            {tri(
                              lang,
                              "Em revisão",
                              "In review",
                              "En revisión",
                            )}
                          </span>
                        ) : null}
                        {row.last_check && (
                          <span
                            className={statusPillClass({
                              tone: row.last_check.passed
                                ? "success"
                                : "danger",
                            })}
                          >
                            {row.last_check.passed
                              ? tri(lang, "Passou", "Passed", "Aprobada")
                              : tri(lang, "Falhou", "Failed", "Fallida")}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
              {next && (
                <li className="p-3">
                  <button
                    type="button"
                    className={consoleButtonClass({ className: "w-full" })}
                    disabled={more}
                    data-ui
                    onClick={() => void loadMore()}
                  >
                    {more && (
                      <LoaderCircle className="spin" size={14} aria-hidden />
                    )}
                    {tri(lang, "Mostrar mais", "Show more", "Mostrar más")}
                  </button>
                </li>
              )}
            </ul>
          )}
        </div>

        {/* The review beside the list on a wide screen. */}
        <div className="hidden min-w-0 lg:flex lg:min-h-[480px] lg:flex-col">
          {wide && item ? (
            item
          ) : (
            <p className="m-auto grid max-w-80 justify-items-center gap-2 p-6 text-center text-12 leading-normal text-muted">
              {tri(
                lang,
                "Escolha um item da fila para ver tudo o que a revisão precisa.",
                "Pick an item in the queue to see everything the review needs.",
                "Elige un elemento de la cola para ver todo lo que necesita la revisión.",
              )}
            </p>
          )}
        </div>
      </div>

      {!wide && (
        <CaseSheet
          open={Boolean(open)}
          lang={lang}
          onClose={() => onSelect(null)}
          returnFocus={rowRef}
        >
          {(close) =>
            open && (
              <ArcadeItem
                key={selected}
                lang={lang}
                kind={open.kind}
                id={open.id}
                summary={summaryFor(selected)}
                closeControl={close}
                onDecided={() => {
                  onSelect(null);
                  setCoverageKey((count) => count + 1);
                  void load(queue);
                }}
              />
            )
          }
        </CaseSheet>
      )}
    </div>
  );
}
