"use client";

import { Keyboard } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { pageHeadingClass } from "@/components/shared/page-sections";
import { loadRichText } from "@/components/shared/rich-text/lazy-rich-text";
import { statusPillClass } from "@/components/ui/status-pill";
import { tabBarClass, tabClass, tabCountClass } from "@/components/ui/tabs";
import { Tooltip } from "@/components/ui/tooltip";
import { moderationRoleLabel } from "@/features/moderation/moderation";
import {
  addressBase,
  addressCase,
  chosenAfterRead,
  parseQueueState,
  queueSearch,
  stillOnTheirWay,
  type ChosenCase,
  type ModerationView,
  type QueueState,
} from "@/features/moderation/queue-filters";
import { trailingCall } from "@/features/moderation/trailing-call";
import type { ModerationConsoleData } from "@/features/moderation/server/console-read";
import type { ModerationParty } from "@/features/moderation/types";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { ArcadeView } from "@/features/arcade/components/moderation/arcade-view";
import { AccountsView } from "./account-panel";
import { AuditLog } from "./audit-log";
import { consoleIconButtonClass } from "./console-classes";
import {
  ViewSkeleton,
  consoleFrameClass,
  consoleHeaderClass,
  consolePageClass,
} from "./console-skeletons";
import { seedOpenReportCount, useOpenReportCount } from "./open-reports";
import { QueueView } from "./queue-view";
import { TriageHelp } from "./triage-help";

// The comments' renderer, for the reported comments and the accounts' texts
// the console draws: asked for as soon as the console's code is read in the
// browser, so a console opened from a link, or a case read later through the
// router, usually draws its comment at once. One that comes before it is a
// placeholder line until it does (`RichText`).
if (typeof window !== "undefined") loadRichText().catch(() => {});

/**
 * The moderation console: its title, the four views (reports, accounts,
 * audit, Arcade) and what they share, the open count in the tab's title and
 * the keyboard's "?" panel.
 *
 * Each view reads what it draws. Switching view asks the page for that view
 * (a soft navigation, with its skeleton until the read lands), and a view
 * already visited keeps what it had: a note half written on a case, an
 * account search. The 1666-line component this replaces drew all three from
 * one read of everything.
 */
