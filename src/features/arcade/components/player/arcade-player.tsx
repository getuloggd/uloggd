"use client";

import { ArcadeSDKError } from "@arcade-sdk/errors";
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  ArcadeMountError,
  mountArcadeFrame,
  type ArcadeFrameStage,
} from "@/features/arcade/bridge/host-session";
import {
  rememberPlayIntent,
  takePlayIntent,
} from "@/features/arcade/arcade-links";
import { ARCADE_CONSENT_VERSION } from "@/features/arcade/consent";
import {
  ACTIVE_SECONDS_MAX,
  ARCADE_SCOPES,
  type LaunchKind,
  type LaunchResponse,
} from "@/features/arcade/contracts";
import {
  arcadeErrorMessage,
  arcadeRefusalFrom,
} from "@/features/arcade/refusal-messages";
import { ApiError } from "@/shared/api/api-client";
import { ACCOUNT_SWITCHED_EVENT } from "@/shared/api/account-change";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { whenHostDialogMayOpen } from "../common/host-dialog";
import { ArcadeReportDialog } from "../common/report-dialog";
import { arcadeAsciiHost } from "../common/urls";
import {
  acceptNotice,
  endPlay,
  grantConsent,
  launchGame,
  readPlayer,
  reportViolation,
  requestIdentity,
  sendHeartbeat,
} from "./host-requests";
import { consentWait } from "./consent-wait";
import { heartbeat } from "./play-heartbeat";
import {
  CLOSING_MS,
  followVisibility,
  frameMounted,
  launchedPlay,
  type Ending,
  type Play,
  type Visibility,
} from "./play-state";
import { PlayerBar } from "./player-bar";
import { ConsentDialog, NoticeDialog } from "./player-dialogs";
import {
  PlayerStageCover,
  type OverrideUnpinned,
  type PlayerCover,
} from "./player-stage";

/** A second launch answering another origin within this is not reloaded again. */
const ORIGIN_RELOAD_KEY = "uloggd:arcade:origin-reload";
const ORIGIN_RELOAD_WINDOW_MS = 60_000;

/** Refusals worth a second try from the same page. */
const RETRYABLE = new Set(["rate_limited", "network", "internal", null]);

/**
 * Whether this document was loaded for this address. A client-side
 * navigation keeps the navigation entry of the document it started from, so
 * a player reached that way carries another page's policy (`arcade.md` 4.1).
 */
function documentIsOwn() {
  const entry = performance.getEntriesByType("navigation")[0];
  if (!entry) return true;
  try {
    return new URL(entry.name).pathname === window.location.pathname;
  } catch {
    return true;
  }
}

function originsMatch(a: string, b: string) {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
}

/** Reloads once for an origin that moved; false when it already did. */
function reloadForNewOrigin() {
  const key = `${ORIGIN_RELOAD_KEY}:${window.location.pathname}`;
  try {
    const before = Number(window.sessionStorage.getItem(key) ?? 0);
    if (Date.now() - before < ORIGIN_RELOAD_WINDOW_MS) return false;
    window.sessionStorage.setItem(key, String(Date.now()));
  } catch {
    return false;
  }
  rememberPlayIntent(window.location.href);
  window.location.reload();
  return true;
}

function cancelled() {
  return new ArcadeSDKError(
    "user_cancelled",
    "the player declined; relaunch to ask again",
  );
}

/** A route's refusal, as the error code the game sees. */
function sdkError(error: unknown) {
  const { reason, status } = arcadeRefusalFrom(error);
  if (reason === "identity_unavailable")
    return new ArcadeSDKError("unavailable", "identity is not available");
  if (reason === "rate_limited" || status === 429)
    return new ArcadeSDKError("rate_limited", "try again later");
  if (reason === "grant_required" || reason === "scope_not_declared")
    return new ArcadeSDKError("missing_scope", "authorize first");
  if (reason === "nonce_invalid")
    return new ArcadeSDKError("invalid_args", "nonce_invalid");
  return new ArcadeSDKError("internal", "internal");
}

type Consent = {
  resolve: (value: { scopes: string[] }) => void;
  reject: (error: unknown) => void;
  scopes: string[];
};

