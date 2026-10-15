"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type {
  ArcadeMedia,
  ArcadeMediaKind,
  ArcadeOwnerStateResponse,
  ArcadeOwnerView,
  Eligibility,
  Listing,
  Release,
  UrlCheck,
} from "@/features/arcade/contracts";
import {
  arcadeErrorMessage,
  arcadeRefusalFrom,
} from "@/features/arcade/refusal-messages";
import { announceAppsChanged } from "@/features/developers/components/portal/portal-ui";
import { ApiError, api } from "@/shared/api/api-client";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { refusalField, withDraftMedia, withReleaseCheck } from "./portal-rules";
import { signInNeedFor, type SignInNeed } from "./sign-in-again";

/**
 * An app's Arcade state in the portal, read once for the four Arcade pages
 * and shared by them (the section's layout holds it, and the portal's frame
 * keeps the section mounted across them), the way the portal shares its
 * apps: moving between Visão geral, Página da loja, Lançamentos and Dados
 * dos jogadores reads nothing again, and a write's answer replaces the copy
 * in place. Every write that changes where the game stands (turning Arcade
 * on, a release saved, checked, sent, withdrawn or made live, the store page
 * saved or sent, the game removed) also asks the portal to read its apps
 * list again (`announceAppsChanged`), so the home and the grid follow; the
 * page itself does not wait for it.
 */

export type ArcadePortalState =
  | { phase: "loading" }
  /** Another account's app, or none: not found, never "exists". */
  | { phase: "missing" }
  | { phase: "failed"; message: string }
  | { phase: "ready"; eligibility: Eligibility; app: ArcadeOwnerView | null };

type ArcadePortalData = {
  appId: string;
  lang: UiLang;
  state: ArcadePortalState;
  reload: () => Promise<void>;
  /**
   * Reads the state again behind the page, for what a write's answer does
   * not carry (whether a release can be tested now). A failed read keeps
   * what is on screen.
   */
  refresh: () => Promise<void>;
  /** After a write that answered the whole app. */
  storeApp: (app: ArcadeOwnerView) => void;
  /** After the developer terms were accepted again (`POST /terms`). */
  storeTerms: (terms: Eligibility["terms"]) => void;
  /** After a write that answered one release. */
  storeRelease: (release: Release) => void;
  /** After the store page's draft was saved or submitted. */
  storeListing: (listing: Listing) => void;
  /** A release's newest check, put on the newest copy of the release. */
  storeCheck: (releaseId: string, check: UrlCheck) => void;
  /**
   * One of the draft's images, put on the newest copy of the draft; false
   * when there is no draft on screen yet (the upload made one), so the
   * caller reads the state again.
   */
  storeMedia: (
    slot: { kind: ArcadeMediaKind; position: number },
    media: ArcadeMedia | null,
  ) => boolean;
};

const Context = createContext<ArcadePortalData | null>(null);

export function useArcadePortal() {
  const data = useContext(Context);
  if (!data) throw new Error("useArcadePortal outside the Arcade section");
  return data;
}

/** The Arcade routes of one app, under `/api/v1`. */
export function arcadePath(appId: string, rest = "") {
  return `/account/apps/${encodeURIComponent(appId)}/arcade${rest}`;
}

/** A failed write, as the page says it and what it asks for. */
export type PortalFailure = {
  reason: string | null;
  message: string;
  need: SignInNeed | null;
  /** The input the refusal is about (`url_*`, `fields_invalid`...), when named. */
  field?: string | null;
  /** The check a refused submission or make-live ran, to show what failed. */
  check?: UrlCheck | null;
};

export function portalFailure(error: unknown, lang: UiLang): PortalFailure {
  if (!(error instanceof ApiError))
    return {
      reason: null,
      need: null,
      message: tri(
        lang,
        "A conexão caiu antes da resposta. Confira a internet e tente de novo.",
        "The connection dropped before the answer. Check your internet and try again.",
        "La conexión se cayó antes de la respuesta. Revisa tu internet e inténtalo de nuevo.",
      ),
    };
  const refusal = arcadeRefusalFrom(error);
  const { field, check } = error.extra as { field?: unknown; check?: unknown };
  return {
    reason: refusal.reason,
    need: signInNeedFor(refusal.reason),
    message: arcadeErrorMessage(error, lang),
    field: refusalField(refusal.reason, field),
    check:
      typeof check === "object" && check !== null ? (check as UrlCheck) : null,
  };
}