export function ModerationConsole({
  lang,
  state,
  data,
  me,
}: {
  lang: UiLang;
  /** The address as the server read it. */
  state: QueueState;
  data: ModerationConsoleData;
  /** The reader, as a party on what they decide before the server says so. */
  me: NonNullable<ModerationParty>;
}) {
  const pathname = usePathname();
  const router = useRouter();
  // The address as the router has it now, which can be ahead of `state`,
  // the one the server last read.
  const search = useSearchParams();
  const live = parseQueueState(search);
  const [navigating, startNavigation] = useTransition();
  // Address changes that read nothing the reader waits on (the account
  // search's term), without dimming the queue.
  const [, startAddress] = useTransition();
  const mainRef = useRef<HTMLElement>(null);
  const queueRef = useRef<HTMLElement>(null);
  const { actorRole, viewerId } = data;

  /**
   * Which of the three jobs is on screen. In the address, so a reload, a link
   * and the loading skeleton all land on the same one; it changes at once on
   * a click, and the view's read follows.
   */
  const [view, setView] = useState<ModerationView>(state.view);
  const [lastView, setLastView] = useState(state.view);
  if (state.view !== lastView) {
    setLastView(state.view);
    setView(state.view);
  }
  const [visited, setVisited] = useState<Set<ModerationView>>(
    () => new Set([state.view]),
  );
  if (!visited.has(view)) setVisited(new Set(visited).add(view));

  // What each view last read. A read of one view carries nothing for the
  // others, and a view visited before keeps drawing what it had.
  const [queue, setQueue] = useState(data.queue);
  const queueRead = Boolean(data.queue && data.queue !== queue);
  if (queueRead) setQueue(data.queue);

  // The case open beside the queue: the one the address names, or the one
  // the reader just picked until the address says it (drawn at once from
  // its row while the router reads it). Every address the console builds
  // carries the pick; once it was sent, an address that moved without it,
  // or a read that landed without it, means another navigation (the back
  // button, a link) took its place, and the address is the truth again.
  // Not when the address is one that was on screen or on its way when the
  // pick was sent (`behind`): what lands for it was asked for before.
  const addressKey = addressCase(
    live,
    (data.queue ?? queue)?.selected?.key ?? null,
  );
  const address = search.toString();
  const [lastAddress, setLastAddress] = useState(address);
  const addressMoved = address !== lastAddress;
  if (addressMoved) setLastAddress(address);
  const [chosen, setChosen] = useState<ChosenCase>(null);
  const settled = chosenAfterRead(chosen, addressKey, {
    read: queueRead,
    moved: addressMoved,
    address,
  });
  if (settled !== chosen) setChosen(settled);
  const selectedKey = settled ? settled.key : addressKey;
  const [audit, setAudit] = useState(data.audit);
  if (data.audit && data.audit !== audit) setAudit(data.audit);

  const [searched, setSearched] = useState(state.q);
  const [helpOpen, setHelpOpen] = useState(false);

  /** The address for the console with some of it changed. */
  const base = addressBase(live, settled);
  const addressFor = useCallback(
    (next: Partial<QueueState>) =>
      `${pathname}${queueSearch({ ...base, view, q: searched, ...next })}`,
    [pathname, base, view, searched],
  );
  // For a write that waits: the address as it is when the write is made.
  const addressNow = useRef(addressFor);
  useEffect(() => {
    addressNow.current = addressFor;
  });

  // The address on screen, and the ones handed to the router that are not
  // yet, oldest first: what a pick is sent over (`ChosenCase.behind`).
  const shown = useRef(address);
  const sending = useRef<readonly string[]>([]);
  useEffect(() => {
    shown.current = address;
    sending.current = stillOnTheirWay(sending.current, address);
  }, [address]);
  /**
   * An address being handed to the router, noted as on its way. Refreshes
   * are not noted: they read an address that is on screen or on its way.
   */
  const onItsWay = useCallback((href: string) => {
    const at = href.indexOf("?");
    // A few at most are ever in flight; the cap is for ones that never land.
    sending.current = [
      ...sending.current,
      at < 0 ? "" : href.slice(at + 1),
    ].slice(-16);
    return href;
  }, []);
  const behindNow = useCallback(() => [shown.current, ...sending.current], []);

  // Opening a case writes it into the address, which the router reads. A
  // keyboard step waits until the stepping stops (`trailingCall`), so
  // holding j reads the console once, not once per row. Made in an effect,
  // since it writes the address as it is when it runs (`addressNow`).
  const [, startSelect] = useTransition();
  const caseWriter = useRef<CaseWriter | null>(null);
  useEffect(() => {
    const writer = trailingCall<string | null>(KEY_STEP_MS, (key) => {
      const behind = behindNow();
      setChosen((current) =>
        current && current.key === key ? { key, sent: true, behind } : current,
      );
      startSelect(() =>
        router.replace(
          onItsWay(addressNow.current({ caseKey: key, report: null })),
          { scroll: false },
        ),
      );
    });
    caseWriter.current = writer;
    return () => {
      writer.cancel();
      if (caseWriter.current === writer) caseWriter.current = null;
    };
  }, [router, onItsWay, behindNow]);

  // Back and Forward bring an address back from the history, and that
  // address is the truth: the pick, a step still waiting to be written and
  // the addresses noted as on their way all belong to the page left. Kept,
  // a pick held on over an address it was sent over (`behind`) even when
  // the history brought that address back, and a navigation the router
  // dropped stayed in `sending`, to be counted in every pick after it.
  // Only the router's own entries: it ignores one without its state (a
  // fragment link's), which changes nothing on screen.
  useEffect(() => {
    function restored(event: PopStateEvent) {
      if (!event.state) return;
      sending.current = [];
      caseWriter.current?.cancel();
      setChosen(null);
    }
    window.addEventListener("popstate", restored);
    return () => window.removeEventListener("popstate", restored);
  }, []);

  // A case replaces the address's history entry (`router.replace`) where a
  // filter, a tab or a page adds one (`navigate`, `router.push`): Back leaves
  // the cases looked at and returns to the filters before, rather than
  // walking back through every case opened.
  function chooseCase(key: string | null, how: "now" | "step") {
    setChosen({ key, sent: how === "now" });
    if (how === "step") caseWriter.current?.schedule(key);
    else caseWriter.current?.now(key);
  }

  // Every filter, both pagers and the view write to the same URL, so a
  // moderator can hand a colleague the address bar and land them on the
  // exact same place.
  function navigate(next: Partial<QueueState>) {
    // A step still waiting rides on this address (it is built over the
    // pick), so it is not written again after it.
    if (caseWriter.current?.waiting()) {
      caseWriter.current.cancel();
      if (settled) setChosen({ ...settled, sent: true, behind: behindNow() });
    }
    startNavigation(() =>
      router.push(onItsWay(addressFor(next)), { scroll: false }),
    );
  }

  function switchView(next: ModerationView) {
    if (next === view) return;
    setView(next);
    navigate({ view: next });
  }

  /** The author panel's "Ver em Contas": the accounts view, already searched. */
  function openAccount(handle: string) {
    setSearched(handle);
    setView("accounts");
    navigate({ view: "accounts", q: handle });
  }

  /** A case opened from the audit log, in whatever state it is in now. */
  function openReport(reportId: string) {
    caseWriter.current?.cancel();
    setChosen(null);
    setView("reports");
    navigate({ view: "reports", report: reportId, caseKey: null });
  }

  // An address that named a report (an audit line, an older link) opened
  // its case: the address says the case from now on. Once per such read, so
  // a case opened afterwards is not sent back to it.
  const canonical = useRef<string | null>(null);
  const mappedKey = queue?.selected?.key ?? null;
  useEffect(() => {
    const read =
      state.report && mappedKey ? `${state.report}>${mappedKey}` : null;
    if (!read || canonical.current === read) return;
    canonical.current = read;
    startSelect(() =>
      router.replace(
        onItsWay(addressFor({ caseKey: mappedKey, report: null })),
        { scroll: false },
      ),
    );
  }, [state.report, mappedKey, addressFor, router, onItsWay]);

  // "(12) Moderação · uloggd": the tab says what is waiting. Seeded before
  // the poll's own first effect runs, so opening the console asks for
  // nothing it was just sent.
  const openTotal = queue?.openReports ?? null;
  useEffect(() => {
    if (openTotal !== null) seedOpenReportCount(openTotal);
  }, [openTotal]);
  const polled = useOpenReportCount(true);
  // Compared with what the server last read rather than with what this
  // session has decided since, or every decision would look like news until
  // the next poll.
  const arrived =
    polled !== null && openTotal !== null ? Math.max(0, polled - openTotal) : 0;
  const pageTitle = tri(lang, "Moderação", "Moderation", "Moderación");
  const shownOpen = polled ?? openTotal ?? 0;
  useEffect(() => {
    const base = `${pageTitle} · uloggd`;
    document.title =
      shownOpen > 0 ? `(${shownOpen.toLocaleString(lang)}) ${base}` : base;
  }, [shownOpen, pageTitle, lang]);

  // The days of the overview are counted in the moderator's own time zone:
  // "resolvidos hoje" in UTC turned over at nine in the evening in Brazil.
  useEffect(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (zone)
      document.cookie = `moderation-tz=${encodeURIComponent(zone)}; path=/; max-age=31536000; samesite=lax`;
  }, []);

  // The server-drawn console looks the same before hydration, when no key
  // does anything yet. This says the handlers are in, for the specs that
  // press keys, the way the catalogue search page does.
  useEffect(() => {
    mainRef.current?.setAttribute("data-hydrated", "true");
  }, []);

  const sections: [ModerationView, string, number | null][] = [
    [
      "reports",
      tri(lang, "Denúncias", "Reports", "Denuncias"),
      queue?.overview?.open_cases ?? null,
    ],
    ["accounts", tri(lang, "Contas", "Accounts", "Cuentas"), null],
    // The log is a record, not work: it carries no count to clear.
    ["audit", tri(lang, "Auditoria", "Audit log", "Auditoría"), null],
    // Its queue reads itself, in the view: no count before it is opened.
    ["arcade", "Arcade", null],
  ];

  return (
    // The same page as its loading state (moderation/loading.tsx).
    <main ref={mainRef} className={consolePageClass} data-moderation>
      <div className={consoleFrameClass(view)}>
        {/* Pulled up by what centring the title in the sections' height
            adds, as its placeholder is (`consoleHeaderClass`). */}
        <header className={consoleHeaderClass}>
          {/* The title every in-app page opens with, in the console's own
              row, which the sections share from `lg`: the row keeps its
              height, so the queue below does not move. */}
          <h1
            className={cn(
              pageHeadingClass,
              "flex min-h-10.5 items-center sm:min-h-12",
            )}
          >
            {pageTitle}
          </h1>
          {/* Who you are, because what the buttons will let you do depends on it. */}
          <span
            className={statusPillClass({
              tone: actorRole === "ADMIN" ? "brand" : "neutral",
            })}
          >
            {moderationRoleLabel(actorRole, lang)}
          </span>
          {/* Everywhere, a tablet with a keyboard included: it used to show
              only on a fine pointer, where most tablets never are. */}
          <Tooltip
            label={tri(
              lang,
              "Atalhos do teclado (?)",
              "Keyboard shortcuts (?)",
              "Atajos de teclado (?)",
            )}
          >
            <button
              type="button"
              className={consoleIconButtonClass("ml-auto lg:order-last")}
              aria-label={tri(
                lang,
                "Atalhos do teclado",
                "Keyboard shortcuts",
                "Atajos de teclado",
              )}
              data-ui
              onClick={() => setHelpOpen(true)}
            >
              <Keyboard size={17} aria-hidden />
            </button>
          </Tooltip>
          <nav
            className={tabBarClass({
              className:
                "order-last w-full border-b-0 lg:order-none lg:ml-4 lg:w-auto",
            })}
            aria-label={tri(lang, "Seções", "Sections", "Secciones")}
          >
            {sections.map(([id, label, count]) => (
              <button
                type="button"
                key={id}
                aria-current={view === id || undefined}
                className={tabClass()}
                data-ui
                onClick={() => switchView(id)}
              >
                {label}
                {count !== null && count > 0 && (
                  <b className={tabCountClass()}>
                    {count.toLocaleString(lang)}
                  </b>
                )}
              </button>
            ))}
          </nav>
        </header>

        {queue ? (
          <QueueView
            lang={lang}
            state={state}
            selectedKey={selectedKey}
            addressKey={addressKey}
            choosing={Boolean(settled)}
            onChoose={chooseCase}
            data={queue}
            hidden={view !== "reports"}
            actorRole={actorRole}
            viewerId={viewerId}
            me={me}
            navigating={navigating}
            arrived={arrived}
            dialogOpen={helpOpen}
            addressFor={addressFor}
            onNavigate={navigate}
            onRefresh={() => startNavigation(() => router.refresh())}
            onAccounts={openAccount}
            onAudit={() => switchView("audit")}
            onHelp={() => setHelpOpen(true)}
            sectionRef={queueRef}
          />
        ) : (
          view === "reports" && <PendingSection view="reports" />
        )}

        {visited.has("accounts") && (
          <AccountsView
            lang={lang}
            actorRole={actorRole}
            viewerId={viewerId}
            data={data.accounts}
            searched={state.q}
            hidden={view !== "accounts"}
            onSearched={(term) => {
              setSearched(term);
              // The term belongs in the address bar so the view can be handed
              // over. Through the router: rewriting the address behind its
              // back made it render its cached page for that address and
              // drop a read on its way (see queue-view.tsx).
              startAddress(() =>
                router.replace(onItsWay(addressFor({ q: term })), {
                  scroll: false,
                }),
              );
            }}
          />
        )}

        {audit ? (
          <AuditLog
            lang={lang}
            actions={audit.actions}
            staff={audit.staff}
            filters={{ by: state.by, action: state.action, who: state.who }}
            page={audit.auditPage}
            pageCount={audit.auditPageCount}
            total={audit.auditTotal}
            busy={navigating}
            hidden={view !== "audit"}
            onGo={(next) => navigate({ audit: next })}
            onFilter={(next) => navigate({ ...next, audit: 1 })}
            onOpenReport={openReport}
          />
        ) : (
          view === "audit" && <PendingSection view="audit" />
        )}

        {visited.has("arcade") && (
          <ArcadeView
            lang={lang}
            actorRole={actorRole}
            tab={live.arcade}
            item={live.item}
            app={live.app}
            hidden={view !== "arcade"}
            onAddress={(next) =>
              // Reads nothing on the server: the view reads its own data,
              // so the address follows without dimming anything.
              startAddress(() =>
                router.replace(onItsWay(addressFor(next)), { scroll: false }),
              )
            }
          />
        )}
      </div>

      <TriageHelp open={helpOpen} onOpenChange={setHelpOpen} lang={lang} />
    </main>
  );
}

/**
 * How long keyboard steps through the queue wait before the case they stop
 * on is written into the address (and read).
 */
const KEY_STEP_MS = 250;

type CaseWriter = ReturnType<typeof trailingCall<string | null>>;

/** A view switched to before its read arrives: its own shape, waiting. */
function PendingSection({ view }: { view: ModerationView }) {
  return (
    <section
      className={cn(
        "grid min-w-0 content-start gap-3",
        view === "reports" && "lg:flex lg:min-h-0 lg:flex-1 lg:flex-col",
      )}
      aria-busy="true"
    >
      <ViewSkeleton view={view} />
    </section>
  );
}
