"use client";
import type { SocialEntry } from "@/features/activity/types";

import { SpoilerFlagField } from "@/components/shared/spoiler-flag-field";
import { splitPlaytime } from "@/features/play/playtime";

import * as Dialog from "@/components/ui/dialog";
import { dialogBackdropClass } from "@/components/ui/dialog-skin";
import { EditorDialogHeader } from "@/components/shared/editor-dialog";
import { editorDialogClass } from "@/components/shared/editor-dialog-class";
import { Flag, LoaderCircle, Pencil, Play, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, settle } from "@/shared/api/api-client";
import { viewerFetch } from "@/shared/api/viewer-fetch";
import { useEffect, useRef, useState } from "react";
import { useLocalToday } from "@/shared/hooks/use-local-today";
import { entryTimeInputValue } from "@/features/journal/journal-entry";
import { firstSessionDay } from "@/features/journal/session-dates";
import {
  sessionDateMin,
  sessionEndMin,
  sessionFailureMessage,
} from "@/features/journal/session-release";

import { EditReviewDialog } from "@/features/reviews/components/edit-review-dialog";
import { VisibilitySelect } from "@/components/shared/visibility-select";
import { CompactField } from "@/components/shared/rich-text/compact-field";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { dialectLimit } from "@/shared/text/markdown/dialects";
import { screenshotPath } from "@/features/screenshots/screenshot-kind";

