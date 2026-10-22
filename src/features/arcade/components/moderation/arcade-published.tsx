"use client";

import {
  Ban,
  CalendarClock,
  EyeOff,
  Flag,
  Layers3,
  LoaderCircle,
  Power,
  RefreshCw,
  RotateCcw,
  Search,
  type LucideIcon,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { LoadError } from "@/components/ui/load-error";
import { statusPillClass } from "@/components/ui/status-pill";
import {
  ARCADE_PUBLISHED_STATES,
  type ArcadePublishedItem,
  type ArcadePublishedPage,
  type ArcadePublishedState,
  type ArcadeReportHoldCaps,
  type ArcadeStaffCheckResult,
  type UrlCheck,
} from "@/features/arcade/contracts";
import { arcadeStoreHref } from "@/features/arcade/arcade-links";
import { ArcadeIcon } from "@/features/arcade/components/common/arcade-icon";
import { CaseSheet } from "@/features/moderation/components/case-sheet";
import { ConsoleSelect } from "@/features/moderation/components/console-select";
import {
  consoleButtonClass,
  consoleEmptyClass,
  consoleEyebrowClass,
  consoleFieldClass,
} from "@/features/moderation/components/console-classes";
import { useWideConsole } from "@/features/moderation/components/use-wide-console";
import { useNow } from "@/shared/hooks/use-now";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  ArcadeSignInAgain,
  signInNeedFor,
  type SignInNeed,
} from "../portal/sign-in-again";
import {
  arcadeStatusLabel,
  arcadeStatusTone,
  asciiUrl,
  cappedText,
  hiddenReasonLabel,
  rereviewSourceLabel,
} from "./arcade-labels";
import {
  arcadeAct,
  arcadeFailure,
  readArcadeAccess,
  readArcadeCoverage,
  readArcadePublished,
  type ArcadeAnswer,
  type ArcadeFailure,
} from "./arcade-request";
import { ArcadeRowSkeleton } from "./arcade-skeletons";
import { ArcadeTimeline } from "./arcade-timeline";
import { CheckDiff } from "./check-diff";
import { CheckDetails } from "./check-result";
import {
  ReleaseHoldAction,
  ReportHoldCapsPill,
  ReportHoldPill,
  reportHoldState,
  reportHoldText,
} from "./report-hold";
import { StaffActionDialog } from "./staff-action-dialog";

/** The mark of each state in the filter. */
const STATE_ICONS: Record<ArcadePublishedState, LucideIcon> = {
  all: Layers3,
  report_hidden: EyeOff,
  reported: Flag,
  suspended: Ban,
};

/** The list's state filter (0132), as its menu says each choice. */
export function publishedStateLabel(state: ArcadePublishedState, lang: UiLang) {
  switch (state) {
    case "report_hidden":
      return tri(
        lang,
        "Escondidos por denúncias",
        "Hidden by reports",
        "Ocultos por denuncias",
      );
    case "reported":
      return tri(
        lang,
        "Com denúncias abertas",
        "With open reports",
        "Con denuncias abiertas",
      );
    case "suspended":
      return tri(lang, "Suspensos", "Suspended", "Suspendidos");
    default:
      return uiText(lang).all;
  }
}

/**
 * The games players can reach, and what staff can do to them: read when the
 * live release was last reviewed, what changed since ("O que mudou"), its
 * last check ("Alterado desde a revisão" when the checker saw different
 * bytes), failing data events and the timeline; check it now, schedule a
 * re-review, suspend, restore, block it, or put back a game a report hold
 * hid (0132). The list narrows to a state: the games hidden by reports,
 * those with open reports, the suspended ones. Every read also says how
 * the report holds stand against their caps, whatever the filter, and a
 * cap that stopped them is said by a pill in the toolbar. The global kill,
 * which closes every game at once, is for admins.
 */