/**
 * One play of one game: the bar, the cover, the frame, and uloggd's dialogs
 * (`arcade.md` 4.1 to 4.6).
 *
 * In order: the document checks it was loaded for its own address, and that
 * the proxy pinned an origin for it; a click on Jogar (the 15-second intent,
 * or the page's own button) launches; the launch must answer the pinned
 * origin, or the page reloads once to get the current policy; from there a
 * heartbeat carries the play; the notice comes first when the game or its
 * origin is new to the player; then the frame mounts under the cover, which
 * lifts when the game's origin completes the handshake. A hidden tab closes
 * the game after five minutes, and Fechar gives it a second to save before
 * it leaves for the store page, the queue or the portal.
 *
 * The owner's development URL (`kind` override, `arcade.md` 7) plays as a
 * test does, under its own striped bar, and its frame is mounted in
 * development-URL mode: that is decided from this page's kind and the pinned
 * origin, never from what the launch answers.
 */
export function ArcadePlayer({
  lang,
  kind,
  target,
  pinnedOrigin,
  closeHref,
  initialName,
  initialIconUrl,
  initialAppId,
  displayName,
  unpinned = null,
}: {
  lang: UiLang;
  kind: LaunchKind;
  /**
   * The slug for a live play, the release id for a review or a test, the
   * app id for a development URL.
   */
  target: string;
  /** The origin the proxy built this document's `frame-src` for. */
  pinnedOrigin: string | null;
  /** Where Fechar goes: the store page, the queue or the portal. */
  closeHref: string;
  /** The approved name and icon when the page could read them first. */
  initialName: string | null;
  initialIconUrl: string | null;
  initialAppId: string | null;
  displayName: string | null;
  /** For a development URL without a policy, why, as its page read it. */
  unpinned?: OverrideUnpinned | null;
}) {
  const root = useRef<HTMLDivElement>(null);
  const header = useRef<HTMLElement>(null);
  const frameHost = useRef<HTMLDivElement>(null);
  const play = useRef<Play | null>(null);
  const consentAsk = useRef<Consent | null>(null);
  const waiting = useRef<AbortController | null>(null);
  /** Opens a waiting consent dialog, from the bar's Responder. */
  const respond = useRef<(() => void) | null>(null);

  const [cover, setCover] = useState<PlayerCover>({ at: "check" });
  const [launch, setLaunch] = useState<LaunchResponse | null>(null);
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [noticePending, setNoticePending] = useState(false);
  const [noticeError, setNoticeError] = useState<string | null>(null);
  const [consentOpen, setConsentOpen] = useState(false);
  const [consentPending, setConsentPending] = useState(false);
  const [consentError, setConsentError] = useState<string | null>(null);
  const [consentWaiting, setConsentWaiting] = useState<"tab" | "click" | null>(
    null,
  );
  const [reportOpen, setReportOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [closing, setClosing] = useState(false);
  const [portal, setPortal] = useState<HTMLDivElement | null>(null);
  // A reviewer's play warns outside desktop Chromium, whose site isolation
  // keeps the game out of the staff page's process (`arcade.md` 10.2). The
  // server draws no warning; the browser decides after hydration.
  const reviewWarning = useSyncExternalStore(
    subscribeNever,
    () => kind === "review" && !desktopChromium(),
    () => false,
  );

  const host = pinnedOrigin ? arcadeAsciiHost(pinnedOrigin) : null;
  const name = launch?.game.name ?? initialName;
  const iconUrl = launch?.game.icon_url ?? initialIconUrl;
  const appId = launch?.app_id ?? initialAppId;
  const asking = noticeOpen || consentOpen || reportOpen;

  // --- the play's lifecycle ------------------------------------------------

  function activeSeconds(current: Play) {
    const now = Date.now();
    const ms =
      current.activeMs +
      (current.visibleSince ? now - current.visibleSince : 0);
    current.activeMs = 0;
    // Only a mounted game plays: the time the notice is open is not counted.
    current.visibleSince = document.hidden || !current.session ? null : now;
    return Math.min(ACTIVE_SECONDS_MAX, Math.max(0, Math.round(ms / 1000)));
  }

  /** The end of a play, told to the server once, as the page may be leaving. */
  function sendEnd(current: Play) {
    if (current.ended) return;
    current.ended = true;
    window.clearInterval(current.heartbeat);
    window.clearTimeout(current.hiddenTimer);
    endPlay({
      instance_id: current.launch.instance_id,
      frame_id: current.launch.frame_id,
      active_seconds: activeSeconds(current),
    });
  }

  /**
   * Drops a consent request the play can no longer answer. A report stays
   * open: a game that misbehaves is often what is being reported.
   */
  function stopAsking() {
    waiting.current?.abort();
    waiting.current = null;
    respond.current = null;
    consentAsk.current?.reject(cancelled());
    consentAsk.current = null;
    setConsentOpen(false);
    setConsentWaiting(null);
  }

  /** Ends the play the page is showing, with the cover that says why. */
  function finish(why: Ending, closeCode?: 4003 | 4010) {
    const current = play.current;
    if (!current) return;
    current.ending = why;
    const session = current.session;
    current.session = null;
    try {
      // A revoked grant first takes the scope from the game, then closes.
      if (session && closeCode === 4003)
        session.dispatch("GRANT_UPDATE", { scopes: [] });
      if (session && closeCode) session.close(closeCode);
      session?.destroy();
    } catch {
      // Already gone: the frame removes itself when the session ends.
    }
    sendEnd(current);
    stopAsking();
    // A play ended while its notice was still open (the heartbeat runs
    // from the launch) has nothing left to accept.
    setNoticeOpen(false);
    setCover({ at: "ended", why });
  }

  function onStage(current: Play, stage: ArcadeFrameStage) {
    if (play.current !== current || current.ending) return;
    switch (stage) {
      case "connecting":
        return setCover({ at: "connecting" });
      case "ready":
        return setCover({ at: "ready" });
      case "silent":
        return setCover({ at: "silent" });
      case "navigated":
      case "failed":
      case "closed":
        return finish(stage);
    }
  }

  function tick(current: Play) {
    return heartbeat(current, {
      live: () => play.current === current,
      send: () =>
        sendHeartbeat({
          instance_id: current.launch.instance_id,
          frame_id: current.launch.frame_id,
          active_seconds: activeSeconds(current),
        }),
      finish,
      scopesChanged: (scopes) =>
        current.session?.dispatch("GRANT_UPDATE", { scopes }),
    });
  }

  /** The tab as it is now, for the hidden-tab limit of `current`. */
  function visibility(current: Play): Visibility {
    return {
      hidden: document.hidden,
      live: () => play.current === current,
      finish: () => finish("hidden"),
    };
  }

  /** The frame's size and safe area, for READY and LAYOUT_UPDATE. */
  function layout() {
    const node = frameHost.current;
    const probe = node?.querySelector<HTMLElement>("[data-arcade-safe-area]");
    const style = probe ? getComputedStyle(probe) : null;
    const inset = (side: string) =>
      style
        ? Math.round(parseFloat(style.getPropertyValue(`padding-${side}`)) || 0)
        : 0;
    return {
      width: Math.round(node?.clientWidth ?? 0),
      height: Math.round(node?.clientHeight ?? 0),
      fullscreen:
        document.fullscreenElement != null ||
        root.current?.dataset.expanded === "true",
      safeArea: {
        top: 0,
        right: inset("right"),
        bottom: inset("bottom"),
        left: inset("left"),
      },
    };
  }

  async function toggleFullscreen(on: boolean) {
    const node = root.current;
    if (node && document.fullscreenEnabled && node.requestFullscreen) {
      if (on && document.fullscreenElement !== node)
        await node.requestFullscreen({ navigationUI: "hide" });
      else if (!on && document.fullscreenElement)
        await document.exitFullscreen();
      return document.fullscreenElement === node;
    }
    // iPhone has no element fullscreen: the player takes the whole
    // viewport instead, the bar still on top.
    setExpanded(on);
    return on;
  }

  function mount(launched: LaunchResponse, current: Play) {
    const node = frameHost.current;
    if (!node || !pinnedOrigin) return;
    try {
      current.session = mountArcadeFrame(
        node,
        // The launch echoes the platform and locale it was asked with,
        // which the frame's URL carries.
        launched,
        pinnedOrigin,
        {
          onStage: (stage) => onStage(current, stage),
          // In an owner's test the console says why the game closed. The
          // game's text is only ever an argument, never the format string.
          onGuestClose: (code, message) => {
            if (launched.mode === "test" && message)
              console.info("Arcade: the game closed with %d:", code, message);
            current.guestClosed?.();
          },
          onViolation: (violation) =>
            reportViolation({
              instance_id: launched.instance_id,
              kind: violation,
            }),
          authorize: (scopes) => askConsent(current, scopes),
          getPlayer: () =>
            readPlayer(launched.instance_id).catch((error) => {
              throw sdkError(error);
            }),
          getIdentityToken: (nonce) =>
            requestIdentity(launched.instance_id, nonce).then(
              (issued) => ({
                token: issued.token,
                expiresAt: issued.expires_at,
              }),
              (error) => {
                throw sdkError(error);
              },
            ),
          setFullscreen: (on) =>
            toggleFullscreen(on).catch(() => {
              throw new ArcadeSDKError(
                "requires_gesture",
                "fullscreen needs a click or a tap in the game",
              );
            }),
        },
        { developmentUrl: kind === "override" },
      );
    } catch (error) {
      // The bridge refused the launch before building anything: no frame.
      current.ending = "failed";
      sendEnd(current);
      if (
        error instanceof ArcadeMountError &&
        error.reason === "origin_mismatch"
      ) {
        if (!reloadForNewOrigin()) setCover({ at: "ended", why: "origin" });
        return;
      }
      setCover({
        at: "refused",
        message: tri(
          lang,
          "O uloggd não abriu este jogo: o endereço dele não passou nas regras de segurança do Arcade.",
          "uloggd did not open this game: its address did not pass Arcade's safety rules.",
          "uloggd no abrió este juego: su dirección no superó las reglas de seguridad de Arcade.",
        ),
        retry: false,
      });
      return;
    }
    current.session.dispatch("LAYOUT_UPDATE", layout());
    frameMounted(current, visibility(current));
  }

  async function askConsent(current: Play, scopes: string[]) {
    if (play.current !== current) throw cancelled();
    const controller = new AbortController();
    waiting.current = controller;
    // The bar says what is waiting; a game that may hold the pointer waits
    // for Responder there (`consent-wait.ts`).
    const wait = consentWait(current.launch.capabilities, controller.signal);
    respond.current = wait.answer;
    setConsentWaiting(wait.waiting);
    try {
      await wait.ready;
    } catch {
      throw cancelled();
    } finally {
      setConsentWaiting(null);
      if (respond.current === wait.answer) respond.current = null;
      if (waiting.current === controller) waiting.current = null;
    }
    return new Promise<{ scopes: string[] }>((resolve, reject) => {
      consentAsk.current = { resolve, reject, scopes };
      setConsentError(null);
      setConsentOpen(true);
    });
  }

  async function start() {
    const previous = play.current;
    if (previous) {
      previous.ending ??= "closed";
      previous.session?.destroy();
      previous.session = null;
      sendEnd(previous);
    }
    play.current = null;
    stopAsking();
    setReportOpen(false);
    setNoticeOpen(false);
    setCover({ at: "launching" });
    let launched: LaunchResponse;
    try {
      launched = await launchGame({
        kind,
        target,
        platform: platformOf(),
        locale: lang,
      });
    } catch (error) {
      const { reason } = arcadeRefusalFrom(error);
      setCover({
        at: "refused",
        message: arcadeErrorMessage(error, lang),
        retry:
          RETRYABLE.has(reason) ||
          (error instanceof ApiError && error.status >= 500),
      });
      return;
    }
    if (!pinnedOrigin || !originsMatch(launched.origin, pinnedOrigin)) {
      // A new release went live after the proxy built this document: its
      // policy names the old origin, so only a fresh document can play it.
      if (!reloadForNewOrigin()) setCover({ at: "ended", why: "origin" });
      return;
    }
    // Beating from here, before the notice (`play-state.ts`).
    const current = launchedPlay(launched, (beating) => void tick(beating));
    play.current = current;
    setLaunch(launched);
    if (launched.notice_required) {
      setCover({ at: "notice" });
      setNoticeError(null);
      try {
        await whenHostDialogMayOpen();
      } catch {
        return;
      }
      // The heartbeat may have ended the play while the tab was hidden:
      // its cover says so, and there is nothing left to accept.
      if (play.current === current && !current.ended) setNoticeOpen(true);
      return;
    }
    mount(launched, current);
  }

  async function acceptAndPlay() {
    const current = play.current;
    if (!current || current.ended || noticePending) return;
    setNoticePending(true);
    setNoticeError(null);
    try {
      await acceptNotice(current.launch.instance_id);
    } catch (error) {
      setNoticePending(false);
      setNoticeError(arcadeErrorMessage(error, lang));
      return;
    }
    setNoticePending(false);
    setNoticeOpen(false);
    if (play.current === current && !current.ended)
      mount(current.launch, current);
  }

  function declineNotice() {
    const current = play.current;
    setNoticeOpen(false);
    if (current) {
      current.ending = "closed";
      sendEnd(current);
    }
    setCover({ at: "declined" });
  }

  async function allowConsent(nickname: string) {
    const current = play.current;
    const ask = consentAsk.current;
    if (!current || !ask || consentPending) return;
    setConsentPending(true);
    setConsentError(null);
    try {
      const answer = await grantConsent({
        instance_id: current.launch.instance_id,
        scopes: ask.scopes.filter(
          (scope): scope is (typeof ARCADE_SCOPES)[number] =>
            (ARCADE_SCOPES as readonly string[]).includes(scope),
        ),
        nickname,
        consent_version: ARCADE_CONSENT_VERSION,
        locale: lang,
      });
      // A new array, never an edit: a heartbeat sent before the consent
      // sees the change and leaves its own answer's scopes alone.
      current.scopes = [...answer.scopes];
      consentAsk.current = null;
      setConsentOpen(false);
      ask.resolve({ scopes: answer.scopes });
    } catch (error) {
      setConsentError(arcadeErrorMessage(error, lang));
    } finally {
      setConsentPending(false);
    }
  }

  function cancelConsent() {
    const ask = consentAsk.current;
    consentAsk.current = null;
    setConsentOpen(false);
    // The bridge keeps the refusal until the next launch.
    ask?.reject(cancelled());
  }

  async function close() {
    if (closing) return;
    setClosing(true);
    const current = play.current;
    if (current?.session && !current.ended) {
      current.ending = "user";
      // CLOSING, then up to a second to save; a game that closes itself
      // sooner ends the wait.
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, CLOSING_MS);
        current.guestClosed = () => {
          window.clearTimeout(timer);
          resolve();
        };
        current.session?.dispatch("CLOSING", {
          reason: "user",
          deadlineMs: CLOSING_MS,
        });
      });
    }
    if (current) {
      sendEnd(current);
      current.session?.destroy();
      current.session = null;
    }
    if (document.fullscreenElement)
      await document.exitFullscreen().catch(() => {});
    window.location.assign(closeHref);
  }

  // --- effects --------------------------------------------------------------

  const begin = useEffectEvent(() => {
    if (!documentIsOwn()) {
      window.location.reload();
      return;
    }
    if (!pinnedOrigin) return setCover({ at: "unpinned" });
    if (takePlayIntent(window.location.pathname)) void start();
    else setCover({ at: "idle" });
  });

  // On the first frame after hydration, once: the intent is consumed by
  // reading it, so a remount in development must not read it twice.
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => begin());
    return () => window.cancelAnimationFrame(frame);
  }, []);

  // The bar's height, for the dialogs that hang from it, and the element
  // they portal into, so fullscreen keeps them.
  useEffect(() => {
    const node = header.current;
    const frame = root.current;
    if (!node || !frame) return;
    const measure = () =>
      frame.style.setProperty(
        "--arcade-bar-bottom",
        `${Math.round(node.getBoundingClientRect().bottom)}px`,
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  const relayout = useEffectEvent(() => {
    play.current?.session?.dispatch("LAYOUT_UPDATE", layout());
  });

  useEffect(() => {
    const node = frameHost.current;
    if (!node) return;
    const observer = new ResizeObserver(() => relayout());
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const fullscreenChanged = useEffectEvent(() => {
    setFullscreen(document.fullscreenElement === root.current);
    relayout();
  });

  useEffect(() => {
    const changed = () => fullscreenChanged();
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, []);

  // A hidden tab pauses the count and starts the hidden-tab limit
  // (`play-state.ts`); the mount starts it too, for a tab already hidden.
  const visibilityChanged = useEffectEvent(() => {
    const current = play.current;
    if (current) followVisibility(current, visibility(current));
  });

  useEffect(() => {
    const changed = () => visibilityChanged();
    document.addEventListener("visibilitychange", changed);
    return () => document.removeEventListener("visibilitychange", changed);
  }, []);

  // Another account became the browser's active one, in another tab. A
  // running play belongs to the account that left: it ends here, and the
  // cover says why, rather than the page reloading under the game. With no
  // play running, the page reloads like any other.
  const accountMoved = useEffectEvent((event: Event) => {
    const current = play.current;
    if (!current || current.ended) return;
    event.preventDefault();
    finish("account");
  });

  useEffect(() => {
    const moved = (event: Event) => accountMoved(event);
    window.addEventListener(ACCOUNT_SWITCHED_EVENT, moved);
    return () => window.removeEventListener(ACCOUNT_SWITCHED_EVENT, moved);
  }, []);

  // The back/forward cache would keep the frame running in a page nobody
  // sees, and restore it under a policy and a play that ended: the frame
  // goes on `pagehide`, and a restored page reloads.
  const pageHidden = useEffectEvent(() => {
    const current = play.current;
    if (!current) return;
    current.ending ??= "closed";
    current.session?.destroy();
    current.session = null;
    sendEnd(current);
  });

  useEffect(() => {
    const hide = () => pageHidden();
    const show = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", show);
    return () => {
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", show);
      // Unmounted by a client navigation the guard could not stop: the
      // frame goes with the player, before the guard reloads the page.
      hide();
    };
  }, []);

  // The owner's own plays: a release's test, or the development URL.
  const ownerTest = kind === "test" || kind === "override";
  const testMode = ownerTest || launch?.mode === "test";

  return (
    <div
      ref={root}
      className={cn(
        "relative flex min-h-0 flex-1 flex-col bg-page",
        expanded && "fixed inset-0 z-(--layer-takeover) h-dvh",
      )}
      data-arcade-player={kind}
      data-expanded={expanded || undefined}
    >
      <PlayerBar
        ref={header}
        lang={lang}
        name={name}
        iconUrl={iconUrl}
        host={host}
        asking={asking}
        fullscreen={fullscreen || expanded}
        // Nobody reports their own game: the owner's test or development URL
        // would only be refused. The button stays, disabled, where the bar
        // keeps it.
        canReport={Boolean(appId) && !ownerTest}
        closing={closing}
        note={
          consentWaiting === "click"
            ? tri(
                lang,
                "O jogo está pedindo uma permissão. Se o cursor estiver preso no jogo, aperte Esc para soltá-lo e depois escolha Responder.",
                "The game is asking for a permission. If the game has captured the pointer, press Esc to release it, then choose Answer.",
                "El juego está pidiendo un permiso. Si el juego atrapó el puntero, pulsa Esc para liberarlo y luego elige Responder.",
              )
            : consentWaiting === "tab"
              ? tri(
                  lang,
                  "O jogo está pedindo uma permissão.",
                  "The game is asking for a permission.",
                  "El juego está pidiendo un permiso.",
                )
              : null
        }
        noteAction={
          consentWaiting === "click"
            ? {
                label: tri(lang, "Responder", "Answer", "Responder"),
                onClick: () => respond.current?.(),
              }
            : null
        }
        onFullscreen={() =>
          void toggleFullscreen(!(fullscreen || expanded)).catch(() => {})
        }
        onReport={() => setReportOpen(true)}
        onClose={() => void close()}
      >
        {testMode && (
          <p
            className="m-0 border-b border-warning/40 bg-[image:repeating-linear-gradient(-45deg,color-mix(in_oklab,var(--warning-text)_22%,transparent)_0_10px,transparent_10px_20px)] px-3 py-1.5 text-center"
            role="note"
            data-arcade-test-bar
          >
            <span className="inline-block rounded-6 bg-panel px-2 py-0.5 text-11 leading-snug font-[650] text-warning sm:text-12">
              {kind === "override"
                ? tri(
                    lang,
                    "Modo de teste: URL de desenvolvimento, só você vê isto. Não digite senhas.",
                    "Test mode: development URL, only you can see this. Do not type passwords.",
                    "Modo de prueba: URL de desarrollo, solo tú ves esto. No escribas contraseñas.",
                  )
                : tri(
                    lang,
                    "Modo de teste: versão não revisada, só você vê isto. Não digite senhas.",
                    "Test mode: unreviewed version, only you can see this. Do not type passwords.",
                    "Modo de prueba: versión no revisada, solo tú ves esto. No escribas contraseñas.",
                  )}
            </span>
          </p>
        )}
        {reviewWarning && (
          <p
            className="m-0 border-b border-warning/40 bg-warning/10 px-3 py-1.5 text-center text-11 leading-snug font-semibold text-warning sm:text-12"
            role="note"
          >
            {tri(
              lang,
              "Revise no Chrome ou no Edge para computador, numa janela anônima nova: outros navegadores podem não isolar o jogo desta página.",
              "Review in Chrome or Edge on a computer, in a fresh private window: other browsers may not isolate the game from this page.",
              "Revisa en Chrome o Edge de escritorio, en una ventana privada nueva: otros navegadores pueden no aislar el juego de esta página.",
            )}
          </p>
        )}
      </PlayerBar>

      <main
        className="relative min-h-0 flex-1 overflow-hidden"
        aria-label={name ?? undefined}
        data-arcade-stage
      >
        <div
          ref={frameHost}
          className="absolute inset-0 [&>iframe]:block [&>iframe]:size-full [&>iframe]:border-0 [&>iframe]:bg-page"
          inert={asking}
          data-arcade-frame-host
        >
          <span
            className="pointer-events-none invisible absolute pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]"
            aria-hidden
            data-arcade-safe-area
          />
        </div>
        <PlayerStageCover
          cover={cover}
          kind={kind}
          lang={lang}
          name={name}
          host={host}
          unpinned={unpinned}
          onPlay={() => void start()}
          onClose={() => void close()}
          onReload={() => window.location.reload()}
        />
      </main>

      {/* The dialogs portal here rather than into the body, so a fullscreen
          player keeps them on screen. */}
      <div ref={setPortal} />
      <NoticeDialog
        open={noticeOpen}
        container={portal}
        launch={launch}
        lang={lang}
        pending={noticePending}
        error={noticeError}
        onPlay={() => void acceptAndPlay()}
        onCancel={declineNotice}
      />
      <ConsentDialog
        open={consentOpen}
        container={portal}
        launch={launch}
        lang={lang}
        displayName={displayName}
        pending={consentPending}
        error={consentError}
        onAllow={(nickname) => void allowConsent(nickname)}
        onCancel={cancelConsent}
      />
      {appId && (
        <ArcadeReportDialog
          open={reportOpen}
          onOpenChange={setReportOpen}
          subject={{
            appId,
            name: name ?? "",
            instanceId: launch?.instance_id ?? null,
          }}
          lang={lang}
          placement="bar"
          container={portal}
        />
      )}
    </div>
  );
}

function platformOf() {
  return window.matchMedia("(pointer: coarse)").matches ? "mobile" : "desktop";
}

function subscribeNever() {
  return () => {};
}

function desktopChromium() {
  const agent = (
    navigator as Navigator & {
      userAgentData?: { brands?: { brand: string }[]; mobile?: boolean };
    }
  ).userAgentData;
  return Boolean(
    agent?.brands?.some(({ brand }) => brand === "Chromium") && !agent.mobile,
  );
}
