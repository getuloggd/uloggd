/**
 * Mounts one game frame and speaks the Arcade protocol with it
 * (`arcade.md` 4.3 to 4.5, `arcade-contract.md` section 3).
 *
 * The transport (handshake checks, the MessagePort, the limits, pings and
 * CLOSE codes) is the SDK's own host, imported from source so the two cannot
 * drift. This module adds what depends on the page: a new iframe per launch,
 * built from constants and the pinned origin; the evidence that the frame's
 * document changed (a second `load`, a `frame-src` violation); and the
 * answers to the game's commands, through the interface's callbacks.
 *
 * DOM work stays limited to the iframe. The cover, the bar and the dialogs
 * are the interface's, driven by `onStage`.
 */
import { errorCodeOf, ArcadeSDKError } from "@arcade-sdk/errors";
import {
  createArcadeHost,
  type HostHandledCommand,
  type HostStage,
  type HostViolation,
  type HostWindow,
} from "@arcade-sdk/host";
import {
  HostCloseCode,
  isPlainObject,
  LOCALES,
  type CommandArgs,
  type EventName,
  type Layout,
  type Locale,
  type Platform,
  type ReadyContext,
} from "@arcade-sdk/protocol";
import {
  ArcadeMountError,
  FRAME_REFERRER_POLICY,
  frameAllow,
  frameSandbox,
  frameSource,
  type FrameLaunch,
  type FrameOptions,
} from "./frame-rules";
import { parseCommandArgs } from "./schemas";

export { ArcadeMountError, type FrameLaunch } from "./frame-rules";

/**
 * `developmentUrl`: the owner's development URL page (arcade.md 7) mounts
 * with it.
 */
export type ArcadeFrameOptions = FrameOptions;

export type ArcadeFrameStage = HostStage;
export type ArcadeFrameViolation = HostViolation;
export type ArcadeHostCloseCode = 4000 | 4001 | 4002 | 4003 | 4004 | 4010;

/**
 * What the interface provides. A callback picks the game's error code by
 * rejecting with an `ArcadeSDKError` (or anything with a protocol `code`):
 * `user_cancelled` from the consent dialog, `requires_gesture` from
 * fullscreen, `unavailable` when identity is off. Anything else reaches the
 * game as `internal`, without its message.
 */
export interface ArcadeFrameCallbacks {
  onStage(stage: ArcadeFrameStage): void;
  /**
   * The game ended the session itself. `message` is the game's own text, at
   * most 200 characters: for the console in test mode (arcade.md 4.6), never
   * for the page.
   */
  onGuestClose(code: number, message?: string): void;
  onViolation(kind: ArcadeFrameViolation): void;
  /** Shows the notice and consent; not called when every scope is already granted. */
  authorize(scopes: string[]): Promise<{ scopes: string[] }>;
  getPlayer(): Promise<{ id: string; nickname: string }>;
  getIdentityToken(
    nonce: string,
  ): Promise<{ token: string; expiresAt: string }>;
  setFullscreen(on: boolean): Promise<boolean>;
}

export interface ArcadeFrameSession {
  /**
   * Sends an event the game subscribed to. GRANT_UPDATE also changes what
   * the game may call; LAYOUT_UPDATE and LOCALE_UPDATE also feed READY when
   * dispatched before the handshake.
   */
  dispatch(evt: EventName, data: unknown): void;
  /** Sends CLOSE with a host code, then removes the frame. */
  close(code: ArcadeHostCloseCode): void;
  /** Removes the frame without callbacks. */
  destroy(): void;
  readonly iframe: HTMLIFrameElement;
}

const HOST_CODES = new Set<number>(Object.values(HostCloseCode));

function pageLocale(doc: Document): Locale {
  const lang = doc.documentElement.lang;
  if ((LOCALES as readonly string[]).includes(lang)) return lang as Locale;
  return lang.startsWith("pt") ? "pt-BR" : lang.startsWith("es") ? "es" : "en";
}

function pagePlatform(win: Window): Platform {
  return typeof win.matchMedia === "function" &&
    win.matchMedia("(pointer: coarse)").matches
    ? "mobile"
    : "desktop";
}

/**
 * Builds the iframe into `container` and starts the session. Throws an
 * `ArcadeMountError`, before creating anything, when the launch is malformed
 * or its origin is not exactly the pinned one.
 *
 * Only the development URL's page passes `{ developmentUrl: true }`: its
 * origin may then be loopback or carry a port, and on loopback the frame is
 * delegated Local Network Access. Every other page mounts as before.
 */