export function ArcadePortalProvider({
  appId,
  lang,
  children,
}: {
  appId: string;
  lang: UiLang;
  children: ReactNode;
}) {
  const [state, setState] = useState<ArcadePortalState>({ phase: "loading" });

  /** One read of the app's Arcade state, as an outcome rather than a throw. */
  const read = useCallback(
    () =>
      api.get<ArcadeOwnerStateResponse>(arcadePath(appId)).then(
        ({ data }) => ({ ok: true as const, data }),
        (error: unknown) => ({ ok: false as const, error }),
      ),
    [appId],
  );

  /** What a read said, as the pages' state. */
  const apply = useCallback(
    (outcome: Awaited<ReturnType<typeof read>>) => {
      if (outcome.ok)
        return setState({
          phase: "ready",
          eligibility: outcome.data.eligibility,
          app: outcome.data.app,
        });
      const { error } = outcome;
      setState(
        error instanceof ApiError &&
          (error.status === 404 || error.status === 400)
          ? { phase: "missing" }
          : { phase: "failed", message: portalFailure(error, lang).message },
      );
    },
    [lang],
  );

  const reload = useCallback(async () => apply(await read()), [read, apply]);

  const refresh = useCallback(async () => {
    const outcome = await read();
    if (outcome.ok) apply(outcome);
  }, [read, apply]);

  useEffect(() => {
    let live = true;
    void read().then((outcome) => {
      if (live) apply(outcome);
    });
    return () => {
      live = false;
    };
  }, [read, apply]);

  const storeApp = useCallback((app: ArcadeOwnerView) => {
    setState((current) =>
      current.phase === "ready" ? { ...current, app } : current,
    );
    announceAppsChanged();
  }, []);

  const storeTerms = useCallback((terms: Eligibility["terms"]) => {
    setState((current) =>
      current.phase === "ready"
        ? { ...current, eligibility: { ...current.eligibility, terms } }
        : current,
    );
  }, []);

  const storeRelease = useCallback((release: Release) => {
    announceAppsChanged();
    setState((current) => {
      if (current.phase !== "ready" || !current.app) return current;
      const known = current.app.releases.some((one) => one.id === release.id);
      return {
        ...current,
        app: {
          ...current.app,
          releases: known
            ? current.app.releases.map((one) =>
                one.id === release.id ? release : one,
              )
            : [release, ...current.app.releases],
        },
      };
    });
  }, []);

  const storeListing = useCallback((listing: Listing) => {
    announceAppsChanged();
    setState((current) => {
      if (current.phase !== "ready" || !current.app) return current;
      const drafted = listing.status === "draft";
      return {
        ...current,
        app: {
          ...current.app,
          listing: {
            ...current.app.listing,
            draft: drafted ? listing : null,
            pending: drafted ? current.app.listing.pending : listing,
          },
        },
      };
    });
  }, []);

  const storeCheck = useCallback((releaseId: string, check: UrlCheck) => {
    announceAppsChanged();
    setState((current) =>
      current.phase === "ready" && current.app
        ? { ...current, app: withReleaseCheck(current.app, releaseId, check) }
        : current,
    );
  }, []);

  // Whether the draft was on screen is known from the state the update
  // finds, not the render the upload started in.
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });
  const storeMedia = useCallback(
    (
      slot: { kind: ArcadeMediaKind; position: number },
      media: ArcadeMedia | null,
    ) => {
      const now = stateRef.current;
      if (now.phase !== "ready" || !now.app?.listing.draft) return false;
      setState((current) => {
        if (current.phase !== "ready" || !current.app) return current;
        const app = withDraftMedia(current.app, slot, media);
        return app ? { ...current, app } : current;
      });
      return true;
    },
    [],
  );

  const value = useMemo(
    () => ({
      appId,
      lang,
      state,
      reload,
      refresh,
      storeApp,
      storeTerms,
      storeRelease,
      storeListing,
      storeCheck,
      storeMedia,
    }),
    [
      appId,
      lang,
      state,
      reload,
      refresh,
      storeApp,
      storeTerms,
      storeRelease,
      storeListing,
      storeCheck,
      storeMedia,
    ],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
