"use client";

import { useEffect, useSyncExternalStore } from "react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/**
 * How many reports are waiting, kept fresh for staff.
 *
 * A moderator used to learn about new reports only by reloading the console.
 * One number is polled once a minute while the tab is visible, and everything
 * that shows it (the console's title and its "new reports" line, the badge
 * beside Moderação in the account menu) reads the same copy: one request per
 * tab, however many places draw it.
 */

const EVERY_MS = 60_000;

let open: number | null = null;
let timer: number | null = null;
let inflight: Promise<void> | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

async function poll() {
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const answer = await fetch("/api/moderation?counts=open", {
        cache: "no-store",
      });
      if (!answer.ok) return;
      const payload = (await answer.json()) as { open?: unknown };
      if (typeof payload.open === "number" && payload.open !== open) {
        open = payload.open;
        emit();
      }
    } catch {
      // Offline for a moment: the last number stands until the next poll.
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

function visible() {
  return document.visibilityState === "visible";
}

function onVisibility() {
  if (visible()) void poll();
}

function start() {
  if (timer !== null) return;
  timer = window.setInterval(() => {
    if (visible()) void poll();
  }, EVERY_MS);
  document.addEventListener("visibilitychange", onVisibility);
}

function stop() {
  if (timer !== null) window.clearInterval(timer);
  timer = null;
  document.removeEventListener("visibilitychange", onVisibility);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  start();
  return () => {
    listeners.delete(listener);
    if (!listeners.size) stop();
  };
}

/** A count the page already read, so the first paint needs no request. */
export function seedOpenReportCount(count: number) {
  if (open === count) return;
  open = count;
  emit();
}

/** Ask again now, after a decision changed what is open. */
export function refreshOpenReportCount() {
  void poll();
}

/**
 * The open count, or null until it is known. `enabled` is false for anybody
 * who is not staff, who never asks.
 */
export function useOpenReportCount(enabled: boolean) {
  const count = useSyncExternalStore(
    enabled ? subscribe : noopSubscribe,
    () => (enabled ? open : null),
    () => null,
  );
  useEffect(() => {
    if (enabled && open === null) void poll();
  }, [enabled]);
  return count;
}

function noopSubscribe() {
  return () => {};
}

/** "12", "99+": the badge never grows wider than two digits and a sign. */
export function openCountText(count: number, lang: UiLang) {
  return count > 99 ? "99+" : count.toLocaleString(lang);
}

/** The pill beside Moderação. Nothing at all while nothing is open. */
export function OpenReportsBadge({
  count,
  lang,
  className,
}: {
  count: number | null;
  lang: UiLang;
  className?: string;
}) {
  if (!count) return null;
  return (
    <span
      className={cn(
        "ml-auto inline-flex h-4.5 min-w-4.5 flex-none items-center justify-center rounded-full bg-alert px-1.5 text-10 leading-none font-bold text-white tabular-nums",
        className,
      )}
    >
      {openCountText(count, lang)}
      <span className="sr-only">
        {tri(
          lang,
          count === 1 ? " denúncia aberta" : " denúncias abertas",
          count === 1 ? " open report" : " open reports",
          count === 1 ? " denuncia abierta" : " denuncias abiertas",
        )}
      </span>
    </span>
  );
}