export function mountArcadeFrame(
  container: HTMLElement,
  launch: FrameLaunch,
  pinnedOrigin: string,
  callbacks: ArcadeFrameCallbacks,
  options: ArcadeFrameOptions = {},
): ArcadeFrameSession {
  const doc = container.ownerDocument;
  const win = doc.defaultView;
  if (!win) throw new ArcadeMountError("launch_invalid");
  const developmentUrl = options.developmentUrl === true;
  const platform = launch.platform ?? pagePlatform(win);
  let locale: Locale = launch.locale ?? pageLocale(doc);
  const src = frameSource(
    launch,
    pinnedOrigin,
    { platform, locale },
    win.location.origin,
    { developmentUrl },
  );

  // A new element per launch, its sandbox set before it is connected: the
  // sandbox applies from the first navigation, and nothing else ever loads
  // into it (no inline document, no blank one, no reuse).
  const iframe = doc.createElement("iframe");
  iframe.setAttribute("sandbox", frameSandbox(launch));
  iframe.setAttribute(
    "allow",
    frameAllow(launch, { developmentUrl, pinnedOrigin }),
  );
  iframe.setAttribute("referrerpolicy", FRAME_REFERRER_POLICY);
  iframe.setAttribute("loading", "eager");
  iframe.setAttribute("title", launch.game.name);
  iframe.setAttribute("src", src);

  const declared = new Set<string>(launch.scopes);
  const allowed = (scopes: unknown[]) =>
    new Set(
      scopes.filter(
        (scope): scope is string =>
          typeof scope === "string" && declared.has(scope),
      ),
    );
  let granted = allowed(launch.grant?.scopes ?? []);
  let cancelled = false;
  let authorizing = false;
  let layout: Layout | null = null;
  let loads = 0;
  let removed = false;

  const need = (scope: string) => {
    if (!granted.has(scope))
      throw new ArcadeSDKError(
        "missing_scope",
        `call authorize({ scopes: ["${scope}"] }) first`,
      );
  };

  async function handle(
    cmd: HostHandledCommand,
    args: unknown,
  ): Promise<unknown> {
    switch (cmd) {
      case "authorize": {
        const wanted = (args as CommandArgs["authorize"]).scopes;
        if (wanted.some((scope) => !declared.has(scope)))
          throw new ArcadeSDKError(
            "invalid_args",
            "the release did not declare that scope",
          );
        if (wanted.every((scope) => granted.has(scope)))
          return { scopes: [...granted] };
        if (cancelled)
          throw new ArcadeSDKError(
            "user_cancelled",
            "the player declined; relaunch to ask again",
          );
        if (authorizing)
          throw new ArcadeSDKError(
            "rate_limited",
            "authorize is already waiting on the player",
          );
        authorizing = true;
        try {
          const result = await callbacks.authorize([...wanted]);
          granted = allowed(result.scopes);
          return { scopes: [...granted] };
        } catch (error) {
          // A cancel sticks until relaunch (4.6).
          if (errorCodeOf(error) === "user_cancelled") cancelled = true;
          throw error;
        } finally {
          authorizing = false;
        }
      }
      case "getPlayer": {
        need("identify");
        const player = await callbacks.getPlayer();
        return { id: String(player.id), nickname: String(player.nickname) };
      }
      case "getIdentityToken": {
        need("identify");
        const nonce = (args as CommandArgs["getIdentityToken"]).nonce;
        const issued = await callbacks.getIdentityToken(nonce);
        return {
          token: String(issued.token),
          expiresAt: String(issued.expiresAt),
        };
      }
      case "getGame":
        return {
          appId: launch.app_id,
          slug: launch.game.slug,
          name: launch.game.name,
        };
      case "requestFullscreen":
        return { fullscreen: (await callbacks.setFullscreen(true)) === true };
      case "exitFullscreen":
        return { fullscreen: (await callbacks.setFullscreen(false)) === true };
    }
  }

  const context = (): ReadyContext => ({
    appId: launch.app_id,
    instanceId: launch.instance_id,
    mode: launch.mode,
    locale,
    platform,
    layout: layout ?? {
      width: Math.round(iframe.clientWidth),
      height: Math.round(iframe.clientHeight),
      fullscreen: doc.fullscreenElement != null,
      safeArea: { top: 0, right: 0, bottom: 0, left: 0 },
    },
    game: {
      appId: launch.app_id,
      slug: launch.game.slug,
      name: launch.game.name,
    },
  });

  // The game's document changed: a navigation the CSP allowed (same origin),
  // a reload, or one it blocked. Multi-page games are unsupported (4.4).
  const onLoad = () => {
    if (++loads > 1) host.end("navigated", "navigation");
  };
  const onPolicyViolation = (event: SecurityPolicyViolationEvent) => {
    const directive = event.effectiveDirective || event.violatedDirective || "";
    if (directive.split(" ")[0] === "frame-src")
      host.end("navigated", "frame-src");
  };

  function removeFrame() {
    if (removed) return;
    removed = true;
    iframe.removeEventListener("load", onLoad);
    doc.removeEventListener("securitypolicyviolation", onPolicyViolation);
    iframe.remove();
  }

  // Listening before the frame exists, so its first message is seen.
  const host = createArcadeHost({
    window: win as unknown as HostWindow,
    frame: () => iframe.contentWindow,
    origin: pinnedOrigin,
    appId: launch.app_id,
    frameId: launch.frame_id,
    context,
    validate: parseCommandArgs,
    handle,
    onStage: (stage) => callbacks.onStage(stage),
    onGuestClose: (code, message) => callbacks.onGuestClose(code, message),
    onViolation: (kind) => callbacks.onViolation(kind),
    onEnd: removeFrame,
  });
  iframe.addEventListener("load", onLoad);
  doc.addEventListener("securitypolicyviolation", onPolicyViolation);
  container.appendChild(iframe);

  return {
    iframe,
    dispatch(evt, data) {
      if (isPlainObject(data)) {
        if (evt === "GRANT_UPDATE" && Array.isArray(data.scopes))
          granted = allowed(data.scopes);
        if (evt === "LAYOUT_UPDATE") layout = data as unknown as Layout;
        if (
          evt === "LOCALE_UPDATE" &&
          (LOCALES as readonly unknown[]).includes(data.locale)
        )
          locale = data.locale as Locale;
      }
      host.dispatch(evt, data);
    },
    close(code) {
      if (!HOST_CODES.has(code))
        throw new RangeError(`${code} is not a host close code`);
      host.close(code);
    },
    destroy() {
      host.destroy();
      removeFrame();
    },
  };
}
