"use client";
import { LoadError } from "@/components/ui/load-error";

import { useEffect, useState } from "react";
import { localFormatter } from "@/shared/utils/dates";
import { AnimatePresence, motion } from "motion/react";
import { useStill } from "@/shared/hooks/use-still";
import {
  LoaderCircle,
  MonitorSmartphone,
  Smartphone,
  Monitor,
  LogOut,
} from "lucide-react";
import { api, settle, isReadAccessFailure } from "@/shared/api/api-client";
import { authClient } from "@/integrations/better-auth/client";
import { statusPillClass } from "@/components/ui/status-pill";
import { EASE_OUT, MOTION_MS } from "@/shared/constants/motion";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  SettingsCard,
  SettingsResult,
  settingsButtonClass,
  settingsErrorClass,
  settingsRowClass,
} from "./settings-card";
import { SettingsListSkeleton } from "./settings-parts";
import type { SecurityFact } from "./security-overview";

type Session = {
  id: string;
  created_at: string;
  refreshed_at: string;
  user_agent: string | null;
  ip: string | null;
};

/**
 * A user agent, reduced to what a person recognises.
 *
 * Nobody identifies their laptop by its WebKit build; they identify it as
 * "Chrome on Windows". Wrong guesses degrade to the raw string rather than to
 * a lie.
 */
function describeDevice(userAgent: string | null) {
  if (!userAgent) return null;
  const browser = /Firefox\//.test(userAgent)
    ? "Firefox"
    : /Edg\//.test(userAgent)
      ? "Edge"
      : /OPR\//.test(userAgent)
        ? "Opera"
        : /Chrome\//.test(userAgent)
          ? "Chrome"
          : /Safari\//.test(userAgent)
            ? "Safari"
            : null;
  const system = /Android/.test(userAgent)
    ? "Android"
    : /iPhone|iPad/.test(userAgent)
      ? "iOS"
      : /Windows/.test(userAgent)
        ? "Windows"
        : /Mac OS/.test(userAgent)
          ? "macOS"
          : /Linux/.test(userAgent)
            ? "Linux"
            : null;
  // Never echo the raw string. Sessions created before the server started
  // forwarding the browser's user agent carry the runtime's own, and printing
  // "node" as a device name tells somebody checking their account for
  // intruders exactly nothing.
  if (!browser && !system) return null;
  return [browser, system].filter(Boolean).join(" · ");
}

/** `inet` arrives with its mask; nobody reading this wants the /32. */
function cleanIp(ip: string) {
  return ip.replace(/\/(32|128)$/, "");
}

function isMobile(userAgent: string | null) {
  return Boolean(userAgent && /Android|iPhone|iPad|Mobile/.test(userAgent));
}

/**
 * The list as it should read: this session first, whatever its last
 * activity, then the others by most recent. The server orders by activity
 * alone, so the session somebody is checking from could sit anywhere.
 */
export function orderSessions<T extends { id: string }>(
  sessions: T[],
  currentId: string | null,
) {
  return [
    ...sessions.filter((session) => session.id === currentId),
    ...sessions.filter((session) => session.id !== currentId),
  ];
}

/**
 * Where the account is signed in, with a way to sign each one out, or all of
 * them but this one at once.
 *
 * The current session is marked and never offered a sign-out here: revoking
 * your own session server side leaves the browser holding cookies for a
 * session that no longer exists, which looks signed in and fails on
 * everything. Signing out of this device is the account menu's job.
 */