export function ActivityEntryActions({
  entry,
  lang,
  afterDelete,
  onRemoved,
}: {
  entry: SocialEntry;
  lang: UiLang;
  /**
   * Where to go once the entry is gone. In a feed the row simply disappears,
   * so refreshing in place is right; on the entry's own page refreshing leaves
   * the author staring at a page whose subject no longer exists, so those
   * callers pass the destination to leave for.
   */
  afterDelete?: string;
  /**
   * For a feed that fetched its own entries. "The row simply disappears" is
   * only true where the feed is a server component: the home feed and the
   * search results hold their rows in state, and a refresh of the route
   * leaves those exactly as they were.
   */
  onRemoved?: () => void;
}) {
  const { id, kind } = entry;
  const t = uiText(lang);
  const router = useRouter();
  const today = useLocalToday();
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState(false);
  const [armed, setArmed] = useState(false);
  const disarmTimer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (disarmTimer.current) window.clearTimeout(disarmTimer.current);
    },
    [],
  );
  const [error, setError] = useState<string | null>(null);
  const [journeyStart, setJourneyStart] = useState(entry.playedOn ?? today);
  const [journeyEnd, setJourneyEnd] = useState(entry.endedOn ?? "");
  // A session is not dated before its game came out. One already dated
  // earlier keeps its own date as the floor, so it saves unchanged.
  const firstDay = firstSessionDay(entry.game?.releaseTimestamp);
  const [startedAt, setStartedAt] = useState(
    entryTimeInputValue(entry.startedAt),
  );
  const [marksStart, setMarksStart] = useState(Boolean(entry.marksStart));
  const [marksFinish, setMarksFinish] = useState(Boolean(entry.marksFinish));
  const [visibility, setVisibility] = useState(entry.visibility);
  const [spoilers, setSpoilers] = useState(entry.spoilers);
  // The field draws what it is given; the form still reads the note from
  // `FormData` (its textarea, then its editor's hidden input).
  const [note, setNote] = useState(entry.content ?? "");
  const totalMinutes = entry.minutes ?? 0;
  const split = splitPlaytime(totalMinutes);
  const [hoursValue, setHoursValue] = useState(split.hours);
  const [minutesValue, setMinutesValue] = useState(split.minutes);
  async function remove() {
    if (pending) return;
    if (!armed) {
      setArmed(true);
      if (disarmTimer.current) window.clearTimeout(disarmTimer.current);
      disarmTimer.current = window.setTimeout(() => setArmed(false), 4000);
      return;
    }
    if (disarmTimer.current) window.clearTimeout(disarmTimer.current);
    setArmed(false);
    setPending(true);
    setError(null);
    // A shot or a clip is deleted through its own route, which is where the
    // storage objects are removed alongside the row. The other two are v1
    // resources and go through the client.
    const { error: actionError } =
      kind === "screenshot"
        ? await settle(
            viewerFetch(`/api/screenshots?id=${encodeURIComponent(id)}`, {
              method: "DELETE",
            }).then((answer) => {
              if (!answer.ok) throw new Error("refused");
              return { data: null };
            }),
          )
        : await settle(
            api.delete<{ data: unknown }>(
              kind === "review" ? `/reviews/${id}` : `/journal/entries/${id}`,
            ),
          );
    if (actionError) {
      setError(t.couldNotRemove);
      setPending(false);
      return;
    }
    onRemoved?.();
    if (afterDelete) {
      router.replace(afterDelete);
      router.refresh();
      return;
    }
    router.refresh();
  }
  async function update(formData: FormData) {
    setPending(true);
    setError(null);
    const total =
      (Number(hoursValue) || 0) * 60 + Math.min(59, Number(minutesValue) || 0);
    const { error: actionError } = await settle(
      api.patch<{ data: unknown }>(`/journal/entries/${id}`, {
        played_on: journeyStart,
        ended_on: journeyEnd || null,
        started_at: startedAt || null,
        minutes: total > 0 ? total : null,
        note: formData.get("note"),
        contains_spoilers: formData.get("spoilers") === "on",
        visibility,
        marks_start: marksStart,
        marks_finish: marksFinish,
      }),
    );
    if (actionError)
      setError(
        sessionFailureMessage(
          actionError,
          lang,
          tri(
            lang,
            "Não foi possível atualizar a sessão.",
            "Could not update the session.",
            "No se pudo actualizar la sesión.",
          ),
        ),
      );
    else {
      setEditing(false);
      router.refresh();
    }
    setPending(false);
  }
  return (
    <>
      <div className="activity-entry-actions">
        {/* A shot's or a clip's editor lives on its own page, with the
            picture (or the player) at full size beside the fields, so this
            goes there rather than opening a second, smaller copy of it in
            the feed. */}
        {kind === "screenshot" ? (
          entry.publicId && (
            <Link
              href={screenshotPath(lang, {
                public_id: entry.publicId,
                kind: entry.mediaKind,
              })}
              prefetch={false}
            >
              <Pencil size={14} /> {t.edit}
            </Link>
          )
        ) : (
          <button
            type="button"
            data-context-action="edit"
            onClick={() => setEditing(true)}
          >
            <Pencil size={14} /> {t.edit}
          </button>
        )}
        <button
          type="button"
          onClick={remove}
          data-context-action="delete"
          disabled={pending}
          data-armed={armed || undefined}
        >
          {pending ? (
            <LoaderCircle className="spin" size={14} aria-hidden />
          ) : (
            <Trash2 size={14} />
          )}{" "}
          {pending
            ? t.removing
            : armed
              ? tri(
                  lang,
                  "Remover mesmo?",
                  "Really remove?",
                  "¿Quitar de verdad?",
                )
              : t.remove}
        </button>
        {error && <span role="alert">{error}</span>}
      </div>
      {kind === "review" && (
        <EditReviewDialog
          entry={entry}
          lang={lang}
          open={editing}
          onOpenChange={setEditing}
        />
      )}
      {kind === "diary" && (
        <Dialog.Root open={editing} onOpenChange={setEditing}>
          <Dialog.Portal>
            <Dialog.Overlay className={dialogBackdropClass()} />
            <Dialog.Content
              className={editorDialogClass()}
              aria-describedby={undefined}
            >
              <EditorDialogHeader
                title={tri(
                  lang,
                  "Editar jornada",
                  "Edit journey",
                  "Editar recorrido",
                )}
                closeLabel={t.close}
              />
              <form action={update} className="social-editor-form">
                <div className="social-form-row journey-date-fields">
                  <label>
                    <span>{t.from}</span>
                    <input
                      type="date"
                      min={sessionDateMin(entry.playedOn, firstDay)}
                      max={journeyEnd || today || undefined}
                      value={journeyStart}
                      onChange={(event) => {
                        const next = event.target.value;
                        setJourneyStart(next);
                        if (journeyEnd && journeyEnd < next) setJourneyEnd("");
                      }}
                      required
                    />
                  </label>
                  <label>
                    <span>
                      {tri(
                        lang,
                        "Até (opcional)",
                        "Until (optional)",
                        "Hasta (opcional)",
                      )}
                    </span>
                    <input
                      type="date"
                      min={sessionEndMin(journeyStart, entry.endedOn, firstDay)}
                      max={today || undefined}
                      value={journeyEnd}
                      onChange={(event) => setJourneyEnd(event.target.value)}
                    />
                  </label>
                  <label>
                    <span>
                      {tri(
                        lang,
                        "Horário (opcional)",
                        "Time of day (optional)",
                        "Hora (opcional)",
                      )}
                    </span>
                    <input
                      type="time"
                      value={startedAt}
                      onChange={(event) => setStartedAt(event.target.value)}
                    />
                  </label>
                </div>
                <div className="journey-milestones">
                  <button
                    type="button"
                    data-milestone="start"
                    aria-pressed={marksStart}
                    onClick={() => setMarksStart((value) => !value)}
                  >
                    <Play size={15} />
                    <span>
                      <strong>
                        {tri(
                          lang,
                          "Comecei o jogo aqui",
                          "Started the game here",
                          "Empecé el juego aquí",
                        )}
                      </strong>
                      <small>
                        {tri(
                          lang,
                          "Marca o início da jornada",
                          "Marks the journey start",
                          "Marca el inicio del recorrido",
                        )}
                      </small>
                    </span>
                  </button>
                  <button
                    type="button"
                    data-milestone="finish"
                    aria-pressed={marksFinish}
                    onClick={() => setMarksFinish((value) => !value)}
                  >
                    <Flag size={15} />
                    <span>
                      <strong>
                        {tri(
                          lang,
                          "Terminei o jogo aqui",
                          "Finished the game here",
                          "Terminé el juego aquí",
                        )}
                      </strong>
                      <small>
                        {tri(
                          lang,
                          "Marca o fim da jornada",
                          "Marks the journey end",
                          "Marca el fin del recorrido",
                        )}
                      </small>
                    </span>
                  </button>
                </div>
                <div className="journey-time-fields">
                  <span>
                    {tri(lang, "Tempo jogado", "Time played", "Tiempo jugado")}
                  </span>
                  <div>
                    <label>
                      <input
                        type="number"
                        min={0}
                        max={24}
                        inputMode="numeric"
                        placeholder="0"
                        value={hoursValue}
                        onChange={(event) => setHoursValue(event.target.value)}
                      />
                      <small>{tri(lang, "horas", "hours", "horas")}</small>
                    </label>
                    <b>:</b>
                    <label>
                      <input
                        type="number"
                        min={0}
                        max={59}
                        inputMode="numeric"
                        placeholder="0"
                        value={minutesValue}
                        onChange={(event) =>
                          setMinutesValue(event.target.value)
                        }
                      />
                      <small>
                        {tri(lang, "minutos", "minutes", "minutos")}
                      </small>
                    </label>
                  </div>
                </div>
                <CompactField
                  id={`entry-note-${id}`}
                  name="note"
                  dialect="note"
                  maxLength={dialectLimit("note", "entry") ?? undefined}
                  lang={lang}
                  label={tri(
                    lang,
                    "O que rolou na jornada",
                    "What happened",
                    "Qué pasó",
                  )}
                  rows={5}
                  value={note}
                  onChange={setNote}
                />
                <div className="social-form-row social-form-options">
                  <label>
                    <span>{t.visibility}</span>
                    <VisibilitySelect
                      value={visibility}
                      onChange={setVisibility}
                      lang={lang}
                    />
                  </label>
                  <SpoilerFlagField
                    lang={lang}
                    kind="session"
                    name="spoilers"
                    checked={spoilers}
                    onCheckedChange={setSpoilers}
                    className="col-span-full"
                  />
                </div>
                {error && (
                  <p className="social-form-error" role="alert">
                    {error}
                  </p>
                )}
                <footer>
                  <Dialog.Close type="button">{t.cancel}</Dialog.Close>
                  <button type="submit" disabled={pending}>
                    {pending && (
                      <LoaderCircle className="spin" size={15} aria-hidden />
                    )}
                    {pending ? t.saving : t.save}
                  </button>
                </footer>
              </form>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}
    </>
  );
}
