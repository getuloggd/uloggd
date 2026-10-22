"use client";

import { tabCountClass } from "@/components/ui/tabs";
import * as Dialog from "@/components/ui/dialog";
import {
  reviewStudioDialogClass,
  reviewStudioHeaderClass,
  reviewStudioTitleClass,
} from "@/features/reviews/review-studio-dialog";
import { dialogBackdropClass } from "@/components/ui/dialog-skin";
import { EditorDialogHeader } from "@/components/shared/editor-dialog";
import { editorDialogClass } from "@/components/shared/editor-dialog-class";
import { calendarDate, localFormatter } from "@/shared/utils/dates";
import { formatVerdict } from "@/features/reviews/review-rating";
import { playtimeCell } from "@/features/play/playtime";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  Check,
  Clock3,
  Flag,
  Images,
  ListPlus,
  LoaderCircle,
  Map,
  Pencil,
  Play,
  Plus,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { api, settle } from "@/shared/api/api-client";
import Link from "next/link";
import { useId, useState } from "react";
import { compareEntriesWithinDay } from "@/features/journal/journal-entry";
import { defaultJourneyId } from "@/features/journal/default-journey";
import { journeyStartFinish } from "@/features/journal/journey-dates";
import { firstSessionDay } from "@/features/journal/session-dates";
import {
  beforeReleaseDay,
  notOutYet,
  notOutYetNotice,
  sessionFailureMessage,
} from "@/features/journal/session-release";
import { Tooltip } from "@/components/ui/tooltip";
import { UnsavedChangesGuard } from "@/components/ui/unsaved-changes";
import {
  ConfirmDialog,
  DiscardChangesDialog,
} from "@/features/library/components/confirm-dialog";
import { useLocalToday } from "@/shared/hooks/use-local-today";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { requestMineralCheck } from "@/features/wallet/mineral-check";
import {
  JourneyCalendar,
  type JourneyOption,
  type JourneySession,
} from "./journey-calendar";
import {
  ReviewStudioForm,
  legacyReviewDraftKey,
  reviewDraftKey,
  type ReviewFields,
  type ReviewFormInitial,
} from "@/features/reviews/components/review-studio-form";
import type { ComposerDraft } from "@/features/drafts/drafts";
import type { SessionDraftPayload } from "./journey-day-editor";
import type { ScreenshotDraftPayload } from "@/features/screenshots/components/screenshot-studio-form";
import { ScreenshotStudioForm } from "@/features/screenshots/components/screenshot-studio-form";
import type { CommunityScope } from "@/components/shared/community-scope-select";
import { AddGameToListDialog } from "@/features/lists/components/add-game-to-list-dialog";
import { StartPlaySession } from "@/features/play/components/start-play-session";
import { JourneyDaySheet, JourneyEntryEditor } from "./journey-day-editor";
import type {
  DayPayload,
  SaveOutcome,
} from "@/features/journal/types/journey-types";

type Mode = "review" | "diary" | "screenshot";
export type ReviewOption = {
  publicId: string;
  title: string | null;
  rating: number | null;
  ratingMode: "stars_5" | "level_5" | "score_10" | "score_100" | "recommend";
  recommended: boolean | null;
  createdAt: string;
  journeyTitle: string | null;
};
type SelectedJourney = string | "loose" | null;

/** A day removal is addressed by query, so it needs no body to travel. */
function removeDays(gameId: number, days: string[], journey: string | null) {
  const query = new URLSearchParams({
    igdb_id: String(gameId),
    days: days.join(","),
  });
  if (journey) query.set("journey_id", journey);
  return api.delete<{ data: unknown }>(`/journal/days?${query}`);
}

