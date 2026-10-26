"use client";

import { SpoilerFlagField } from "@/components/shared/spoiler-flag-field";
import { eyebrowClass } from "@/components/ui/eyebrow";
import { Tooltip } from "@/components/ui/tooltip";
import { splitPlaytime } from "@/features/play/playtime";
import { cn } from "@/shared/utils/utils";
import { calendarDate } from "@/shared/utils/dates";
import { ConfirmDialog } from "@/features/library/components/confirm-dialog";
import {
  Calendar1,
  CalendarDays,
  Clock3,
  Flag,
  LoaderCircle,
  Pencil,
  Play,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import {
  entryTimeInputValue,
  formatEntryTime,
  JOURNAL_DAY_ENTRY_LIMIT,
} from "@/features/journal/journal-entry";
import { beforeReleaseMessage } from "@/features/journal/session-release";
import { JournalImageEditor, useJournalImages } from "./journal-image-editor";
import { type JourneySession } from "./journey-calendar";
import { playtimeCell } from "@/features/play/playtime";
import { useComposerDraft } from "@/features/drafts/components/use-composer-draft";
import { SaveDraftButton } from "@/features/drafts/components/save-draft-button";
import type { ComposerDraft } from "@/features/drafts/drafts";
import { VisibilitySelect } from "@/components/shared/visibility-select";
import {
  CommunityScopeSelect,
  type CommunityScope,
} from "@/components/shared/community-scope-select";
import { CompactField } from "@/components/shared/rich-text/compact-field";
import { dialectLimit } from "@/shared/text/markdown/dialects";
import type {
  DayPayload,
  SaveOutcome,
  Visibility,
} from "@/features/journal/types/journey-types";

/**
 * Where a step of the diary composer leads, named for it. The site has no
 * back buttons: a control that walks out of a step says the step it opens,
 * the calendar or the day, with that step's icon, so it reads the same in the
 * heading (an icon, with its name as the label and the tooltip) and in the
 * footer (the icon and the name).
 */
const STEPS = {
  calendar: {
    icon: CalendarDays,
    label: (lang: UiLang) => tri(lang, "Calendário", "Calendar", "Calendario"),
  },
  day: {
    icon: Calendar1,
    label: (lang: UiLang) =>
      tri(lang, "Registros do dia", "Day's entries", "Registros del día"),
  },
} as const;

type Step = keyof typeof STEPS;

/**
 * A session as the day lists it. `noteText` is its note's words, read on the
 * server by the game page (`markdownPlainText`, the note dialect), since the
 * list draws no Markdown and the browser never reads it
 * (docs/architecture/rich-text.md, section 6). Null or absent when no words
 * are left, or for a session the page has not read yet.
 */
type ListedSession = JourneySession & { noteText?: string | null };

/**
 * A session draft's title in the drafts list, which draws a title as it is:
 * the start of the note when it reads the same as plain words, or else the
 * journey's name, as a shot's draft does (`shotDraftTitle`). The note is
 * Markdown in the note dialect and its words are worked out on the server
 * only, so a note holding a marker (emphasis, code, a spoiler's bars, a
 * link's brackets, a tag or an entity, a heading, a quote, a list, a rule or
 * an indented code line at the start of a line) gives way to the journey.
 */
export function sessionDraftTitle(note: string, journeyTitle: string) {
  const words = note.replace(/\s+/g, " ").trim();
  if (
    !words ||
    /[*_`~\\&|<>[\]]|^(?: {4}|\t)|^\s*(?:#{1,6}(?:\s|$)|[-+]\s|\d+[.)]\s|[-=]{2,}\s*$)/m.test(
      note,
    )
  )
    return journeyTitle;
  // Cut by code points, so an emoji at the cut is never split in two.
  return Array.from(words).slice(0, 80).join("").trimEnd();
}

/** The heading's way out of a step: an icon button named for where it goes. */
function StepHeadingButton({
  to,
  lang,
  disabled,
  onClick,
}: {
  to: Step;
  lang: UiLang;
  disabled: boolean;
  onClick: () => void;
}) {
  const { icon: Icon, label } = STEPS[to];
  return (
    <Tooltip label={label(lang)}>
      <button
        type="button"
        data-motion="none"
        onClick={onClick}
        disabled={disabled}
        aria-label={label(lang)}
      >
        <Icon size={15} aria-hidden />
      </button>
    </Tooltip>
  );
}

/** The footer's way out of a step, with the same icon and name. */
function StepFooterButton({
  to,
  lang,
  disabled,
  onClick,
}: {
  to: Step;
  lang: UiLang;
  disabled: boolean;
  onClick: () => void;
}) {
  const { icon: Icon, label } = STEPS[to];
  return (
    <button type="button" onClick={onClick} disabled={disabled}>
      <Icon size={14} aria-hidden />
      {label(lang)}
    </button>
  );
}

/**
 * One day of the journal. A day can hold several entries, a morning run and a
 * late-night session are two records, not one averaged blob, so opening a day
 * lists what is already there and offers to add one more.
 */
export function JourneyDaySheet({
  day,
  sessions,
  journeyTitle,
  lang,
  pending,
  onBack,
  onEdit,
  onCreate,
  onRemoveDay,
}: {
  day: string;
  sessions: ListedSession[];
  journeyTitle: string;
  lang: UiLang;
  pending: boolean;
  onBack: () => void;
  onEdit: (session: JourneySession) => void;
  onCreate: () => void;
  onRemoveDay: () => Promise<boolean>;
}) {
  const t = uiText(lang);
  const [confirming, setConfirming] = useState(false);
  const [dayRemoving, setDayRemoving] = useState(false);
  const [dayFailed, setDayFailed] = useState(false);

  /**
   * Removing a day removes every entry written into it.
   *
   * It used to arm on the first press and go on the second, with four seconds
   * in between and nothing on screen saying the window had closed. That is the
   * same pattern the journey bin had, and the same fix: ask, name what is
   * going, and let the person read it before answering.
   */
  async function removeDay() {
    if (pending || dayRemoving || !sessions.length) return;
    setDayRemoving(true);
    setDayFailed(false);
    if (!(await onRemoveDay())) {
      setDayRemoving(false);
      setDayFailed(true);
    }
    setConfirming(false);
  }

  const dayLabel = calendarDate(day, lang, "withWeekday");
  const dayMinutes = sessions.reduce(
    (total, session) => total + (session.minutes ?? 0),
    0,
  );
  const full = sessions.length >= JOURNAL_DAY_ENTRY_LIMIT;

  return (
    <div className="social-editor-form journey-day-sheet">
      <div className="journey-day-heading">
        <StepHeadingButton
          to="calendar"
          lang={lang}
          disabled={pending}
          onClick={onBack}
        />
        <div>
          <span className={cn(eyebrowClass, "truncate")}>{journeyTitle}</span>
          <strong>{dayLabel}</strong>
        </div>
        {dayMinutes > 0 && (
          <em>
            <Clock3 size={12} /> {playtimeCell(dayMinutes)}
          </em>
        )}
      </div>
      {sessions.length ? (
        <ol className="journey-day-entries" aria-busy={pending || undefined}>
          {sessions.map((session, index) => {
            const clock = formatEntryTime(session.startedAt, lang);
            const length = playtimeCell(session.minutes);
            return (
              <li key={session.id}>
                <button
                  type="button"
                  disabled={pending || session.id.startsWith("temp-")}
                  onClick={() => onEdit(session)}
                >
                  <b>{clock ?? String(index + 1).padStart(2, "0")}</b>
                  <span>
                    {/* The note's words, never its Markdown. A note with
                        none left (only a spoiler, code or emoji) still says
                        it has one. */}
                    <strong>
                      {session.noteText ||
                        (session.note?.trim()
                          ? tri(
                              lang,
                              "Registro com anotação",
                              "Entry with a note",
                              "Registro con nota",
                            )
                          : tri(
                              lang,
                              "Registro sem anotação",
                              "Entry without a note",
                              "Registro sin nota",
                            ))}
                    </strong>
                    <small>
                      {[
                        length,
                        session.marksStart && t.start,
                        session.marksFinish && t.finish,
                        session.spoilers &&
                          tri(
                            lang,
                            "com spoilers",
                            "with spoilers",
                            "con spoilers",
                          ),
                      ]
                        .filter(Boolean)
                        .join(" · ") ||
                        tri(
                          lang,
                          "Sem tempo registrado",
                          "No time logged",
                          "Sin tiempo registrado",
                        )}
                    </small>
                  </span>
                  <Pencil size={14} aria-hidden />
                </button>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="social-empty-inline">
          {tri(
            lang,
            "Nenhum registro nesse dia ainda.",
            "Nothing logged on this day yet.",
            "Todavía no hay registros ese día.",
          )}
        </p>
      )}
      {dayFailed && (
        <p className="social-form-error" role="alert">
          {tri(
            lang,
            "Não foi possível excluir os registros desse dia.",
            "Could not delete this day's entries.",
            "No se pudieron eliminar los registros de ese día.",
          )}
        </p>
      )}
      <footer className="journey-day-actions">
        {sessions.length > 0 && (
          <button
            type="button"
            className="journey-day-remove"
            onClick={() => setConfirming(true)}
            disabled={pending}
            aria-busy={dayRemoving}
          >
            {dayRemoving ? (
              <LoaderCircle className="spin" size={14} aria-hidden />
            ) : (
              <Trash2 size={14} />
            )}{" "}
            {dayRemoving
              ? t.deleting
              : tri(lang, "Excluir o dia", "Delete the day", "Eliminar el día")}
          </button>
        )}
        <StepFooterButton
          to="calendar"
          lang={lang}
          disabled={pending}
          onClick={onBack}
        />
        <button
          type="button"
          onClick={onCreate}
          disabled={pending || full}
          data-primary
        >
          <Plus size={14} />
          {sessions.length
            ? tri(
                lang,
                "Novo registro nesse dia",
                "New entry on this day",
                "Nuevo registro ese día",
              )
            : tri(
                lang,
                "Registrar esse dia",
                "Log this day",
                "Registrar este día",
              )}
        </button>
      </footer>

      {/* Same shape as the journey bin's: name what is going, count it, and
          say it is final. */}
      <ConfirmDialog
        open={confirming}
        onOpenChange={(next) => {
          if (!next) setConfirming(false);
        }}
        lang={lang}
        icon={<Trash2 size={20} />}
        title={tri(
          lang,
          "Excluir esse dia?",
          "Delete this day?",
          "¿Eliminar este día?",
        )}
        description={tri(
          lang,
          `${sessions.length} ${sessions.length === 1 ? "registro" : "registros"} de ${dayLabel} saem junto, com as fotos, as curtidas e os comentários. Isso não pode ser desfeito.`,
          `${sessions.length} ${sessions.length === 1 ? "entry" : "entries"} from ${dayLabel} go with it, with their pictures, likes and comments. This cannot be undone.`,
          `${sessions.length} ${sessions.length === 1 ? "registro" : "registros"} de ${dayLabel} se van con él, con sus fotos, los me gusta y los comentarios. Esto no se puede deshacer.`,
        )}
        confirmLabel={dayRemoving ? t.deleting : t.delete}
        busy={dayRemoving}
        onConfirm={() => void removeDay()}
      />
    </div>
  );
}

/**
 * A session in progress, as a draft keeps it: the day and the journey it is
 * for, and the fields of the form. Pictures are not part of it; they are
 * attached once the session itself exists.
 */
export type SessionDraftPayload = Omit<DayPayload, "minutes"> & {
  day: string;
  journeyId: string | null;
  /** The two boxes as typed, not the total: a draft reopens as it was left. */
  hours: string;
  minutes: string;
};

export function JourneyEntryEditor({
  day,
  session,
  journeyTitle,
  lang,
  pending,
  onBack,
  backTo = "day",
  onSave,
  onRemove,
  draftGame,
  journeyId = null,
  draft = null,
  onDirtyChange,
}: {
  day: string;
  session: JourneySession | null;
  journeyTitle: string;
  lang: UiLang;
  pending: boolean;
  onBack: () => void;
  /**
   * The step `onBack` opens, which names the way out: the day's entries when
   * the session was opened from its day, the calendar when it was resumed from
   * a draft with no day open behind it.
   */
  backTo?: Step;
  onSave: (
    payload: DayPayload,
    commitImages: (entryId: string) => Promise<boolean>,
  ) => Promise<SaveOutcome>;
  onRemove?: () => Promise<boolean>;
  /** Given for a new session, which is the only kind there is a draft of. */
  draftGame?: { id: number; slug: string };
  journeyId?: string | null;
  draft?: ComposerDraft<SessionDraftPayload> | null;
  /**
   * Told whenever the form starts or stops holding something unsaved, so the
   * composer around it can ask before Escape, the backdrop or the way out to
   * the day or the calendar throw a half-written session away.
   */
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const t = uiText(lang);
  const images = useJournalImages(session?.id ?? null);
  const from = draft?.payload;
  const [time, setTime] = useState(
    from?.time ?? entryTimeInputValue(session?.startedAt),
  );
  const total = session?.minutes ?? 0;
  const split = splitPlaytime(total);
  const [hours, setHours] = useState(from?.hours ?? split.hours);
  const [minutes, setMinutes] = useState(from?.minutes ?? split.minutes);
  const [note, setNote] = useState(from?.note ?? session?.note ?? "");
  const [marksStart, setMarksStart] = useState(
    from?.marksStart ?? Boolean(session?.marksStart),
  );
  const [marksFinish, setMarksFinish] = useState(
    from?.marksFinish ?? Boolean(session?.marksFinish),
  );
  const [spoilers, setSpoilers] = useState(
    from?.spoilers ?? Boolean(session?.spoilers),
  );
  const [visibility, setVisibility] = useState<Visibility>(
    from?.visibility ?? session?.visibility ?? "PUBLIC",
  );
  const [commentsScope, setCommentsScope] = useState<CommunityScope>(
    from?.commentsScope ?? session?.commentsScope ?? "EVERYONE",
  );
  const drafts = useComposerDraft<SessionDraftPayload>({
    kind: "session",
    game: draftGame ?? { id: 0, slug: "" },
    initial: draft,
  });
  // The form as one value, to tell an untouched session from an edited one:
  // what it opened with, and what was last kept as a draft.
  const snapshot = JSON.stringify([
    time,
    hours,
    minutes,
    note,
    marksStart,
    marksFinish,
    spoilers,
    visibility,
    commentsScope,
  ]);
  const [openedWith] = useState(snapshot);
  const [draftedAs, setDraftedAs] = useState<string | null>(null);
  const dirty =
    (snapshot !== openedWith && snapshot !== draftedAs) || images.changed;
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);
  function saveDraft() {
    const keeping = snapshot;
    void drafts
      .save(sessionDraftTitle(note, journeyTitle), {
        day,
        journeyId,
        hours,
        minutes,
        time,
        note,
        marksStart,
        marksFinish,
        spoilers,
        visibility,
        commentsScope,
      })
      .then((saved) => {
        if (saved) setDraftedAs(keeping);
      });
  }
  const [failure, setFailure] = useState<"save" | "remove" | null>(null);
  // The release's day when the save was refused for a date before it, so
  // the failure says why rather than only that it failed.
  const [refusedFor, setRefusedFor] = useState<string | null>(null);
  // Owned here rather than read from the parent's `pending`: the form action
  // runs inside a transition, so the parent's flag is a low-priority update and
  // the button could sit there looking idle through a multi-image upload.
  const [saving, setSaving] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removePending, setRemovePending] = useState(false);

  const rangeLabel = calendarDate(session?.start ?? day, lang, "withWeekday");

  /**
   * `written` is the note as its field sends it with the form: the editor's
   * checked text in its hidden input (a save it refuses stops the submit,
   * with its notice under the field), or the textarea's while the field is
   * still one. `note` is what is typed, for the draft and the counter.
   */
  async function submit(written: string) {
    if (saving || images.loading || !images.ready) return;
    setFailure(null);
    setRefusedFor(null);
    setSaving(true);
    const totalMinutes =
      (Number(hours) || 0) * 60 + Math.min(59, Number(minutes) || 0);
    const saved = await onSave(
      {
        minutes: totalMinutes > 0 ? totalMinutes : null,
        time,
        note: written,
        marksStart,
        marksFinish,
        spoilers,
        visibility,
        commentsScope,
      },
      images.commit,
    );
    // "images" already surfaced its own message inside the gallery editor, and
    // the entry is stored, so it must not claim the session failed to save.
    if (typeof saved === "object") {
      setFailure("save");
      setRefusedFor(saved.beforeRelease);
    } else if (saved === "failed") setFailure("save");
    else void drafts.clear();
    // On "saved" the editor is unmounting; leaving the spinner up avoids a
    // flash of the idle label on the way out.
    if (saved !== "saved") setSaving(false);
  }

  /**
   * Deletes the session once its dialog is answered. It was a bin that armed
   * itself on the first press and went on a second within four seconds, the
   * pattern the day and the journey bins had already left behind. On success
   * the composer closes this editor; on failure the dialog stays and says so.
   */
  async function remove() {
    if (!onRemove || pending || removePending) return;
    setRemovePending(true);
    setFailure(null);
    const removed = await onRemove();
    if (!removed) {
      setRemovePending(false);
      setFailure("remove");
    }
  }

  return (
    /* A plain submit handler, not `action={submit}`: React runs a form action
       inside a transition, which makes the `saving` flag a deferred update and
       let the button sit there looking idle through a long image upload. */
    <form
      className="social-editor-form journey-day-editor"
      onSubmit={(event) => {
        event.preventDefault();
        const written = new FormData(event.currentTarget).get("note");
        void submit(typeof written === "string" ? written : note);
      }}
    >
      <div className="journey-day-heading">
        <StepHeadingButton
          to={backTo}
          lang={lang}
          disabled={pending}
          onClick={onBack}
        />
        <div>
          <span className={cn(eyebrowClass, "truncate")}>{journeyTitle}</span>
          <strong>{rangeLabel}</strong>
        </div>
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
        <span>{tri(lang, "Tempo jogado", "Time played", "Tiempo jugado")}</span>
        <div>
          <label>
            <input
              type="number"
              min={0}
              max={24}
              inputMode="numeric"
              placeholder="0"
              value={hours}
              onChange={(event) => setHours(event.target.value)}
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
              value={minutes}
              onChange={(event) => setMinutes(event.target.value)}
            />
            <small>{tri(lang, "minutos", "minutes", "minutos")}</small>
          </label>
        </div>
      </div>
      {/* The hour is optional: a day is enough for most entries, and only
          people who log several sessions a day need to tell them apart. */}
      <div className="journey-clock-field">
        <label htmlFor="diary-time">
          <span>{tri(lang, "Horário", "Time of day", "Hora")}</span>
          <small>{t.optional}</small>
        </label>
        <div>
          <input
            id="diary-time"
            type="time"
            value={time}
            onChange={(event) => setTime(event.target.value)}
          />
          {time && (
            <button
              type="button"
              data-quiet
              onClick={() => setTime("")}
              aria-label={tri(
                lang,
                "Remover horário",
                "Remove time of day",
                "Quitar la hora",
              )}
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>
      {/* The journal's note dialect: drawn on its page by the review
          renderer, as before (docs/architecture/rich-text.md, section 3). */}
      <CompactField
        id="diary-note"
        name="note"
        dialect="note"
        maxLength={dialectLimit("note", "entry") ?? undefined}
        lang={lang}
        label={tri(lang, "O que rolou na sessão", "What happened", "Qué pasó")}
        rows={4}
        value={note}
        onChange={setNote}
        placeholder={tri(
          lang,
          "Conte o que você fez nesse dia.",
          "Tell what you did on this day.",
          "Cuenta lo que hiciste ese día.",
        )}
      />
      <JournalImageEditor
        state={images}
        lang={lang}
        disabled={pending || saving}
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
        <label>
          <span>{t.comments}</span>
          <CommunityScopeSelect
            value={commentsScope}
            onChange={setCommentsScope}
            lang={lang}
          />
        </label>
        <SpoilerFlagField
          lang={lang}
          kind="session"
          checked={spoilers}
          onCheckedChange={setSpoilers}
          className="col-span-full"
        />
      </div>
      {failure === "save" && (
        <p className="social-form-error" role="alert">
          {refusedFor
            ? beforeReleaseMessage(lang, refusedFor)
            : tri(
                lang,
                "Não foi possível salvar a sessão.",
                "Could not save the session.",
                "No se pudo guardar la sesión.",
              )}
        </p>
      )}
      {onRemove && (
        <ConfirmDialog
          open={confirmRemove}
          onOpenChange={(next) => {
            setConfirmRemove(next);
            if (!next && failure === "remove") setFailure(null);
          }}
          lang={lang}
          icon={<Trash2 size={20} />}
          title={tri(
            lang,
            "Excluir esta sessão?",
            "Delete this session?",
            "¿Eliminar esta sesión?",
          )}
          description={tri(
            lang,
            `A sessão de ${rangeLabel} sai do diário com a anotação, o tempo e as fotos, e as curtidas e os comentários dela vão junto. Isso não pode ser desfeito.`,
            `The session from ${rangeLabel} leaves the diary with its note, time and pictures, and its likes and comments go with it. This cannot be undone.`,
            `La sesión del ${rangeLabel} sale del diario con su nota, su tiempo y sus fotos, y sus me gusta y comentarios se van con ella. Esto no se puede deshacer.`,
          )}
          confirmLabel={removePending ? t.deleting : t.delete}
          busy={removePending}
          error={
            failure === "remove"
              ? tri(
                  lang,
                  "Não foi possível excluir a sessão.",
                  "Could not delete the session.",
                  "No se pudo eliminar la sesión.",
                )
              : null
          }
          onConfirm={() => void remove()}
        />
      )}
      <footer className="journey-day-actions">
        {onRemove && (
          <button
            type="button"
            className="journey-day-remove"
            onClick={() => setConfirmRemove(true)}
            disabled={pending || removePending}
            aria-busy={removePending}
          >
            {removePending ? (
              <LoaderCircle className="spin" size={14} aria-hidden />
            ) : (
              <Trash2 size={14} />
            )}{" "}
            {removePending ? t.deleting : t.delete}
          </button>
        )}
        <StepFooterButton
          to={backTo}
          lang={lang}
          disabled={pending || saving}
          onClick={onBack}
        />
        {draftGame && (
          <SaveDraftButton
            lang={lang}
            state={drafts.state}
            disabled={pending || saving}
            onSave={saveDraft}
          />
        )}
        <button
          type="submit"
          aria-busy={saving}
          data-loading={saving || undefined}
          disabled={pending || saving || images.loading || !images.ready}
        >
          {saving && <LoaderCircle className="spin" size={15} aria-hidden />}
          {saving
            ? t.saving
            : tri(lang, "Salvar sessão", "Save session", "Guardar sesión")}
        </button>
      </footer>
    </form>
  );
}
