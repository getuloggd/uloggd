"use client";
import { getMediaUrl } from "@/features/media/media-url";

import { api, settle } from "@/shared/api/api-client";
import type { ApiState } from "@/shared/hooks/use-api";
import { buttonClass } from "@/components/ui/button";
import { eyebrowClass } from "@/components/ui/eyebrow";
import { LoadError } from "@/components/ui/load-error";
import { Tooltip } from "@/components/ui/tooltip";
import { cancelsRow } from "@/features/settings/components/settings-parts";

import Image from "next/image";
import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { History, LoaderCircle, Trash2, Undo2 } from "lucide-react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/**
 * The last few avatars or banners, so switching back is one tap.
 *
 * Changing a profile picture used to destroy the old one, and people swap them
 * for a season or a joke and want the previous one back. Five slots is enough
 * for "the one before this" and "the one I actually like" without becoming an
 * archive nobody curates.
 *
 * Private to its owner. These are pictures someone chose to stop showing, and
 * the list of them is a record of how they have presented themselves over time.
 *
 * The read belongs to the settings panel rather than to this strip: an upload
 * there puts the previous picture in here, and the panel asks again when it
 * happens instead of the strip waiting for a reload.
 *
 * Forgetting is a mode of its own (2026-10-21: "o esquecer imagem também
 * melhore a forma que funciona"). Each thumbnail used to carry a 20px x on its
 * corner, always drawn, over the picture, its touch area reaching into the
 * thumbnail beside it: a tap meant to use a picture could forget it. Now the
 * strip is only pictures to use, and "Gerenciar" beside its heading turns it
 * into pictures to forget: each gets a bordered button under it, never over
 * it, and a picture there is not a control, so no tap in that mode puts it
 * back on the profile. "Concluir" or Escape leaves. The label changes rather
 * than the button being pressed, the Editar/Concluir of a phone's lists: a
 * toggle whose name changed with its state would contradict itself ("Concluir,
 * pressed"), and "Concluir" says how to leave better than a pressed
 * "Gerenciar" does.
 *
 * Forgetting several in a row is what the mode is for, so each forget waits
 * out its own undo. A forgotten picture keeps its place, faded, with its own
 * "Desfazer" where its trash was: nothing moves under the pointer, so a
 * double click cannot reach the picture beside it, and a second forget never
 * sends the first one early (both used to happen, and Desfazer then brought
 * back only the last picture while the others were already deleted).
 */
export type ImageHistorySlot = {
  id: string;
  image_url: string;
  created_at: string;
};

/** How long a forgotten picture can still be brought back. */
const UNDO_MS = 6000;

/**
 * The pictures forgotten whose delete has not been sent, in the order they
 * were forgotten. Each step says which deletes go out now.
 */
export type PendingForgets = readonly string[];

export type ForgetAction =
  | { type: "forget"; id: string }
  | { type: "undo"; id: string }
  | { type: "expire"; id: string }
  | { type: "leave" };

export function stepForgets(
  pending: PendingForgets,
  action: ForgetAction,
): { pending: PendingForgets; send: readonly string[] } {
  switch (action.type) {
    case "forget":
      // Forgetting one never sends another: each keeps its own moment.
      return {
        pending: pending.includes(action.id)
          ? pending
          : [...pending, action.id],
        send: [],
      };
    case "undo":
      return { pending: pending.filter((id) => id !== action.id), send: [] };
    case "expire":
      // Only a picture still waiting goes: one brought back stays.
      return pending.includes(action.id)
        ? {
            pending: pending.filter((id) => id !== action.id),
            send: [action.id],
          }
        : { pending, send: [] };
    case "leave":
      // Leaving the page while undos are open sends them: it is what was
      // asked for, and dropping them would bring the pictures back
      // unannounced.
      return { pending: [], send: pending };
  }
}

/** The status line while forgets wait, naming how many. */
export function forgottenLine(lang: UiLang, count: number) {
  return count === 1
    ? tri(lang, "Imagem esquecida.", "Image forgotten.", "Imagen olvidada.")
    : tri(
        lang,
        `${count} imagens esquecidas.`,
        `${count} images forgotten.`,
        `${count} imágenes olvidadas.`,
      );
}

/** The focus target for "nothing of the strip is left": the panel's button. */
const FALLBACK = "fallback";

/** A thumbnail's frame, a picture to use or one to forget. */
const thumbClass =
  "relative grid h-11 place-items-center overflow-hidden rounded-9 border border-control bg-panel p-0 text-muted";

export function ProfileImageHistory({
  kind,
  read,
  current,
  onSelect,
  focusFallback,
  lang,
}: {
  kind: "AVATAR" | "BANNER";
  read: ApiState<{ data: ImageHistorySlot[] }>;
  current: string | null;
  /** Applies a slot. The parent owns the write, since it owns the form. */
  onSelect: (url: string) => Promise<void> | void;
  /**
   * Where focus goes when the strip leaves from under it (the last undo ran
   * out): the panel's Trocar button, rather than the top of the page.
   */
  focusFallback?: RefObject<HTMLElement | null>;
  lang: UiLang;
}) {
  const slots = read.payload?.data ?? [];
  const [pending, setPending] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [managing, setManaging] = useState(false);
  // Forgetting deletes the stored picture for good, so each forget waits a
  // moment first, with its own timer: the picture stays in its place with
  // "Desfazer" until its delete is actually sent. The ref is what the timers
  // and the unmount read; the state is what the row draws.
  const [waiting, setWaiting] = useState<PendingForgets>([]);
  const forgets = useRef<PendingForgets>([]);
  const timers = useRef(new Map<string, number>());
  // Deletes already sent. Their slots stay out of the strip until the list
  // is read again, instead of coming back for the length of the request (the
  // end of an undo used to show the picture again until the reload
  // answered).
  const [sent, setSent] = useState<ReadonlySet<string>>(() => new Set());
  const { reload } = read;
  const labelId = useId();
  const strip = useRef<HTMLDivElement>(null);

  // Where focus goes once the strip has redrawn. Keys are a slot's id, for
  // whichever control it has now (use, forget or Desfazer), and "toggle"; a
  // control no longer drawn hands focus to the panel's button.
  const controls = useRef<Record<string, HTMLElement | null>>({});
  const focusNext = useRef<string | null>(null);
  // The row as last drawn, for a timer that ends renders after it started.
  const shown = useRef<readonly string[]>([]);

  async function commitForget(id: string) {
    setSent((ids) => new Set(ids).add(id));
    const { error } = await settle(
      api.delete<{ data: unknown }>(`/profile/images/${id}`),
    );
    if (error) {
      setSent((ids) => {
        const next = new Set(ids);
        next.delete(id);
        return next;
      });
      setFailed(true);
    }
    reload();
  }

  function step(action: ForgetAction) {
    const next = stepForgets(forgets.current, action);
    forgets.current = next.pending;
    setWaiting(next.pending);
    for (const id of next.send) void commitForget(id);
  }

  // The one on the profile right now is not offered as something to switch
  // to. A forgotten one still waiting keeps its place.
  const offered = slots.filter(
    (slot) => getMediaUrl(slot.image_url) !== current && !sent.has(slot.id),
  );
  const forgetting = managing && offered.length > 0;

  useEffect(() => {
    shown.current = offered.map(({ id }) => id);
    const next = focusNext.current;
    if (!next) return;
    focusNext.current = null;
    (controls.current[next] ?? focusFallback?.current)?.focus();
  });

  // Leaving the tab while undos are open sends their deletes, without the
  // state updates of a strip that is gone.
  useEffect(() => {
    const running = timers.current;
    return () => {
      for (const timer of running.values()) window.clearTimeout(timer);
      running.clear();
      const { send } = stepForgets(forgets.current, { type: "leave" });
      forgets.current = [];
      for (const id of send)
        void settle(api.delete<{ data: unknown }>(`/profile/images/${id}`));
    };
  }, []);

  function forget(slot: ImageHistorySlot) {
    if (pending || timers.current.has(slot.id)) return;
    // Focus stays in the picture's place, on the "Desfazer" now there.
    focusNext.current = slot.id;
    setFailed(false);
    step({ type: "forget", id: slot.id });
    timers.current.set(
      slot.id,
      window.setTimeout(() => expire(slot.id), UNDO_MS),
    );
  }

  function expire(id: string) {
    timers.current.delete(id);
    // The picture leaves the row now. Focus on its "Desfazer" goes to the
    // picture that takes its place, or the one before it at the end of the
    // row. With none left the strip goes too, and the mode with it: focus
    // anywhere in it goes to the panel's button.
    const order = shown.current;
    const rest = order.filter((other) => other !== id);
    // Two timers can end before React draws again (a background tab wakes
    // them together): the next one reads this row, not the drawn one.
    shown.current = rest;
    const active = document.activeElement;
    if (active && active === controls.current[id]) {
      const index = order.indexOf(id);
      focusNext.current = rest[index] ?? rest[index - 1] ?? FALLBACK;
    } else if (rest.length === 0 && active && strip.current?.contains(active))
      focusNext.current = FALLBACK;
    if (rest.length === 0) setManaging(false);
    step({ type: "expire", id });
  }

  function undo(slot: ImageHistorySlot) {
    const timer = timers.current.get(slot.id);
    if (timer !== undefined) window.clearTimeout(timer);
    timers.current.delete(slot.id);
    // Back to the picture's own control, in the same place.
    focusNext.current = slot.id;
    step({ type: "undo", id: slot.id });
  }

  function finish() {
    focusNext.current = "toggle";
    setManaging(false);
  }

  async function apply(slot: ImageHistorySlot) {
    if (pending) return;
    setPending(slot.id);
    setFailed(false);
    try {
      // The panel asks for the list again once the picture has changed.
      await onSelect(getMediaUrl(slot.image_url));
    } catch {
      setFailed(true);
    } finally {
      setPending(null);
    }
  }

  const banner = kind === "BANNER";
  const width = banner ? "w-21" : "w-11";
  const label = (
    <span
      id={labelId}
      className={cn(eyebrowClass, "inline-flex items-center gap-1.25")}
    >
      <History size={13} aria-hidden />
      {tri(lang, "Usadas antes", "Used before", "Usadas antes")}
    </span>
  );
  const frame = "grid min-w-0 gap-2";
  // The heading's row is the height of the button beside it.
  const head = "flex min-h-8 items-center gap-3 pointer-coarse:min-h-10";

  // The row keeps its place while the list is on its way, so the cards under
  // it do not jump down once it arrives.
  if (read.loading && !read.payload)
    return (
      <div className={frame} aria-hidden>
        <div className={head}>
          {label}
          <span className="skeleton-block h-8 w-20 rounded-8 pointer-coarse:h-10" />
        </div>
        <div className="flex gap-2">
          {Array.from({ length: 3 }, (_, index) => (
            <span
              key={index}
              className={cn("skeleton-block h-11 rounded-9", width)}
            />
          ))}
        </div>
      </div>
    );

  if (offered.length === 0 && !read.error && !failed) return null;

  return (
    <div
      ref={strip}
      className={frame}
      data-kind={kind.toLowerCase()}
      data-forgetting={forgetting || undefined}
      onKeyDown={(event) => {
        if (forgetting && cancelsRow(event)) finish();
      }}
    >
      {read.error != null && (
        <LoadError
          lang={lang}
          onRetry={reload}
          what={tri(
            lang,
            "as imagens anteriores",
            "the previous images",
            "las imágenes anteriores",
          )}
        />
      )}
      {failed && (
        <p className="m-0 text-11 text-danger" role="alert">
          {tri(
            lang,
            "Não foi possível atualizar esta imagem. Tente novamente.",
            "Could not update this image. Try again.",
            "No se pudo actualizar esta imagen. Intenta de nuevo.",
          )}
        </p>
      )}
      <div className={head}>
        {label}
        {offered.length > 0 && (
          <button
            type="button"
            ref={(node) => {
              controls.current.toggle = node;
            }}
            className={buttonClass({ size: "sm" })}
            data-ui
            data-history-manage
            aria-describedby={labelId}
            disabled={pending !== null}
            onClick={() => (forgetting ? finish() : setManaging(true))}
          >
            {forgetting
              ? tri(lang, "Concluir", "Done", "Listo")
              : tri(lang, "Gerenciar", "Manage", "Gestionar")}
          </button>
        )}
      </div>
      {offered.length > 0 && (
        <ul
          className="m-0 flex list-none flex-wrap gap-2 p-0 pointer-coarse:gap-3"
          aria-labelledby={labelId}
        >
          {offered.map((slot, index) => {
            const held = waiting.includes(slot.id);
            const picture = (
              <Image
                src={getMediaUrl(slot.image_url)}
                alt=""
                fill
                sizes="84px"
                className={cn("object-cover", held && "opacity-40")}
                unoptimized
              />
            );
            const place = `${index + 1}`;
            const total = `${offered.length}`;
            // One control per picture at a time, so focus can follow the
            // picture whichever it has.
            const keep = (node: HTMLElement | null) => {
              controls.current[slot.id] = node;
            };
            return (
              <li
                key={slot.id}
                className={cn("grid gap-1.5", width)}
                data-history-waiting={held || undefined}
              >
                {held ? (
                  <>
                    {/* Forgotten, its delete not sent yet: the picture
                        keeps its place, faded, and "Desfazer" takes the
                        trash's, in or out of the mode. */}
                    <span className={cn(thumbClass, width)}>{picture}</span>
                    <Tooltip
                      label={tri(lang, "Desfazer", "Undo", "Deshacer")}
                      side="bottom"
                    >
                      <button
                        type="button"
                        ref={keep}
                        className={buttonClass({
                          size: "sm",
                          className: "w-full px-0",
                        })}
                        data-ui
                        data-history-undo
                        onClick={(event) => {
                          // The second click of a double click on the trash
                          // lands here, in its place: one decision, not two.
                          if (event.detail > 1) return;
                          undo(slot);
                        }}
                        aria-label={tri(
                          lang,
                          `Desfazer: manter a imagem ${place} de ${total}`,
                          `Undo: keep image ${place} of ${total}`,
                          `Deshacer: conservar la imagen ${place} de ${total}`,
                        )}
                      >
                        <Undo2 size={14} aria-hidden />
                      </button>
                    </Tooltip>
                  </>
                ) : forgetting ? (
                  <>
                    {/* The picture alone, not a control: in this mode a
                        tap on it does nothing, rather than putting it back
                        on the profile. */}
                    <span className={cn(thumbClass, width)}>{picture}</span>
                    {/* Under the picture, never over it: 32px, 40px under a
                        finger, the full width of its picture. */}
                    <Tooltip
                      label={tri(lang, "Esquecer", "Forget", "Olvidar")}
                      side="bottom"
                    >
                      <button
                        type="button"
                        ref={keep}
                        className={buttonClass({
                          size: "sm",
                          className:
                            "w-full px-0 hover:not-disabled:border-danger hover:not-disabled:text-danger",
                        })}
                        data-ui
                        data-history-forget
                        onClick={(event) => {
                          // Double clicking "Desfazer" brings the trash back
                          // under the second click, which is not a forget.
                          if (event.detail > 1) return;
                          forget(slot);
                        }}
                        aria-label={tri(
                          lang,
                          `Esquecer a imagem ${place} de ${total}`,
                          `Forget image ${place} of ${total}`,
                          `Olvidar la imagen ${place} de ${total}`,
                        )}
                      >
                        <Trash2 size={14} aria-hidden />
                      </button>
                    </Tooltip>
                  </>
                ) : (
                  <button
                    type="button"
                    ref={keep}
                    className={cn(
                      thumbClass,
                      width,
                      "transition-colors duration-(--motion-quick) hover:not-disabled:border-brand focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright disabled:cursor-not-allowed",
                    )}
                    data-ui
                    onClick={() => void apply(slot)}
                    disabled={pending !== null}
                    aria-label={tri(
                      lang,
                      `Usar a imagem ${place} de ${total} novamente`,
                      `Use image ${place} of ${total} again`,
                      `Usar la imagen ${place} de ${total} de nuevo`,
                    )}
                  >
                    {pending === slot.id ? (
                      <LoaderCircle className="spin" size={16} aria-hidden />
                    ) : (
                      picture
                    )}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {/* In the page from the start, so a reader hears the line when it
          arrives; a live region that appears with its text is often missed.
          Each picture's "Desfazer" is in its place in the row. */}
      <p
        className={waiting.length > 0 ? "m-0 text-11 text-dim" : "sr-only"}
        role="status"
      >
        {waiting.length > 0 && forgottenLine(lang, waiting.length)}
      </p>
    </div>
  );
}