export function GameLogActions({
  game,
  viewerId,
  platforms,
  lang,
  logCount,
  journeys = [],
  journeyOptions = [],
  reviews = [],
  initialMode = null,
  initialJourneyId = null,
  initialDraft = null,
}: {
  game: {
    id: number;
    slug: string;
    name: string;
    releaseYear: number | null;
    /** Seconds; a session is not dated before it (session-dates.ts). */
    releaseTimestamp: number | null;
  };
  /** The account writing: unsent text in this browser is kept per account. */
  viewerId: string;
  platforms: string[];
  lang: UiLang;
  logCount: number;
  journeys?: JourneySession[];
  journeyOptions?: JourneyOption[];
  reviews?: ReviewOption[];
  initialMode?: Mode | null;
  /**
   * Preselects a journey when arriving from its own page, so "log a session"
   * lands on the form already pointing at the journey being read rather than
   * at whichever one happens to be first.
   */
  initialJourneyId?: string | null;
  /**
   * A draft being picked up from `/drafts`. The composer it belongs to opens
   * on its editor, filled in, rather than on the chooser in front of it.
   */
  initialDraft?: ComposerDraft | null;
}) {
  const sessionDraft =
    initialDraft?.kind === "session"
      ? (initialDraft as ComposerDraft<SessionDraftPayload>)
      : null;
  const t = uiText(lang);
  const router = useRouter();
  const [mode, setMode] = useState<Mode | null>(initialMode);
  const [open, setOpen] = useState(Boolean(initialMode));
  const [pending, setPending] = useState(false);
  const today = useLocalToday();
  // No session is dated before the game came out: the date controls stop at
  // its first allowed day, and a game not out yet offers no control that
  // could only be refused. Read on the UTC day the API checks, so the
  // server's render and the browser's agree.
  const firstDay = firstSessionDay(game.releaseTimestamp);
  const upcoming =
    game.releaseTimestamp !== null && notOutYet(game.releaseTimestamp)
      ? notOutYetNotice(lang, game.releaseTimestamp)
      : null;
  const [sessions, setSessions] = useState(journeys);
  const [journeyList, setJourneyList] = useState(journeyOptions);
  const [prevJourneys, setPrevJourneys] = useState(journeys);
  if (journeys !== prevJourneys) {
    setPrevJourneys(journeys);
    setSessions(journeys);
    setJourneyList(journeyOptions);
    setPending(false);
  }
  const hasLoose = sessions.some((session) => !session.journeyId);
  const [selectedJourney, setSelectedJourney] = useState<SelectedJourney>(
    // The one asked for, when it is real. A stale id in the URL falls back
    // rather than selecting nothing and leaving the form unusable.
    (sessionDraft?.payload.journeyId &&
      journeyOptions.find(
        (option) => option.id === sessionDraft.payload.journeyId,
      )?.id) ||
      (initialJourneyId &&
        journeyOptions.find((option) => option.id === initialJourneyId)?.id) ||
      defaultJourneyId(journeyOptions, journeys) ||
      (hasLoose ? "loose" : null),
  );
  const [namingTitle, setNamingTitle] = useState("");
  const [naming, setNaming] = useState<"create" | "rename" | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<JourneyOption | null>(null);
  const [journeyDeleting, setJourneyDeleting] = useState(false);
  /**
   * Both studios open on a chooser and only then show the editor. Stacking the
   * full list and the editor in one scroll made the dialog long enough that the
   * form was off-screen, and it got worse with every journey or review added.
   * `step` is what "Trocar" walks back to.
   */
  const [step, setStep] = useState<"choose" | "work">(
    initialDraft?.kind === "review" || sessionDraft ? "work" : "choose",
  );
  // A day is a list of entries now, so opening one lands on the day sheet;
  // the single-entry editor is a second step from there.
  const [openDay, setOpenDay] = useState<string | null>(null);
  const [dayEditor, setDayEditor] = useState<{
    day: string;
    session: JourneySession | null;
    savedId?: string;
  } | null>(
    sessionDraft?.payload.day
      ? { day: sessionDraft.payload.day, session: null }
      : null,
  );
  const [openDayValue, setOpenDayValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  // A session being written that has not been saved, or gallery items not
  // yet published. Closing the composer or walking back to the calendar asks
  // first, rather than throwing it away on Escape or a stray click on the
  // backdrop.
  const [entryDirty, setEntryDirty] = useState(false);
  // The gallery form's own words for closing while an item is being sent,
  // which the server may still publish; null for the usual question.
  const [entryDiscardText, setEntryDiscardText] = useState<string | null>(null);
  const [discard, setDiscard] = useState<{ proceed: () => void } | null>(null);
  function guardEntry(proceed: () => void) {
    if ((dayEditor || mode === "screenshot") && entryDirty)
      setDiscard({ proceed });
    else proceed();
  }

  const activeJourney =
    typeof selectedJourney === "string" && selectedJourney !== "loose"
      ? (journeyList.find((journey) => journey.id === selectedJourney) ?? null)
      : null;
  // A selection can outlive what it points at, a journey deleted in another
  // tab, or a create that failed server-side. Falling back keeps the editor
  // from silently writing sessions into a journey that is not there.
  const missingSelection =
    typeof selectedJourney === "string" &&
    selectedJourney !== "loose" &&
    !activeJourney;
  if (missingSelection)
    setSelectedJourney(
      defaultJourneyId(journeyList, sessions) ?? (hasLoose ? "loose" : null),
    );
  const entryJourney = activeJourney?.id ?? null;
  const currentSessions = sessions.filter((session) =>
    selectedJourney === "loose"
      ? !session.journeyId
      : session.journeyId === entryJourney,
  );
  function sessionsFor(day: string) {
    return currentSessions
      .filter(
        (session) =>
          day >= session.start && day <= (session.end ?? session.start),
      )
      .sort(compareEntriesWithinDay);
  }

  async function performReview(
    fields: ReviewFields,
    commentsScope: CommunityScope,
  ) {
    setPending(true);
    const { error: rpcError } = await settle(
      api.post<{ data: unknown }>("/reviews", {
        igdb_id: game.id,
        game_slug: game.slug,
        comments_scope: commentsScope,
        ...fields,
      }),
    );
    if (!rpcError) {
      requestMineralCheck();
      router.refresh();
      window.setTimeout(() => setOpen(false), 420);
    }
    setPending(false);
    return !rpcError;
  }

  async function submitJourneyName() {
    const title = namingTitle.trim();
    if (!title || pending) return;
    setPending(true);
    setError(null);
    if (naming === "rename" && activeJourney) {
      const { error: rpcError } = await settle(
        api.patch<{ data: unknown }>(`/journal/journeys/${activeJourney.id}`, {
          title,
        }),
      );
      if (rpcError) {
        setError(
          tri(
            lang,
            "Não foi possível renomear.",
            "Could not rename.",
            "No se pudo renombrar.",
          ),
        );
      } else {
        setJourneyList((current) =>
          current.map((journey) =>
            journey.id === activeJourney.id ? { ...journey, title } : journey,
          ),
        );
        setNaming(null);
        setNamingTitle("");
        router.refresh();
      }
      setPending(false);
      return;
    }
    const { data: row, error: rpcError } = await settle(
      api.post<{ data: Record<string, unknown> }>("/journal/journeys", {
        igdb_id: game.id,
        game_slug: game.slug,
        title,
      }),
    );
    if (rpcError || !row?.id) {
      setError(
        tri(
          lang,
          "Não foi possível criar a jornada.",
          "Could not create journey.",
          "No se pudo crear el recorrido.",
        ),
      );
    } else {
      const created = {
        id: String(row.id),
        title: String(row.title ?? title),
        publicId: (row.public_id as string | null) ?? null,
      };
      setJourneyList((current) => [...current, created]);
      setSelectedJourney(created.id);
      setNaming(null);
      setNamingTitle("");
      setStep("work");
      requestMineralCheck();
      router.refresh();
    }
    setPending(false);
  }

  /**
   * Deletes a journey, and with it every session inside it.
   *
   * `diary_entries.journey_id` cascades, so this is not a rename or an
   * unlink: the sessions go too. It used to be armed by a first click on the
   * bin and confirmed by a second within four seconds, with the first click on
   * an unselected journey doing something else entirely, which is a lot of
   * writing to lose to a mistimed double-click. It asks now, and says how
   * much is going.
   */
  async function deleteJourney(target: JourneyOption) {
    if (pending) return;
    setJourneyDeleting(true);
    setPending(true);
    const { error: rpcError } = await settle(
      api.delete<{ data: unknown }>(`/journal/journeys/${target.id}`),
    );
    if (rpcError) {
      setError(
        tri(
          lang,
          "Não foi possível excluir.",
          "Could not delete.",
          "No se pudo eliminar.",
        ),
      );
      setJourneyDeleting(false);
      setPending(false);
      return;
    }
    setJourneyList((current) =>
      current.filter((journey) => journey.id !== target.id),
    );
    setSessions((current) =>
      current.filter((session) => session.journeyId !== target.id),
    );
    if (selectedJourney === target.id) {
      const fallback =
        defaultJourneyId(
          journeyList.filter((journey) => journey.id !== target.id),
          sessions.filter((session) => session.journeyId !== target.id),
        ) ?? (hasLoose ? "loose" : null);
      setSelectedJourney(fallback);
      setStep("choose");
    }
    setJourneyDeleting(false);
    setPending(false);
    setDeleteTarget(null);
    router.refresh();
  }

  function showDay(day: string) {
    if (pending) return;
    setError(null);
    setDayEditor(null);
    setOpenDay(day);
  }

  function editEntry(day: string, session: JourneySession | null) {
    if (pending || session?.id.startsWith("temp-")) return;
    setError(null);
    setDayEditor({ day, session });
  }

  async function bulkAdd(days: string[]) {
    if (pending || selectedJourney === null) return;
    const fresh = days.filter((day) => !sessionsFor(day).length);
    if (!fresh.length) return;
    setError(null);
    setPending(true);
    setSessions((current) => [
      ...current,
      ...fresh.map((day) => ({
        id: `temp-${day}`,
        start: day,
        end: null,
        startedAt: null,
        createdAt: new Date().toISOString(),
        minutes: null,
        note: null,
        marksStart: false,
        marksFinish: false,
        spoilers: false,
        visibility: "PUBLIC" as const,
        commentsScope: "EVERYONE" as const,
        journeyId: entryJourney,
      })),
    ]);
    const { error: rpcError } = await settle(
      api.put<{ data: unknown }>("/journal/days", {
        igdb_id: game.id,
        game_slug: game.slug,
        days: fresh,
        journey_id: entryJourney,
      }),
    );
    if (rpcError) {
      setSessions(sessions);
      setPending(false);
      setError(sessionFailureMessage(rpcError, lang, t.couldNotSave));
    } else {
      requestMineralCheck();
      router.refresh();
    }
  }

  async function bulkRemove(days: string[]) {
    if (pending || selectedJourney === null) return;
    const daySet = new Set(days);
    const hit = (session: JourneySession) => {
      if (
        selectedJourney === "loose"
          ? session.journeyId
          : session.journeyId !== entryJourney
      )
        return false;
      for (const day of daySet) {
        if (day >= session.start && day <= (session.end ?? session.start))
          return true;
      }
      return false;
    };
    if (!sessions.some(hit)) return;
    setError(null);
    setPending(true);
    setSessions((current) => current.filter((session) => !hit(session)));
    const { error: rpcError } = await settle(
      removeDays(game.id, days, entryJourney),
    );
    if (rpcError) {
      setSessions(sessions);
      setPending(false);
      setError(t.couldNotRemove);
    } else {
      router.refresh();
    }
  }

  /**
   * Clearing a whole day. Reusing the calendar's bulk delete means the day
   * sheet and a drag-erase remove exactly the same rows, so the two paths
   * cannot disagree about what "this day" covers.
   */
  async function removeWholeDay(day: string) {
    if (pending || !sessionsFor(day).length) return false;
    setError(null);
    setPending(true);
    const { error: rpcError } = await settle(
      removeDays(game.id, [day], entryJourney),
    );
    if (rpcError) {
      setPending(false);
      setError(t.couldNotRemove);
      return false;
    }
    setSessions((current) =>
      current.filter(
        (session) =>
          !(day >= session.start && day <= (session.end ?? session.start)) ||
          (selectedJourney === "loose"
            ? Boolean(session.journeyId)
            : session.journeyId !== entryJourney),
      ),
    );
    setOpenDay(null);
    router.refresh();
    return true;
  }

  async function saveDay(
    payload: DayPayload,
    commitImages: (entryId: string) => Promise<boolean>,
  ): Promise<SaveOutcome> {
    if (!dayEditor) return "failed";
    setPending(true);
    const { session, day } = dayEditor;
    const existingId = session?.id ?? dayEditor.savedId;
    // The scope rides with the rest now, so a save is one call whether the
    // entry is new or not.
    const shared = {
      started_at: payload.time || null,
      minutes: payload.minutes,
      note: payload.note,
      contains_spoilers: payload.spoilers,
      visibility: payload.visibility,
      marks_start: payload.marksStart,
      marks_finish: payload.marksFinish,
      comments_scope: payload.commentsScope,
    };
    const { data, error: rpcError } = await settle(
      existingId
        ? api.patch<{ data: Record<string, unknown> }>(
            `/journal/entries/${existingId}`,
            {
              played_on: session?.start ?? day,
              ended_on: session?.end ?? null,
              ...shared,
            },
          )
        : api.post<{ data: Record<string, unknown> }>("/journal/entries", {
            igdb_id: game.id,
            game_slug: game.slug,
            played_on: day,
            journey_id: entryJourney,
            ...shared,
          }),
    );
    if (rpcError) {
      setPending(false);
      const release = beforeReleaseDay(rpcError);
      return release ? { beforeRelease: release } : "failed";
    }
    if (!existingId) requestMineralCheck();
    const entryId = existingId ?? data?.id;
    if (typeof entryId === "string") {
      // Keep the editor mounted so its pending image drafts survive. A retry
      // updates this entry instead of creating another session after an upload
      // failure.
      if (!existingId)
        setDayEditor((current) =>
          current === dayEditor ? { ...current, savedId: entryId } : current,
        );
      // Images can only be attached once the entry exists, so they are the last
      // step. The entry itself is already saved at this point, so a failure
      // here is reported as an image failure, saying the session could not be
      // saved would send the author back to rewrite a note that is safely
      // stored.
      if (!(await commitImages(entryId))) {
        setPending(false);
        router.refresh();
        return "images";
      }
    }
    setDayEditor(null);
    router.refresh();
    return "saved";
  }

  async function removeDay() {
    if (!dayEditor?.session) return false;
    setPending(true);
    const { error: rpcError } = await settle(
      api.delete<{ data: unknown }>(`/journal/entries/${dayEditor.session.id}`),
    );
    if (rpcError) {
      setPending(false);
      return false;
    }
    setDayEditor(null);
    router.refresh();
    return true;
  }

  const labels = {
    review: tri(lang, "Nova avaliação", "New review", "Nueva reseña"),
    // Plural, because the panel under it lists every journey of the game.
    // It said "Sua jornada" over a chooser headed "Suas jornadas".
    diary: tri(lang, "Suas jornadas", "Your journeys", "Tus recorridos"),
    list: tri(lang, "Adicionar à lista", "Add to list", "Añadir a la lista"),
    // Shots and clips, several at once: the gallery's own words.
    screenshot: tri(
      lang,
      "Publicar na galeria",
      "Post to gallery",
      "Publicar en la galería",
    ),
  };
  function openMode(nextMode: Mode) {
    setError(null);
    // Nothing to choose between on a game you have never written about, and
    // the step that asked was a heading, a count of zero, a sentence and a
    // button, in a dialog whose footer already carried the same button.
    setStep(nextMode === "review" && reviews.length === 0 ? "work" : "choose");
    setOpenDay(null);
    setDayEditor(null);
    setNaming(null);
    setNamingTitle("");
    setMode(nextMode);
    setOpen(true);
  }

  const namingOpen = naming !== null || selectedJourney === null;
  const journeyLabel =
    activeJourney?.title ??
    tri(lang, "Sessões avulsas", "Loose sessions", "Sesiones sueltas");
  const journeyMinutes = currentSessions.reduce(
    (total, session) => total + (session.minutes ?? 0),
    0,
  );
  const journeyDays = new Set(currentSessions.map((session) => session.start))
    .size;
  // The rule the run's own page follows too: a date written on the run first,
  // then the sessions marked as its start and finish.
  const { started: journeyStarted, finished: journeyFinished } =
    journeyStartFinish(activeJourney ?? {}, currentSessions);
  /**
   * A start or finish date, in a tile a fifth of the row wide.
   *
   * The year was always printed, and "26 de ago. de 2026" needs 123px in a
   * 120px tile: measured cut by three pixels at 1280, which is every session
   * logged this year. A date in the current year does not need to say which
   * year it is; one from another year still does.
   */
  const journeyDate = (value: string | null) => {
    if (!value) return "-";
    const when = new Date(`${value}T00:00:00Z`);
    const thisYear = when.getUTCFullYear() === new Date().getUTCFullYear();
    return calendarDate(
      when,
      lang,
      thisYear ? "dayMonthPadded" : "shortPadded",
    );
  };
  const reviewDate = localFormatter(lang, "shortPadded");
  const reviewScore = (review: ReviewOption) => {
    return formatVerdict(
      review.rating,
      review.ratingMode,
      review.recommended,
      lang,
    );
  };

  return (
    <>
      <div className="game-log-actions">
        {/* First, and the only one that is not a form: a session begins with
            one press and is filled in while it runs. A game not out yet has
            nothing to begin, so its cell says when it will. */}
        {upcoming ? (
          <NotOutYetControl {...upcoming} />
        ) : (
          <StartPlaySession
            game={game}
            lang={lang}
            journeyId={
              selectedJourney && selectedJourney !== "loose"
                ? selectedJourney
                : null
            }
          />
        )}
        <button type="button" onClick={() => openMode("review")}>
          <BookOpen size={15} /> {labels.review}
        </button>
        <button type="button" onClick={() => openMode("diary")}>
          <CalendarPlus size={15} />{" "}
          {tri(lang, "Registrar jornada", "Log journey", "Registrar recorrido")}
        </button>
        <button type="button" onClick={() => openMode("screenshot")}>
          <Images size={15} /> {labels.screenshot}
        </button>
        {logCount > 0 && (
          <Link href={`/${lang}/game/${game.slug}/logs`}>
            {tri(
              lang,
              `Ver registros (${logCount})`,
              `View logs (${logCount})`,
              `Ver registros (${logCount})`,
            )}
          </Link>
        )}
        <AddGameToListDialog
          game={game}
          lang={lang}
          trigger={
            <button type="button">
              <ListPlus size={15} /> {labels.list}
            </button>
          }
        />
      </div>
      <UnsavedChangesGuard
        dirty={open && entryDirty}
        lang={lang}
        message={
          mode === "screenshot" ? (entryDiscardText ?? undefined) : undefined
        }
      />
      <Dialog.Root
        open={open}
        onOpenChange={(next) => {
          if (pending) return;
          if (next) setOpen(true);
          else guardEntry(() => setOpen(false));
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className={dialogBackdropClass()} />
          <Dialog.Content
            className={
              mode === "review"
                ? reviewStudioDialogClass
                : editorDialogClass({
                    className:
                      mode === "diary"
                        ? "journey-studio-dialog sm:w-[min(720px,calc(100vw-32px))]"
                        : mode === "screenshot"
                          ? // A list of cards, a clip's timeline among them,
                            // as wide as the journeys' studio.
                            "sm:w-[min(720px,calc(100vw-32px))]"
                          : undefined,
                  })
            }
            aria-describedby={undefined}
          >
            {/* The year belongs to the game, so it sits in the line above
                its name rather than floating against the close button. */}
            <EditorDialogHeader
              kicker={
                mode ? (
                  <>
                    {labels[mode]}
                    {game.releaseYear ? (
                      <>
                        {" · "}
                        <time>{game.releaseYear}</time>
                      </>
                    ) : null}
                  </>
                ) : undefined
              }
              title={game.name}
              closeLabel={t.close}
              disabled={pending}
              className={
                mode === "review" ? reviewStudioHeaderClass : undefined
              }
              titleClassName={
                mode === "review" ? reviewStudioTitleClass : undefined
              }
            />
            {mode === "review" && step === "choose" && (
              <div className="social-editor-form studio-choose-step">
                <section className="review-history-strip" data-standalone>
                  <header>
                    <div>
                      <strong>
                        {tri(
                          lang,
                          "Suas avaliações",
                          "Your reviews",
                          "Tus reseñas",
                        )}
                        <span className={tabCountClass()}>
                          {reviews.length}
                        </span>
                      </strong>
                      <small>
                        {tri(
                          lang,
                          "Cada publicação vira uma avaliação independente.",
                          "Each publication becomes a separate review.",
                          "Cada publicación se convierte en una reseña independiente.",
                        )}
                      </small>
                    </div>
                  </header>
                  {/* No "new" chip: the footer's primary button is that
                      action, and two of it in one dialog reads as two
                      different things that do the same. */}
                  <ul>
                    {reviews.map((review) => {
                      const score = reviewScore(review);
                      return (
                        <li key={review.publicId}>
                          <Link
                            href={`/${lang}/review/${review.publicId}`}
                            onClick={() => setOpen(false)}
                          >
                            <div>
                              <strong>
                                {review.title ||
                                  tri(
                                    lang,
                                    "Avaliação sem título",
                                    "Untitled review",
                                    "Reseña sin título",
                                  )}
                              </strong>
                              <small>
                                {reviewDate.format(new Date(review.createdAt))}
                                {review.journeyTitle
                                  ? ` · ${review.journeyTitle}`
                                  : ""}
                              </small>
                            </div>
                            {score && (
                              <span>
                                {review.ratingMode === "recommend" ? (
                                  review.recommended ? (
                                    <Check size={11} />
                                  ) : (
                                    <X size={11} />
                                  )
                                ) : (
                                  <Star size={11} fill="currentColor" />
                                )}{" "}
                                {score}
                              </span>
                            )}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </section>
                <footer className="studio-choose-actions">
                  <Dialog.Close type="button">{t.cancel}</Dialog.Close>
                  <button
                    type="button"
                    data-primary
                    onClick={() => setStep("work")}
                  >
                    <Plus size={14} />
                    {tri(
                      lang,
                      "Escrever nova avaliação",
                      "Write a new review",
                      "Escribir nueva reseña",
                    )}
                  </button>
                </footer>
              </div>
            )}
            {mode === "review" && step === "work" && (
              <>
                <div className="studio-step-bar">
                  {/* Only when there is another one to switch to. On a first
                      review it led back to a step that has nothing in it. */}
                  {reviews.length > 0 && (
                    <button type="button" onClick={() => setStep("choose")}>
                      <ArrowLeft size={14} />
                      {tri(
                        lang,
                        "Trocar avaliação",
                        "Switch review",
                        "Cambiar reseña",
                      )}
                    </button>
                  )}
                  <span>
                    {tri(lang, "Nova avaliação", "New review", "Nueva reseña")}
                  </span>
                </div>
                <ReviewStudioForm
                  lang={lang}
                  platforms={platforms}
                  journeyOptions={journeyList}
                  draftKey={reviewDraftKey(viewerId, game.id)}
                  legacyDraftKey={legacyReviewDraftKey(game.id)}
                  draftGame={{ id: game.id, slug: game.slug }}
                  draft={
                    initialDraft?.kind === "review"
                      ? (initialDraft as ComposerDraft<ReviewFormInitial>)
                      : null
                  }
                  initial={
                    initialDraft?.kind === "review"
                      ? (initialDraft.payload as ReviewFormInitial)
                      : undefined
                  }
                  submitLabel={tri(
                    lang,
                    "Publicar nova avaliação",
                    "Publish new review",
                    "Publicar nueva reseña",
                  )}
                  busyLabel={tri(
                    lang,
                    "Publicando…",
                    "Publishing…",
                    "Publicando…",
                  )}
                  successLabel={tri(
                    lang,
                    "Nova avaliação publicada.",
                    "New review published.",
                    "Nueva reseña publicada.",
                  )}
                  onPerform={performReview}
                />
              </>
            )}
            {mode === "screenshot" && (
              <ScreenshotStudioForm
                game={game}
                lang={lang}
                onCancel={() => guardEntry(() => setOpen(false))}
                onDirtyChange={setEntryDirty}
                onDiscardTextChange={setEntryDiscardText}
                draft={
                  initialDraft?.kind === "screenshot"
                    ? (initialDraft as ComposerDraft<ScreenshotDraftPayload>)
                    : null
                }
              />
            )}
            {mode === "diary" &&
              step === "choose" &&
              !openDay &&
              !dayEditor && (
                <div className="social-editor-form journey-editor">
                  {/* Mirrors the review history strip: every journey for this
                    game is listed with its own size, selected in place, and
                    deleted from its own row, the old pill row scrolled the
                    titles off screen and hid delete behind a selection. */}
                  <section
                    className="journey-history-strip"
                    aria-busy={pending || undefined}
                  >
                    <header>
                      <div>
                        <small>
                          {tri(
                            lang,
                            "Cada jornada é uma passagem pelo jogo.",
                            "Each journey is one playthrough.",
                            "Cada recorrido es una partida.",
                          )}
                        </small>
                      </div>
                      <span className={tabCountClass()}>
                        {journeyList.length}
                      </span>
                    </header>
                    <ul>
                      <li data-lead>
                        <button
                          type="button"
                          data-new
                          disabled={pending}
                          data-active={naming === "create" || undefined}
                          onClick={() => {
                            setNaming("create");
                            setNamingTitle("");
                          }}
                        >
                          <Plus size={12} />
                          {tri(lang, "Nova", "New", "Nueva")}
                        </button>
                      </li>
                      {journeyList.map((journey) => {
                        const count = sessions.filter(
                          (session) => session.journeyId === journey.id,
                        ).length;
                        const active = selectedJourney === journey.id;
                        return (
                          <li
                            key={journey.id}
                            data-active={active || undefined}
                          >
                            <button
                              type="button"
                              disabled={pending}
                              aria-pressed={active}
                              onClick={() => {
                                setSelectedJourney(journey.id);
                                setNaming(null);
                                setStep("work");
                              }}
                            >
                              <Map size={13} aria-hidden />
                              <span>
                                <strong>{journey.title}</strong>
                                <small>
                                  {tri(
                                    lang,
                                    `${count} ${count === 1 ? "registro" : "registros"}`,
                                    `${count} ${count === 1 ? "entry" : "entries"}`,
                                    `${count} ${count === 1 ? "registro" : "registros"}`,
                                  )}
                                </small>
                              </span>
                              {active && <Check size={13} aria-hidden />}
                            </button>
                            {/* Asks about the journey whose bin was pressed.
                                It used to act on whichever journey happened to
                                be selected, so the first press on any other
                                one silently selected it instead of deleting
                                anything. */}
                            <button
                              type="button"
                              data-delete
                              disabled={pending}
                              aria-busy={
                                deleteTarget?.id === journey.id &&
                                journeyDeleting
                              }
                              aria-label={tri(
                                lang,
                                `Excluir ${journey.title}`,
                                `Delete ${journey.title}`,
                                `Eliminar ${journey.title}`,
                              )}
                              onClick={() => setDeleteTarget(journey)}
                            >
                              {deleteTarget?.id === journey.id &&
                              journeyDeleting ? (
                                <LoaderCircle
                                  className="spin"
                                  size={13}
                                  aria-hidden
                                />
                              ) : (
                                <Trash2 size={13} aria-hidden />
                              )}
                            </button>
                          </li>
                        );
                      })}
                      {hasLoose && (
                        <li
                          data-active={selectedJourney === "loose" || undefined}
                        >
                          <button
                            type="button"
                            disabled={pending}
                            aria-pressed={selectedJourney === "loose"}
                            onClick={() => {
                              setSelectedJourney("loose");
                              setNaming(null);
                              setStep("work");
                            }}
                          >
                            <CalendarDays size={13} aria-hidden />
                            <span>
                              <strong>
                                {tri(
                                  lang,
                                  "Sessões avulsas",
                                  "Loose sessions",
                                  "Sesiones sueltas",
                                )}
                              </strong>
                              <small>
                                {
                                  sessions.filter(
                                    (session) => !session.journeyId,
                                  ).length
                                }
                              </small>
                            </span>
                            {selectedJourney === "loose" && (
                              <Check size={13} aria-hidden />
                            )}
                          </button>
                        </li>
                      )}
                    </ul>
                  </section>
                  {namingOpen && (
                    <div className="journey-naming">
                      <span>
                        {naming === "rename"
                          ? tri(
                              lang,
                              "Renomear jornada",
                              "Rename journey",
                              "Renombrar recorrido",
                            )
                          : journeyList.length
                            ? tri(
                                lang,
                                `Nova jornada de ${game.name}`,
                                `New ${game.name} journey`,
                                `Nuevo recorrido de ${game.name}`,
                              )
                            : tri(
                                lang,
                                "Dê um nome à sua jornada",
                                "Name your journey",
                                "Ponle nombre a tu recorrido",
                              )}
                      </span>
                      <div>
                        <input
                          value={namingTitle}
                          maxLength={80}
                          autoFocus
                          disabled={pending}
                          placeholder={tri(
                            lang,
                            "ex: Primeira campanha, Replay…",
                            "e.g. First playthrough, Replay…",
                            "ej.: Primera campaña, Repetición…",
                          )}
                          onChange={(event) =>
                            setNamingTitle(event.target.value)
                          }
                          onKeyDown={(event) => {
                            if (event.key === "Enter") {
                              event.preventDefault();
                              void submitJourneyName();
                            }
                          }}
                        />
                        <button
                          type="button"
                          disabled={!namingTitle.trim() || pending}
                          onClick={() => void submitJourneyName()}
                        >
                          {pending ? (
                            <LoaderCircle
                              className="spin"
                              size={13}
                              aria-hidden
                            />
                          ) : (
                            <Check size={13} />
                          )}
                          {naming === "rename" ? t.save : t.create}
                        </button>
                        {naming !== null && selectedJourney !== null && (
                          <button
                            type="button"
                            data-quiet
                            onClick={() => setNaming(null)}
                          >
                            {t.cancel}
                          </button>
                        )}
                      </div>
                      {naming !== "rename" && (
                        <p>
                          {tri(
                            lang,
                            "Cada jornada é uma passagem pelo jogo. Você pode criar quantas quiser e registrar as sessões de cada uma.",
                            "Each journey is one playthrough. Create as many as you want and log each one's sessions.",
                            "Cada recorrido es una partida completa. Crea los que quieras y registra las sesiones de cada uno.",
                          )}
                        </p>
                      )}
                    </div>
                  )}
                  <footer className="studio-choose-actions">
                    <Dialog.Close type="button" disabled={pending}>
                      {t.cancel}
                    </Dialog.Close>
                    <button
                      type="button"
                      data-primary
                      disabled={pending || selectedJourney === null}
                      onClick={() => setStep("work")}
                    >
                      {tri(
                        lang,
                        "Abrir o diário",
                        "Open the journal",
                        "Abrir el diario",
                      )}
                      <ArrowRight size={14} />
                    </button>
                  </footer>
                </div>
              )}
            {mode === "diary" &&
              step === "work" &&
              !openDay &&
              !dayEditor &&
              selectedJourney !== null && (
                <div className="social-editor-form journey-editor">
                  <div className="studio-step-bar">
                    <button type="button" onClick={() => setStep("choose")}>
                      <ArrowLeft size={14} />
                      {tri(
                        lang,
                        "Trocar jornada",
                        "Switch journey",
                        "Cambiar recorrido",
                      )}
                    </button>
                    <span>{journeyLabel}</span>
                  </div>
                  {activeJourney && naming === null && (
                    <div className="journey-manage">
                      {activeJourney.publicId && (
                        <Link
                          href={`/${lang}/journal/${activeJourney.publicId}`}
                          onClick={() => setOpen(false)}
                        >
                          <Map size={12} />{" "}
                          {tri(
                            lang,
                            "Visualizar jornada",
                            "View journey",
                            "Ver recorrido",
                          )}
                        </Link>
                      )}
                      {/* Delete lives on the journey's own row in the strip
                        above; repeating it here made the selected journey the
                        only one that could be removed. */}
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => {
                          setNaming("rename");
                          setNamingTitle(activeJourney.title);
                        }}
                      >
                        <Pencil size={12} />{" "}
                        {tri(lang, "Renomear", "Rename", "Renombrar")}
                      </button>
                    </div>
                  )}
                  <div className="journey-editor-workspace">
                    <div className="journey-editor-summary">
                      <section className="journey-overview">
                        <header>
                          <div>
                            <span>
                              {tri(
                                lang,
                                "DIÁRIO DE JOGO",
                                "PLAY JOURNAL",
                                "DIARIO DE JUEGO",
                              )}
                            </span>
                            <strong>
                              {activeJourney?.title ??
                                tri(
                                  lang,
                                  "Sessões avulsas",
                                  "Loose sessions",
                                  "Sesiones sueltas",
                                )}
                            </strong>
                          </div>
                          <p>
                            {upcoming
                              ? `${upcoming.label}. ${upcoming.note}`
                              : tri(
                                  lang,
                                  "Toque em um dia para registrar o que aconteceu.",
                                  "Choose a day to record what happened.",
                                  "Elige un día para registrar lo que pasó.",
                                )}
                          </p>
                        </header>
                        <dl>
                          <div>
                            <dt>
                              <CalendarDays size={13} /> {t.sessions}
                            </dt>
                            <dd>{currentSessions.length}</dd>
                          </div>
                          {/* Entries and days stopped being the same number the
                              moment a day could hold more than one. */}
                          <div>
                            <dt>
                              <CalendarDays size={13} />{" "}
                              {tri(lang, "Dias", "Days", "Días")}
                            </dt>
                            <dd>{journeyDays || "-"}</dd>
                          </div>
                          <div>
                            <dt>
                              <Clock3 size={13} />{" "}
                              {tri(lang, "Tempo", "Time", "Tiempo")}
                            </dt>
                            <dd>{playtimeCell(journeyMinutes) ?? "-"}</dd>
                          </div>
                          <div>
                            <dt>
                              <Play size={12} /> {t.start}
                            </dt>
                            <dd>{journeyDate(journeyStarted)}</dd>
                          </div>
                          <div
                            data-finished={
                              Boolean(journeyFinished) || undefined
                            }
                          >
                            <dt>
                              <Flag size={12} /> {t.finish}
                            </dt>
                            <dd>{journeyDate(journeyFinished)}</dd>
                          </div>
                        </dl>
                      </section>
                      {!upcoming && (
                        <div className="journey-open-day">
                          <label>
                            <span>
                              {tri(
                                lang,
                                "Abrir um dia",
                                "Open a day",
                                "Abrir un día",
                              )}
                            </span>
                            <input
                              type="date"
                              min={firstDay ?? undefined}
                              max={today || undefined}
                              value={openDayValue || today}
                              onChange={(event) =>
                                setOpenDayValue(event.target.value)
                              }
                            />
                          </label>
                          <button
                            type="button"
                            disabled={!(openDayValue || today) || pending}
                            onClick={() => {
                              const day = openDayValue || today;
                              if (day) showDay(day);
                            }}
                          >
                            {t.open}
                          </button>
                        </div>
                      )}
                    </div>
                    {/* Every day of a game not out yet would be refused, so
                        the overview's line above says when they open
                        instead. */}
                    {!upcoming && (
                      <JourneyCalendar
                        lang={lang}
                        minDate={firstDay}
                        maxDate={today}
                        sessions={currentSessions}
                        busy={pending}
                        onDayOpen={showDay}
                        onBulkAdd={bulkAdd}
                        onBulkRemove={bulkRemove}
                      />
                    )}
                  </div>
                  {error && (
                    <p className="social-form-error" role="alert">
                      {error}
                    </p>
                  )}
                  <footer>
                    <Dialog.Close type="button" disabled={pending}>
                      {tri(lang, "Concluído", "Done", "Hecho")}
                    </Dialog.Close>
                  </footer>
                </div>
              )}
            {mode === "diary" && openDay && !dayEditor && (
              <JourneyDaySheet
                key={openDay}
                day={openDay}
                sessions={sessionsFor(openDay)}
                journeyTitle={journeyLabel}
                lang={lang}
                pending={pending}
                onBack={() => setOpenDay(null)}
                onEdit={(session) => editEntry(openDay, session)}
                onCreate={() => editEntry(openDay, null)}
                onRemoveDay={() => removeWholeDay(openDay)}
              />
            )}
            {mode === "diary" && dayEditor && (
              <JourneyEntryEditor
                key={dayEditor.day + (dayEditor.session?.id ?? "new")}
                day={dayEditor.day}
                session={dayEditor.session}
                journeyTitle={journeyLabel}
                lang={lang}
                pending={pending}
                // A session resumed from a saved draft has no day open behind
                // it, so leaving it lands on the calendar.
                backTo={openDay ? "day" : "calendar"}
                onBack={() => guardEntry(() => setDayEditor(null))}
                onDirtyChange={setEntryDirty}
                onSave={saveDay}
                onRemove={dayEditor.session ? removeDay : undefined}
                draftGame={
                  dayEditor.session
                    ? undefined
                    : { id: game.id, slug: game.slug }
                }
                journeyId={
                  selectedJourney && selectedJourney !== "loose"
                    ? selectedJourney
                    : null
                }
                draft={
                  !dayEditor.session &&
                  sessionDraft?.payload.day === dayEditor.day
                    ? sessionDraft
                    : null
                }
              />
            )}
            {/* Inside the composer, so they are its children: Escape closes
                the question, not the composer under it. */}
            <DiscardChangesDialog
              open={discard !== null}
              onOpenChange={(next) => {
                if (!next) setDiscard(null);
              }}
              lang={lang}
              description={
                mode === "screenshot"
                  ? (entryDiscardText ?? undefined)
                  : undefined
              }
              onDiscard={() => {
                const proceed = discard?.proceed;
                setDiscard(null);
                setEntryDirty(false);
                proceed?.();
              }}
            />
            {/* Deleting a journey takes its sessions with it: the foreign
                key cascades. That is worth a sentence and a second look, not
                a bin that arms itself for four seconds and disarms without
                saying so. */}
            <ConfirmDialog
              open={Boolean(deleteTarget)}
              onOpenChange={(next) => {
                if (!next && !pending) setDeleteTarget(null);
              }}
              lang={lang}
              icon={<Trash2 size={20} />}
              title={tri(
                lang,
                "Excluir esta jornada?",
                "Delete this journey?",
                "¿Eliminar este recorrido?",
              )}
              description={(() => {
                const count = deleteTarget
                  ? sessions.filter(
                      (session) => session.journeyId === deleteTarget.id,
                    ).length
                  : 0;
                const title = deleteTarget?.title ?? "";
                return count === 0
                  ? tri(
                      lang,
                      `“${title}” ainda não tem registros. Isso não pode ser desfeito.`,
                      `“${title}” has no entries yet. This cannot be undone.`,
                      `“${title}” aún no tiene registros. Esto no se puede deshacer.`,
                    )
                  : tri(
                      lang,
                      `“${title}” e ${count} ${count === 1 ? "registro" : "registros"} vão junto, com as fotos, as curtidas e os comentários. Isso não pode ser desfeito.`,
                      `“${title}” and ${count} ${count === 1 ? "entry" : "entries"} go with it, with their pictures, likes and comments. This cannot be undone.`,
                      `“${title}” y ${count} ${count === 1 ? "registro" : "registros"} se van con él, con sus fotos, los me gusta y los comentarios. Esto no se puede deshacer.`,
                    );
              })()}
              confirmLabel={journeyDeleting ? t.removing : t.delete}
              busy={journeyDeleting}
              onConfirm={() => {
                if (deleteTarget) void deleteJourney(deleteTarget);
              }}
            />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}

/**
 * Where "Jogando agora" sits, for a game not out yet: a control in the row's
 * frame that cannot be pressed, named for the release, with the reason as
 * its description and its tooltip (`notOutYetNotice`). `aria-disabled`
 * rather than `disabled`, so it can still be focused and pointed at to say
 * why. The row's frame and its hover come from an unlayered sheet
 * (`.game-log-actions button` in reviews/styles/detail.css), whose hover
 * leaves out an `aria-disabled` control. Only the icon is dimmed: the label
 * is the one place in the row that says when the game comes out, so it
 * keeps the row's own text colour and contrast.
 */
function NotOutYetControl({ label, note }: { label: string; note: string }) {
  const noteId = useId();
  return (
    <Tooltip label={note}>
      <button
        type="button"
        aria-disabled="true"
        aria-describedby={noteId}
        className="cursor-not-allowed text-left leading-snug [&>svg]:opacity-55"
      >
        <CalendarClock size={15} aria-hidden />
        {label}
        {/* Hidden, so it is not read as part of the name, but still the
            description it is referenced as. */}
        <span id={noteId} hidden>
          {note}
        </span>
      </button>
    </Tooltip>
  );
}