export function SessionSettings({
  lang,
  onCountChange,
}: {
  lang: UiLang;
  /**
   * How many sessions are active, once known, or "failed" when the card could
   * not read them; for the security summary.
   */
  onCountChange?: (count: SecurityFact<number>) => void;
}) {
  const t = uiText(lang);
  const still = useStill();
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [readError, setReadError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    void (async () => {
      // A connection that drops makes getSession throw rather than answer;
      // uncaught, the list's own answer was lost with it and the card and
      // its summary pill stayed on a placeholder for good.
      const [listed, { data: claims }] = await Promise.all([
        settle(api.get<{ data: Session[] }>("/account/sessions")),
        authClient.getSession().catch(() => ({ data: null })),
      ]);
      if (!active) return;
      if (listed.error) {
        if (isReadAccessFailure(listed.error)) setSessions(null);
        setReadError(true);
      } else {
        setReadError(false);
        setSessions(listed.data ?? []);
      }
      setCurrentId(claims?.session.id ?? null);
    })();
    return () => {
      active = false;
    };
  }, [attempt]);

  useEffect(() => {
    onCountChange?.(sessions ? sessions.length : readError ? "failed" : null);
  }, [sessions, readError, onCountChange]);

  async function revoke(id: string) {
    setPending(id);
    setError(null);
    setResult(null);
    const { error: failed } = await settle(
      api.delete<{ data: unknown }>(`/account/sessions/${id}`),
    );
    setPending(null);
    if (failed) {
      setError(
        tri(
          lang,
          "Não foi possível desconectar. Tente novamente.",
          "Could not sign out. Try again.",
          "No se pudo desconectar. Inténtalo de nuevo.",
        ),
      );
      return;
    }
    setSessions((list) =>
      list ? list.filter((session) => session.id !== id) : list,
    );
    setResult(
      tri(
        lang,
        "Sessão desconectada.",
        "Session signed out.",
        "Sesión desconectada.",
      ),
    );
  }

  async function revokeOthers() {
    setPending("others");
    setError(null);
    setResult(null);
    try {
      const { error: failed } = await authClient.revokeOtherSessions();
      if (failed) throw new Error("Could not revoke");
      setSessions((list) =>
        list ? list.filter((session) => session.id === currentId) : list,
      );
      setResult(
        tri(
          lang,
          "Todas as outras sessões foram desconectadas.",
          "Every other session was signed out.",
          "Se desconectaron todas las demás sesiones.",
        ),
      );
    } catch {
      setError(
        tri(
          lang,
          "Não foi possível desconectar as outras sessões. Tente novamente.",
          "Could not sign out the other sessions. Try again.",
          "No se pudieron desconectar las demás sesiones. Inténtalo de nuevo.",
        ),
      );
    } finally {
      setPending(null);
    }
  }

  const date = localFormatter(lang, "dayMonthTime");
  const ordered = sessions ? orderSessions(sessions, currentId) : null;
  const others = ordered
    ? ordered.filter((session) => session.id !== currentId).length
    : 0;

  return (
    <SettingsCard
      id="security-sessions-title"
      icon={MonitorSmartphone}
      title={t.sessions}
      description={tri(
        lang,
        "Onde esta conta está conectada agora. Se algo aqui não for você, desconecte e troque a senha.",
        "Where this account is signed in right now. If something here is not you, sign it out and change your password.",
        "Dónde está conectada esta cuenta ahora. Si algo aquí no eres tú, desconéctalo y cambia tu contraseña.",
      )}
    >
      {readError && (
        <LoadError
          lang={lang}
          onRetry={() => setAttempt((value) => value + 1)}
          what={tri(
            lang,
            "as sessões da conta",
            "the account sessions",
            "las sesiones de la cuenta",
          )}
        />
      )}
      {ordered === null ? (
        readError ? null : (
          <SettingsListSkeleton lang={lang} rows={2} />
        )
      ) : (
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          <AnimatePresence initial={false}>
            {ordered.map((session) => {
              const current = session.id === currentId;
              const device = describeDevice(session.user_agent);
              const DeviceIcon = isMobile(session.user_agent)
                ? Smartphone
                : Monitor;
              const name =
                device ??
                tri(
                  lang,
                  "Navegador não identificado",
                  "Unidentified browser",
                  "Navegador no identificado",
                );
              return (
                <motion.li
                  key={session.id}
                  layout={still ? false : "position"}
                  exit={still ? undefined : { opacity: 0, x: -8 }}
                  transition={
                    still
                      ? { duration: 0 }
                      : { duration: MOTION_MS.quick / 1000, ease: EASE_OUT }
                  }
                  className={cn(
                    settingsRowClass,
                    "flex-wrap",
                    current && "border-brand/35",
                  )}
                >
                  <span className="flex min-w-0 flex-[1_1_220px] items-center gap-3">
                    <DeviceIcon
                      size={17}
                      aria-hidden
                      className="flex-none text-dim"
                    />
                    <span className="grid min-w-0 gap-0.5">
                      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                        <strong className="text-12 font-[620] text-fg">
                          {name}
                        </strong>
                        {current && (
                          <span className={statusPillClass({ tone: "brand" })}>
                            {tri(
                              lang,
                              "esta sessão",
                              "this session",
                              "esta sesión",
                            )}
                          </span>
                        )}
                      </span>
                      <small className="text-11 text-muted">
                        {/* The address is what identifies a session when the
                            browser could not be named, so it leads. */}
                        {session.ip ? `${cleanIp(session.ip)} · ` : ""}
                        {tri(lang, "entrou em", "signed in", "entró el")}{" "}
                        {date.format(new Date(session.created_at))}
                        {" · "}
                        {tri(lang, "ativa em", "active", "activa el")}{" "}
                        {date.format(new Date(session.refreshed_at))}
                      </small>
                    </span>
                  </span>
                  {!current && (
                    <button
                      type="button"
                      onClick={() => void revoke(session.id)}
                      disabled={pending !== null}
                      aria-label={tri(
                        lang,
                        `Desconectar ${name}`,
                        `Sign out ${name}`,
                        `Desconectar ${name}`,
                      )}
                      className={settingsButtonClass}
                      data-ui
                    >
                      {pending === session.id ? (
                        <LoaderCircle className="spin" size={13} aria-hidden />
                      ) : (
                        <LogOut size={13} aria-hidden />
                      )}
                      {tri(lang, "Desconectar", "Sign out", "Desconectar")}
                    </button>
                  )}
                </motion.li>
              );
            })}
          </AnimatePresence>
        </ul>
      )}
      {others > 1 && (
        <div>
          <button
            type="button"
            onClick={() => void revokeOthers()}
            disabled={pending !== null}
            className={settingsButtonClass}
            data-ui
          >
            {pending === "others" ? (
              <LoaderCircle className="spin" size={14} aria-hidden />
            ) : (
              <LogOut size={14} aria-hidden />
            )}
            {tri(
              lang,
              "Desconectar todas as outras",
              "Sign out all other sessions",
              "Desconectar todas las demás",
            )}
          </button>
        </div>
      )}
      {error && (
        <p className={settingsErrorClass} role="alert">
          {error}
        </p>
      )}
      <SettingsResult>{result}</SettingsResult>
    </SettingsCard>
  );
}