export function ArcadePublished({
  lang,
  actorRole,
  selected,
  onSelect,
}: {
  lang: UiLang;
  actorRole: "MODERATOR" | "ADMIN";
  /** The open game, by app id. */
  selected: string | null;
  onSelect: (appId: string | null) => void;
}) {
  const [items, setItems] = useState<ArcadePublishedItem[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [failure, setFailure] = useState<ArcadeFailure | null>(null);
  // The caps from the newest read, kept while a filter or a search reads
  // again, so the pill in the toolbar does not blink with the rows.
  const [caps, setCaps] = useState<ArcadeReportHoldCaps | null>(null);
  const [search, setSearch] = useState("");
  const [searched, setSearched] = useState("");
  const [state, setState] = useState<ArcadePublishedState>("all");
  const [more, setMore] = useState(false);
  const wide = useWideConsole();
  const rowRef = useRef<HTMLElement | null>(null);

  // The quarter a game falls overdue after, as the server counts it for the
  // coverage strip (`quarter_days`), read once here, so the strip and a
  // game's page never disagree about the same game. Until it lands, or if
  // it fails, a game says when it was last reviewed and nothing more.
  const [quarterDays, setQuarterDays] = useState<number | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void readArcadeCoverage(controller.signal)
      .catch(() => null)
      .then((answer) => {
        if (answer?.ok && !controller.signal.aborted)
          setQuarterDays(answer.data.quarter_days);
      });
    return () => controller.abort();
  }, []);

  const apply = useCallback(
    (answer: ArcadeAnswer<ArcadePublishedPage> | null) => {
      if (!answer) return;
      if (answer.ok) {
        setItems(answer.data.data);
        setNext(answer.data.next);
        setCaps(answer.data.report_holds ?? null);
        setFailure(null);
      } else setFailure(answer);
    },
    [],
  );
  const load = useCallback(
    async (term: string, filter: ArcadePublishedState) =>
      apply(await readArcadePublished(term, null, filter).catch(() => null)),
    [apply],
  );

  useEffect(() => {
    const controller = new AbortController();
    void readArcadePublished(searched, null, state, controller.signal)
      .catch(() => null)
      .then((answer) => apply(answer));
    return () => controller.abort();
  }, [apply, searched, state]);

  async function loadMore() {
    if (!next || more) return;
    setMore(true);
    const answer = await readArcadePublished(searched, next, state);
    setMore(false);
    if (answer.ok) {
      setItems((current) => [...(current ?? []), ...answer.data.data]);
      setNext(answer.data.next);
      setCaps(answer.data.report_holds ?? null);
    } else setFailure(answer);
  }

  // A game opened by its id from elsewhere (a case's "Ver no Arcade", the
  // account panel) may be older than the pages loaded here: it is read on
  // its own, by id, which the reader matches exactly.
  const [alone, setAlone] = useState<PublishedAlone | null>(null);
  const listed = items?.find((one) => one.app_id === selected) ?? null;
  const missing = Boolean(selected && items && !listed);
  useEffect(() => {
    if (!missing || !selected || alone?.id === selected) return;
    const controller = new AbortController();
    void readArcadePublished(selected, null, "all", controller.signal)
      .catch(() => null)
      .then((answer) => {
        if (!controller.signal.aborted) setAlone(aloneAfter(selected, answer));
      });
    return () => controller.abort();
  }, [missing, selected, alone?.id]);
  const readAloneAgain = (id: string) =>
    void readArcadePublished(id, null, "all")
      .catch(() => null)
      .then((answer) => setAlone(aloneAfter(id, answer)));
  const found = alone?.id === selected ? alone : null;
  const current = listed ?? found?.item ?? null;
  const notFound = missing && found !== null && !found.item;
  // A game read on its own is read again the same way after an action, and
  // the one on screen stays until the new read replaces it: dropping it
  // first would unmount the open game, and on a phone close its sheet.
  const onChanged = () => {
    void load(searched, state);
    if (!listed && found) readAloneAgain(found.id);
  };
  const detail = selected && current && (
    <PublishedGame
      key={selected}
      lang={lang}
      item={current}
      quarterDays={quarterDays}
      onChanged={onChanged}
    />
  );
  const notFoundLine =
    notFound &&
    (found?.failure ? (
      <div className="m-auto w-full max-w-80 p-6">
        <LoadError
          lang={lang}
          message={arcadeFailure(found.failure, lang)}
          onRetry={() => readAloneAgain(found.id)}
        />
      </div>
    ) : (
      <p
        className="m-auto max-w-80 p-6 text-center text-12 leading-normal text-muted"
        role="status"
      >
        {tri(
          lang,
          "Este jogo não está entre os publicados. Um jogo removido do Arcade não aparece aqui.",
          "This game is not among the published ones. A game removed from Arcade does not show here.",
          "Este juego no está entre los publicados. Un juego quitado de Arcade no aparece aquí.",
        )}
      </p>
    ));

  return (
    <div data-arcade-published>
      {actorRole === "ADMIN" && <GlobalKill lang={lang} />}
      {/* The search, then the filter with the caps' pill at the row's end,
          on a row of their own until the search leaves room beside them
          (`lg`). The pill lands with the first rows into space the row
          already had, so nothing drawn before it moves: not the list, not
          the pane, not the filter. */}
      <div className="grid min-w-0 gap-2 border-b border-line px-2.5 py-2 sm:px-3 lg:flex lg:items-center">
        <form
          role="search"
          className="flex min-w-0 flex-1 items-center gap-2 lg:max-w-md"
          onSubmit={(event) => {
            event.preventDefault();
            setItems(null);
            setSearched(search.trim());
          }}
        >
          <input
            type="search"
            className={cn(
              consoleFieldClass,
              "min-h-9 min-w-0 flex-1 py-1.5 pointer-coarse:min-h-10",
            )}
            value={search}
            maxLength={80}
            placeholder={tri(
              lang,
              "Buscar por nome ou endereço",
              "Search by name or address",
              "Buscar por nombre o dirección",
            )}
            aria-label={tri(
              lang,
              "Buscar jogos",
              "Search games",
              "Buscar juegos",
            )}
            onChange={(event) => setSearch(event.target.value)}
          />
          <button type="submit" className={consoleButtonClass()} data-ui>
            <Search size={14} aria-hidden />
            {uiText(lang).search}
          </button>
        </form>
        <div className="flex min-w-0 items-center gap-2 lg:flex-1">
          <ConsoleSelect
            label={tri(lang, "Estado", "State", "Estado")}
            value={state}
            options={ARCADE_PUBLISHED_STATES.map((one) => {
              const Mark = STATE_ICONS[one];
              return {
                value: one,
                label: publishedStateLabel(one, lang),
                icon: <Mark size={14} aria-hidden />,
              };
            })}
            onChange={(value) => {
              const picked = ARCADE_PUBLISHED_STATES.find(
                (one) => one === value,
              );
              if (!picked || picked === state) return;
              setItems(null);
              setState(picked);
            }}
          />
          <ReportHoldCapsPill caps={caps} lang={lang} className="ml-auto" />
        </div>
      </div>

      <div className="lg:grid lg:grid-cols-[minmax(320px,380px)_minmax(0,1fr)] xl:grid-cols-[400px_minmax(0,1fr)]">
        <div className="min-w-0 lg:border-r lg:border-line">
          {failure && !items ? (
            <div className="p-3 sm:p-4">
              <LoadError
                lang={lang}
                message={arcadeFailure(failure, lang)}
                onRetry={() => void load(searched, state)}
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
                {searched
                  ? tri(
                      lang,
                      "Nenhum jogo com esse nome ou endereço.",
                      "No game with that name or address.",
                      "Ningún juego con ese nombre o dirección.",
                    )
                  : state !== "all"
                    ? tri(
                        lang,
                        "Nenhum jogo neste estado.",
                        "No game in this state.",
                        "Ningún juego en este estado.",
                      )
                    : tri(
                        lang,
                        "Nenhum jogo publicado ainda.",
                        "No game published yet.",
                        "Ningún juego publicado aún.",
                      )}
              </p>
            </div>
          ) : (
            <ul className="m-0 grid min-w-0 list-none p-0">
              {items.map((row) => {
                const isCurrent = row.app_id === selected;
                const hold = reportHoldState(row);
                return (
                  <li
                    key={row.app_id}
                    className="min-w-0 border-b border-line last:border-b-0"
                  >
                    <button
                      type="button"
                      className={cn(
                        "grid w-full min-w-0 cursor-pointer grid-cols-[32px_minmax(0,1fr)_auto] items-center gap-x-3 px-3.5 py-2.5 text-left transition-colors duration-(--motion-quick)",
                        "focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-bright",
                        isCurrent ? "bg-hover" : "hover:bg-quiet-hover",
                      )}
                      aria-current={isCurrent || undefined}
                      data-ui
                      data-arcade-app={row.app_id}
                      onClick={(event) => {
                        rowRef.current = event.currentTarget;
                        onSelect(isCurrent && wide ? null : row.app_id);
                      }}
                    >
                      <ArcadeIcon src={row.icon_url} size={32} />
                      <span className="grid min-w-0 gap-0.5">
                        <span className="truncate text-13 font-semibold text-fg">
                          {row.name}
                        </span>
                        <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-11 text-muted">
                          <span className="truncate">arcade/{row.slug}</span>
                          {row.open_reports > 0 && (
                            <span className="text-warning">
                              {tri(
                                lang,
                                `· ${row.open_reports} ${row.open_reports === 1 ? "denúncia" : "denúncias"}`,
                                `· ${row.open_reports} ${row.open_reports === 1 ? "report" : "reports"}`,
                                `· ${row.open_reports} ${row.open_reports === 1 ? "denuncia" : "denuncias"}`,
                              )}
                            </span>
                          )}
                        </span>
                      </span>
                      <span className="flex flex-col items-end gap-1">
                        {hold === "applied" ? (
                          <ReportHoldPill state={hold} lang={lang} />
                        ) : (
                          <span
                            className={statusPillClass({
                              tone: arcadeStatusTone(row.status),
                            })}
                          >
                            {arcadeStatusLabel(row.status, lang)}
                          </span>
                        )}
                        {hold === "due" && (
                          <ReportHoldPill state={hold} lang={lang} />
                        )}
                        {row.changed_since_approval && (
                          <span
                            className={statusPillClass({ tone: "warning" })}
                          >
                            {tri(lang, "Alterado", "Changed", "Cambiado")}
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
        <div className="hidden min-w-0 lg:flex lg:min-h-[480px] lg:flex-col">
          {wide && detail ? (
            detail
          ) : wide && notFoundLine ? (
            notFoundLine
          ) : (
            <p className="m-auto max-w-80 p-6 text-center text-12 leading-normal text-muted">
              {tri(
                lang,
                "Escolha um jogo para ver o lançamento ao vivo, as verificações e o histórico.",
                "Pick a game to see its live release, its checks and its timeline.",
                "Elige un juego para ver su lanzamiento publicado, sus verificaciones y su historial.",
              )}
            </p>
          )}
        </div>
      </div>

      {!wide && (
        <CaseSheet
          open={Boolean(selected && (current || notFound))}
          lang={lang}
          onClose={() => onSelect(null)}
          returnFocus={rowRef}
        >
          {(close) =>
            current ? (
              <PublishedGame
                key={current.app_id}
                lang={lang}
                item={current}
                quarterDays={quarterDays}
                closeControl={close}
                onChanged={onChanged}
              />
            ) : (
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="flex justify-end px-4 pt-3">{close}</div>
                {notFoundLine}
              </div>
            )
          }
        </CaseSheet>
      )}
    </div>
  );
}

/** A game read on its own, by id: what came back, or why nothing did. */
type PublishedAlone = {
  id: string;
  item: ArcadePublishedItem | null;
  failure: ArcadeFailure | null;
};

/**
 * What a read of one game by id leaves on screen. Read again after an action,
 * a game already shown stays when the read fails, as the list keeps its rows;
 * only a first read that fails says so, with a way to try again.
 */
function aloneAfter(
  id: string,
  answer: ArcadeAnswer<ArcadePublishedPage> | null,
) {
  return (previous: PublishedAlone | null): PublishedAlone => {
    if (answer?.ok)
      return {
        id,
        item: answer.data.data.find((one) => one.app_id === id) ?? null,
        failure: null,
      };
    if (previous?.id === id && previous.item) return previous;
    return {
      id,
      item: null,
      failure: answer ?? { error: "network", reason: null, retryAfter: null },
    };
  };
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid min-w-0 gap-2.5">
      <h3 className={cn(consoleEyebrowClass, "m-0")}>{title}</h3>
      {children}
    </section>
  );
}

/** One published game: its state, its live release, its checks and what staff can do. */
export function PublishedGame({
  lang,
  item,
  quarterDays,
  onChanged,
  closeControl,
}: {
  lang: UiLang;
  item: ArcadePublishedItem;
  /** The server's quarter in days; null until the coverage read lands. */
  quarterDays: number | null;
  onChanged: () => void;
  closeControl?: ReactNode;
}) {
  const [check, setCheck] = useState<UrlCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [need, setNeed] = useState<SignInNeed | null>(null);
  const latest = check ?? item.last_check;
  const hold = reportHoldState(item);
  const hidden = hold
    ? reportHoldText(hold, item.report_hold, lang)
    : item.status === "hidden"
      ? hiddenReasonLabel(item.hidden_reason, lang)
      : null;

  async function checkNow() {
    if (!item.live_release_id || checking) return;
    setChecking(true);
    setError(null);
    setNeed(null);
    const answer = await arcadeAct<ArcadeStaffCheckResult>({
      do: "arcade_check",
      app_id: item.app_id,
      release_id: item.live_release_id,
      kind: "staff",
    });
    setChecking(false);
    if (!answer.ok) {
      setNeed(signInNeedFor(answer.reason));
      return setError(arcadeFailure(answer, lang));
    }
    setCheck(answer.data.check);
  }

  /** An `arcade_app` action, then the list read again. */
  const appAction =
    (action: "suspend" | "restore" | "schedule_rereview") =>
    async ({
      reason,
      note,
    }: {
      reason: string | null;
      note: string | null;
    }) => {
      const answer = await arcadeAct({
        do: "arcade_app",
        app_id: item.app_id,
        action,
        reason,
        note,
        report_ids: [],
      });
      if (answer.ok) onChanged();
      return answer;
    };

  const flag =
    (active: boolean) =>
    async ({ reason }: { reason: string | null }) => {
      const answer = await arcadeAct({
        do: "arcade_flag",
        level: "app",
        app_id: item.app_id,
        active,
        reason,
      });
      if (answer.ok) onChanged();
      return answer;
    };

  return (
    <article
      className="flex min-h-0 min-w-0 flex-1 flex-col"
      data-arcade-published-game={item.app_id}
    >
      <header className="flex-none border-b border-line px-4 pt-3 pb-3.5 sm:px-5">
        <div className="flex min-h-9 min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          {hold === "applied" ? (
            <ReportHoldPill state={hold} lang={lang} />
          ) : (
            <span
              className={statusPillClass({
                tone: arcadeStatusTone(item.status),
              })}
            >
              {arcadeStatusLabel(item.status, lang)}
            </span>
          )}
          {hold === "due" && <ReportHoldPill state={hold} lang={lang} />}
          {item.flagged && (
            <span className={statusPillClass({ tone: "danger" })}>
              {tri(lang, "Bloqueado", "Blocked", "Bloqueado")}
            </span>
          )}
          {item.changed_since_approval && (
            <span className={statusPillClass({ tone: "warning" })}>
              {tri(
                lang,
                "Alterado desde a revisão",
                "Changed since review",
                "Cambiado desde la revisión",
              )}
            </span>
          )}
          {closeControl && (
            <span className="ml-auto flex-none">{closeControl}</span>
          )}
        </div>
        <div className="mt-1.5 flex min-w-0 items-center gap-3">
          <ArcadeIcon src={item.icon_url} size={40} />
          <div className="grid min-w-0 gap-0.5">
            <h2 className="m-0 truncate text-17 leading-snug font-semibold text-fg">
              {item.name}
            </h2>
            {item.status === "listed" ? (
              <a
                href={arcadeStoreHref(lang, item.slug)}
                target="_blank"
                rel="noopener"
                className="truncate text-12 text-muted no-underline hover:text-brand-bright"
                data-ui
              >
                arcade/{item.slug}
              </a>
            ) : (
              <span className="truncate text-12 text-muted">
                arcade/{item.slug}
              </span>
            )}
          </div>
        </div>
        {hidden && (
          <p
            className="m-0 mt-2 text-12 leading-normal text-warning"
            data-hidden-reason={hold ? "reports" : item.hidden_reason}
          >
            {hidden}
          </p>
        )}
        {item.live_release_id && (
          <ReviewAge item={item} quarterDays={quarterDays} lang={lang} />
        )}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="grid min-w-0 content-start gap-6 px-4 py-4 sm:px-5">
          <div className="flex min-w-0 flex-wrap gap-2">
            {hold && (
              <ReleaseHoldAction
                lang={lang}
                appId={item.app_id}
                state={hold}
                reports={null}
                onDone={onChanged}
              />
            )}
            <button
              type="button"
              className={consoleButtonClass({ size: "sm" })}
              disabled={!item.live_release_id || checking}
              data-ui
              onClick={() => void checkNow()}
            >
              {checking ? (
                <LoaderCircle className="spin" size={13} aria-hidden />
              ) : (
                <RefreshCw size={13} aria-hidden />
              )}
              {tri(lang, "Verificar agora", "Check now", "Verificar ahora")}
            </button>
            <StaffActionDialog
              lang={lang}
              trigger={
                <button
                  type="button"
                  className={consoleButtonClass({ size: "sm" })}
                  data-ui
                >
                  <CalendarClock size={13} aria-hidden />
                  {tri(
                    lang,
                    "Agendar re-revisão",
                    "Schedule a re-review",
                    "Programar nueva revisión",
                  )}
                </button>
              }
              title={tri(
                lang,
                "Agendar uma re-revisão?",
                "Schedule a re-review?",
                "¿Programar una nueva revisión?",
              )}
              description={tri(
                lang,
                "O jogo entra na fila de re-revisões, para outra pessoa da equipe jogar e decidir, de preferência por outra saída da VPN.",
                "The game joins the re-review queue, for someone else on the team to play and decide, ideally through another VPN exit.",
                "El juego entra en la cola de nuevas revisiones, para que otra persona del equipo juegue y decida, de preferencia por otra salida de la VPN.",
              )}
              confirm={tri(lang, "Agendar", "Schedule", "Programar")}
              reasonLabel={tri(lang, "Por quê", "Why", "Por qué")}
              withNote
              onConfirm={appAction("schedule_rereview")}
            />
            {item.status === "suspended" ? (
              <StaffActionDialog
                lang={lang}
                trigger={
                  <button
                    type="button"
                    className={consoleButtonClass({
                      size: "sm",
                      tone: "primary",
                    })}
                    data-ui
                  >
                    <RotateCcw size={13} aria-hidden />
                    {tri(lang, "Restaurar", "Restore", "Restablecer")}
                  </button>
                }
                title={tri(
                  lang,
                  "Restaurar o jogo?",
                  "Restore the game?",
                  "¿Restablecer el juego?",
                )}
                description={tri(
                  lang,
                  "O jogo volta a abrir para os jogadores. Restaurar exige uma sessão iniciada com passkey.",
                  "Players can open the game again. Restoring needs a session signed in with a passkey.",
                  "Los jugadores pueden volver a abrir el juego. Restablecer requiere una sesión iniciada con passkey.",
                )}
                confirm={tri(lang, "Restaurar", "Restore", "Restablecer")}
                reasonLabel={tri(
                  lang,
                  "Motivo, que o desenvolvedor lê",
                  "Reason, which the developer reads",
                  "Motivo, que lee el desarrollador",
                )}
                withNote
                onConfirm={appAction("restore")}
              />
            ) : item.status !== "removed" ? (
              <StaffActionDialog
                lang={lang}
                tone="danger"
                trigger={
                  <button
                    type="button"
                    className={consoleButtonClass({
                      size: "sm",
                      tone: "danger",
                    })}
                    data-ui
                  >
                    <Ban size={13} aria-hidden />
                    {tri(lang, "Suspender", "Suspend", "Suspender")}
                  </button>
                }
                title={tri(
                  lang,
                  "Suspender o jogo?",
                  "Suspend the game?",
                  "¿Suspender el juego?",
                )}
                description={tri(
                  lang,
                  "Ninguém mais abre o jogo, e as partidas em andamento fecham em até um minuto. O desenvolvedor é avisado, sem saber quem decidiu.",
                  "Nobody can open the game any more, and running plays close within a minute. The developer is told, without learning who decided.",
                  "Nadie más puede abrir el juego, y las partidas en curso se cierran en menos de un minuto. Se avisa al desarrollador, sin saber quién decidió.",
                )}
                confirm={tri(lang, "Suspender", "Suspend", "Suspender")}
                reasonLabel={tri(
                  lang,
                  "Motivo, que o desenvolvedor lê",
                  "Reason, which the developer reads",
                  "Motivo, que lee el desarrollador",
                )}
                reasonRequired
                withNote
                onConfirm={appAction("suspend")}
              />
            ) : null}
            <StaffActionDialog
              lang={lang}
              tone={item.flagged ? "primary" : "danger"}
              trigger={
                <button
                  type="button"
                  className={consoleButtonClass({
                    size: "sm",
                    tone: item.flagged ? "neutral" : "danger",
                  })}
                  data-ui
                >
                  <Flag size={13} aria-hidden />
                  {item.flagged
                    ? tri(
                        lang,
                        "Retirar bloqueio",
                        "Clear the block",
                        "Quitar el bloqueo",
                      )
                    : uiText(lang).block}
                </button>
              }
              title={
                item.flagged
                  ? tri(
                      lang,
                      "Retirar o bloqueio?",
                      "Clear the block?",
                      "¿Quitar el bloqueo?",
                    )
                  : tri(
                      lang,
                      "Bloquear o jogo agora?",
                      "Block the game now?",
                      "¿Bloquear el juego ahora?",
                    )
              }
              description={
                item.flagged
                  ? tri(
                      lang,
                      "O jogo volta a abrir, se nada mais o impedir. Retirar um bloqueio exige uma sessão com passkey.",
                      "The game opens again, if nothing else stops it. Clearing a block needs a passkey session.",
                      "El juego vuelve a abrir, si nada más lo impide. Quitar un bloqueo requiere una sesión con passkey.",
                    )
                  : tri(
                      lang,
                      "O interruptor de emergência deste jogo: abrir o jogo e pedir identidade param na hora, e as partidas fecham em até um minuto.",
                      "This game's kill switch: launches and identity stop at once, and running plays close within a minute.",
                      "El interruptor de emergencia de este juego: abrir el juego y pedir identidad paran al instante, y las partidas se cierran en menos de un minuto.",
                    )
              }
              confirm={
                item.flagged
                  ? tri(
                      lang,
                      "Retirar bloqueio",
                      "Clear the block",
                      "Quitar el bloqueo",
                    )
                  : uiText(lang).block
              }
              reasonLabel={
                item.flagged
                  ? uiText(lang).reason
                  : tri(
                      lang,
                      "Motivo, que o desenvolvedor lê",
                      "Reason, which the developer reads",
                      "Motivo, que lee el desarrollador",
                    )
              }
              onConfirm={flag(!item.flagged)}
            />
          </div>
          {error && (
            <div className="grid gap-2">
              <p
                className="m-0 text-12 leading-normal text-danger"
                role="alert"
              >
                {error}
              </p>
              {need && <ArcadeSignInAgain lang={lang} need={need} />}
            </div>
          )}

          <Block
            title={tri(
              lang,
              "Lançamento ao vivo",
              "Live release",
              "Lanzamiento en vivo",
            )}
          >
            {item.entry_url ? (
              <code className="block rounded-6 bg-inset px-2.5 py-2 font-mono text-12 break-all text-fg">
                {cappedText(asciiUrl(item.entry_url), 512)}
              </code>
            ) : (
              <p className="m-0 text-12 text-muted">
                {tri(
                  lang,
                  "Nenhum lançamento no ar.",
                  "No release is live.",
                  "Ningún lanzamiento en vivo.",
                )}
              </p>
            )}
          </Block>

          {item.live_release_id && latest && (
            <CheckDiff
              lang={lang}
              releaseId={item.live_release_id}
              refreshKey={check?.id}
              headingId={`arcade-published-${item.app_id}-diff`}
              className="gap-2.5"
            />
          )}

          <Block
            title={tri(
              lang,
              "Última verificação",
              "Last check",
              "Última verificación",
            )}
          >
            {latest ? (
              <CheckDetails check={latest} lang={lang} staff />
            ) : (
              <p className="m-0 text-12 text-muted">
                {tri(
                  lang,
                  "Nenhuma verificação ainda.",
                  "No check yet.",
                  "Ninguna verificación aún.",
                )}
              </p>
            )}
          </Block>

          <Block
            title={tri(
              lang,
              "Eventos de dados",
              "Data events",
              "Eventos de datos",
            )}
          >
            <p
              className={cn(
                "m-0 text-13",
                item.data_events.failed > 0 ? "text-danger" : "text-dim",
              )}
            >
              {tri(
                lang,
                `${item.data_events.pending} na fila · ${item.data_events.failed} com falha`,
                `${item.data_events.pending} pending · ${item.data_events.failed} failed`,
                `${item.data_events.pending} en cola · ${item.data_events.failed} con fallo`,
              )}
            </p>
          </Block>

          <Block
            title={tri(
              lang,
              "Histórico do jogo",
              "The game's timeline",
              "Historial del juego",
            )}
          >
            <ArcadeTimeline events={item.timeline} lang={lang} staff />
          </Block>
        </div>
      </div>
    </article>
  );
}

/**
 * Whether a game is overdue for the quarter, by the rule the coverage strip's
 * figures are counted with (`arcade_rereview_coverage`): never reviewed, or
 * last reviewed more than `quarterDays` ago, to the millisecond rather than
 * in whole days, so a game is overdue here exactly when it is there.
 */
export function overdueForQuarter(
  lastReviewedAt: string | null,
  quarterDays: number,
  now: number,
) {
  if (!lastReviewedAt) return true;
  return now - Date.parse(lastReviewedAt) > quarterDays * 86_400_000;
}

/**
 * When a person last vouched for the live release, whether that is past the
 * quarter (once the server's quarter is known), and a re-review waiting with
 * why.
 */
function ReviewAge({
  item,
  quarterDays,
  lang,
}: {
  item: ArcadePublishedItem;
  quarterDays: number | null;
  lang: UiLang;
}) {
  const now = useNow();
  const days = item.last_reviewed_at
    ? Math.max(
        0,
        Math.floor((now - Date.parse(item.last_reviewed_at)) / 86_400_000),
      )
    : null;
  const overdue =
    quarterDays !== null &&
    overdueForQuarter(item.last_reviewed_at, quarterDays, now);
  const source = item.rereview
    ? rereviewSourceLabel(item.rereview.source, lang)
    : null;
  return (
    <p
      className="m-0 mt-2 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-12 text-muted"
      data-review-age={days ?? "never"}
    >
      <span>
        {days === null
          ? tri(
              lang,
              "Sem revisão registrada",
              "No review recorded",
              "Sin revisión registrada",
            )
          : days === 0
            ? tri(
                lang,
                "Última revisão hoje",
                "Last reviewed today",
                "Última revisión hoy",
              )
            : days === 1
              ? tri(
                  lang,
                  "Última revisão há 1 dia",
                  "Last reviewed 1 day ago",
                  "Última revisión hace 1 día",
                )
              : tri(
                  lang,
                  `Última revisão há ${days} dias`,
                  `Last reviewed ${days} days ago`,
                  `Última revisión hace ${days} días`,
                )}
      </span>
      {overdue && (
        <span className={statusPillClass({ tone: "warning" })}>
          {tri(
            lang,
            "Atrasado para o trimestre",
            "Overdue for the quarter",
            "Atrasado para el trimestre",
          )}
        </span>
      )}
      {item.rereview && (
        <span
          className={statusPillClass({ tone: "brand" })}
          data-rereview-source={item.rereview.source}
        >
          {source
            ? tri(
                lang,
                `Re-revisão na fila · ${source}`,
                `Re-review waiting · ${source}`,
                `Nueva revisión en cola · ${source}`,
              )
            : tri(
                lang,
                "Re-revisão na fila",
                "Re-review waiting",
                "Nueva revisión en cola",
              )}
        </span>
      )}
    </p>
  );
}

/**
 * The global kill: every game stops at once. Admins only, as the database
 * holds too; clearing it needs a passkey session, setting it never waits.
 */
function GlobalKill({ lang }: { lang: UiLang }) {
  const [active, setActive] = useState<boolean | null>(null);
  // The read of the switch's state failed. The switch is offered anyway,
  // to turn on: setting it again changes nothing, and an emergency is never
  // blocked by a read (`arcade.md` 10.2).
  const [unknown, setUnknown] = useState(false);
  const [reading, setReading] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void readArcadeAccess(controller.signal)
      .catch(() => null)
      .then((answer) => {
        if (answer?.ok) {
          setActive(answer.data.global_kill);
          setUnknown(false);
        } else if (!controller.signal.aborted) setUnknown(true);
      });
    return () => controller.abort();
  }, [reading]);

  if (active === null && !unknown)
    return (
      <div
        className="flex min-h-14 items-center border-b border-line px-3.5"
        aria-hidden
      >
        <span className="skeleton-block h-3.5 w-64 max-w-full" />
      </div>
    );

  return (
    <div
      className={cn(
        "flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 border-b px-3.5 py-3",
        active ? "border-danger/40 bg-danger/8" : "border-line",
      )}
      data-arcade-global-kill={active || undefined}
    >
      <Power
        size={16}
        className={active ? "text-danger" : "text-muted"}
        aria-hidden
      />
      <p className="m-0 min-w-0 flex-1 text-13 text-dim">
        {active === null
          ? tri(
              lang,
              "Não deu para ler o estado do bloqueio geral. Ligar de novo não muda nada se ele já estiver ligado.",
              "The global kill's state could not be read. Turning it on again changes nothing if it is already on.",
              "No se pudo leer el estado del bloqueo general. Activarlo de nuevo no cambia nada si ya está activo.",
            )
          : active
            ? tri(
                lang,
                "O bloqueio geral está ativo: nenhum jogo do Arcade abre.",
                "The global kill is on: no Arcade game opens.",
                "El bloqueo general está activo: ningún juego de Arcade abre.",
              )
            : tri(
                lang,
                "Bloqueio geral: fecha todos os jogos do Arcade de uma vez.",
                "Global kill: closes every Arcade game at once.",
                "Bloqueo general: cierra todos los juegos de Arcade a la vez.",
              )}
      </p>
      {active === null && (
        <button
          type="button"
          className={consoleButtonClass({ size: "sm" })}
          data-ui
          onClick={() => setReading((count) => count + 1)}
        >
          <RefreshCw size={13} aria-hidden />
          {tri(lang, "Tentar de novo", "Try again", "Intentar de nuevo")}
        </button>
      )}
      <StaffActionDialog
        lang={lang}
        tone={active ? "primary" : "danger"}
        trigger={
          <button
            type="button"
            className={consoleButtonClass({
              size: "sm",
              tone: active ? "neutral" : "danger",
            })}
            data-ui
          >
            {active
              ? tri(
                  lang,
                  "Desligar bloqueio geral",
                  "Turn the global kill off",
                  "Desactivar bloqueo general",
                )
              : tri(
                  lang,
                  "Ligar bloqueio geral",
                  "Turn the global kill on",
                  "Activar bloqueo general",
                )}
          </button>
        }
        title={
          active
            ? tri(
                lang,
                "Desligar o bloqueio geral?",
                "Turn the global kill off?",
                "¿Desactivar el bloqueo general?",
              )
            : tri(
                lang,
                "Fechar todos os jogos?",
                "Close every game?",
                "¿Cerrar todos los juegos?",
              )
        }
        description={
          active
            ? tri(
                lang,
                "Os jogos voltam a abrir, cada um conforme o próprio estado. Exige uma sessão com passkey.",
                "Games open again, each according to its own state. Needs a passkey session.",
                "Los juegos vuelven a abrir, cada uno según su propio estado. Requiere una sesión con passkey.",
              )
            : tri(
                lang,
                "Nenhum jogo abre e nenhuma identidade é emitida a partir de agora, e as partidas em andamento fecham em até um minuto.",
                "From now on no game opens and no identity is issued, and running plays close within a minute.",
                "A partir de ahora ningún juego abre ni se emite identidad, y las partidas en curso se cierran en menos de un minuto.",
              )
        }
        confirm={
          active
            ? tri(lang, "Desligar", "Turn off", "Desactivar")
            : tri(lang, "Fechar todos", "Close them all", "Cerrar todos")
        }
        reasonLabel={uiText(lang).reason}
        reasonRequired={!active}
        onConfirm={async ({ reason }) => {
          const answer = await arcadeAct({
            do: "arcade_flag",
            level: "global",
            app_id: null,
            active: !active,
            reason,
          });
          if (answer.ok) {
            setActive(!active);
            setUnknown(false);
          }
          return answer;
        }}
      />
    </div>
  );
}
