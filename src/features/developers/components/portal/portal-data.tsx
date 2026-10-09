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
import { ApiError, api } from "@/shared/api/api-client";
import type {
  DeveloperApp,
  DeveloperAppDetail,
} from "@/features/developers/app-types";

export type PortalAccount = {
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
};

type Detail = DeveloperAppDetail | "missing";

type PortalData = {
  me: PortalAccount | null;
  /** null while the first read is on its way. */
  apps: DeveloperApp[] | null;
  failed: boolean;
  reloadApps: () => Promise<void>;
  /** An app with its keys, by id; "missing" when it is not the reader's. */
  details: Record<string, Detail | undefined>;
  loadApp: (id: string, force?: boolean) => Promise<void>;
  /** After a write: the answer replaces the copy everywhere it is shown. */
  storeApp: (app: DeveloperApp) => void;
  forgetApp: (id: string) => void;
};

const Context = createContext<PortalData | null>(null);

export function usePortalData() {
  const data = useContext(Context);
  if (!data) throw new Error("usePortalData outside the portal");
  return data;
}

/**
 * The portal's data, read in the browser once and shared by every page: the
 * account, its apps, and each app opened so far. Moving between pages reads
 * nothing again; a write updates the copy in place.
 */
export function PortalDataProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<PortalAccount | null>(null);
  const [apps, setApps] = useState<DeveloperApp[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [details, setDetails] = useState<Record<string, Detail | undefined>>(
    {},
  );
  // What is already loaded, for loadApp to skip without a render.
  const known = useRef(details);
  useEffect(() => {
    known.current = details;
  }, [details]);

  const reloadApps = useCallback(async () => {
    try {
      const { data } = await api.get<{ data: DeveloperApp[] }>("/account/apps");
      setApps(data);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    let live = true;
    // /me answers in the public API's own shape, { key, owner }, without
    // the data envelope api.get insists on, so it is read plainly.
    fetch("/api/v1/me")
      .then((response) => (response.ok ? response.json() : null))
      .then(
        (body: { owner?: PortalAccount } | null) =>
          live && body?.owner && setMe(body.owner),
      )
      .catch(() => {});
    api
      .get<{ data: DeveloperApp[] }>("/account/apps")
      .then(({ data }) => live && setApps(data))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, []);

  const loadApp = useCallback(async (id: string, force = false) => {
    if (!force && known.current[id] !== undefined) return;
    try {
      const { data } = await api.get<{ data: DeveloperAppDetail }>(
        `/account/apps/${id}`,
      );
      setDetails((current) => ({ ...current, [id]: data }));
    } catch (reason) {
      if (
        reason instanceof ApiError &&
        (reason.status === 404 || reason.status === 400)
      )
        setDetails((current) => ({ ...current, [id]: "missing" }));
    }
  }, []);

  const storeApp = useCallback((app: DeveloperApp) => {
    setApps((current) =>
      current
        ? current.some((one) => one.id === app.id)
          ? current.map((one) => (one.id === app.id ? app : one))
          : [app, ...current]
        : current,
    );
    setDetails((current) => {
      const known = current[app.id];
      return {
        ...current,
        [app.id]: {
          ...app,
          keys: known && known !== "missing" ? known.keys : [],
        },
      };
    });
  }, []);

  const forgetApp = useCallback((id: string) => {
    setApps((current) => current?.filter((one) => one.id !== id) ?? current);
    setDetails((current) => ({ ...current, [id]: "missing" }));
  }, []);

  const value = useMemo(
    () => ({
      me,
      apps,
      failed,
      reloadApps,
      details,
      loadApp,
      storeApp,
      forgetApp,
    }),
    [me, apps, failed, reloadApps, details, loadApp, storeApp, forgetApp],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
