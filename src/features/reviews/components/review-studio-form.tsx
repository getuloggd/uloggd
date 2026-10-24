"use client";

import { tabBarClass, tabClass, tabCountClass } from "@/components/ui/tabs";

import { SpoilerFlagField } from "@/components/shared/spoiler-flag-field";
import type { Visibility } from "@/features/privacy/visibility";
import { VisibilitySelect } from "@/components/shared/visibility-select";
import {
  formatRating,
  type RatingMode,
} from "@/features/reviews/review-rating";
import { Toggle } from "@/components/ui/toggle";

import * as Dialog from "@/components/ui/dialog";
import * as Select from "@/components/ui/select";
import { selectTriggerClass } from "@/components/ui/field";
import {
  BookOpen,
  CircleGauge,
  Gamepad2,
  Hash,
  Heart,
  LoaderCircle,
  Map as MapIcon,
  Plus,
  RotateCcw,
  Signal,
  Star,
  Target,
  ThumbsUp,
  Trophy,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";
import { StarRating } from "@/features/library/components/star-rating";
import { MarkdownEditor } from "@/components/shared/markdown/lazy-markdown-editor";
import { CompactField } from "@/components/shared/rich-text/compact-field";
import { EmojiInput } from "@/components/shared/rich-text/emoji-input";
import type { SaveRef } from "@/components/shared/rich-text/notices";
import { dialectLimit } from "@/shared/text/markdown/dialects";
import type { JourneyOption } from "@/features/journal/components/journey-calendar";
import {
  CommunityScopeSelect,
  type CommunityScope,
} from "@/components/shared/community-scope-select";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { useLocalToday } from "@/shared/hooks/use-local-today";
import { useComposerDraft } from "@/features/drafts/components/use-composer-draft";
import { SaveDraftButton } from "@/features/drafts/components/save-draft-button";
import type { ComposerDraft } from "@/features/drafts/drafts";

// The scale a review was given in, which the whole site reads the same way.
export type ReviewRatingMode = RatingMode;
export type ReviewAspect = {
  id: string;
  label: string;
  rating: number;
  note: string;
  custom?: boolean;
};
type ReviewSection = "review" | "aspects" | "details";

export type ReviewFormInitial = {
  rating: number | null;
  ratingMode: ReviewRatingMode;
  recommended: boolean | null;
  content: string;
  spoilers: boolean;
  visibility: Visibility;
  title: string;
  mastered: boolean;
  replay: boolean;
  startedOn: string;
  finishedOn: string;
  platform: string;
  aspects: ReviewAspect[];
  journeyId?: string | null;
  commentsScope?: CommunityScope;
};

/**
 * What a review is, on the way to /api/v1/reviews.
 *
 * These were the definer function's argument names while the form called it
 * directly. They are the route's field names now, which are the ones the
 * reference documents, so the form and the API say the same words.
 */
export type ReviewFields = {
  rating: number | null;
  content: string;
  contains_spoilers: boolean;
  visibility: Visibility;
  title: string;
  rating_mode: ReviewRatingMode;
  recommended: boolean | null;
  mastered: boolean;
  replay: boolean;
  started_on: string | null;
  finished_on: string | null;
  platform: string;
  journey_id: string | null;
  aspects: Array<{
    label: string;
    rating: number;
    note: string | null;
    custom: boolean;
  }>;
};

/**
 * Where the text of a review not yet sent waits in this browser: per account
 * and game, so another account signed in here ("Mudar de conta") never
 * opens on somebody else's words.
 */
export function reviewDraftKey(profileId: string, gameId: number) {
  return `uloggd:review-draft:${profileId}:${gameId}`;
}

/** The key before it named the account, read once and moved. */
export function legacyReviewDraftKey(gameId: number) {
  return `uloggd:review-draft:${gameId}`;
}

export function ReviewStudioForm({
  lang,
  platforms,
  journeyOptions = [],
  initial,
  draftKey,
  legacyDraftKey,
  draftGame,
  draft,
  submitLabel,
  busyLabel,
  successLabel,
  onPerform,
}: {
  lang: UiLang;
  platforms: string[];
  journeyOptions?: JourneyOption[];
  initial?: ReviewFormInitial;
  draftKey?: string;
  /**
   * Where the same draft was kept before `draftKey` named the account: the
   * first account to open the composer takes it over, once, rather than
   * the text being lost.
   */
  legacyDraftKey?: string;
  /**
   * The game a new review is about. Given only where a review is being
   * written for the first time: editing a published one has nothing to keep
   * as a draft.
   */
  draftGame?: { id: number; slug: string };
  /** The draft being picked up again, if this composer opened from one. */
  draft?: ComposerDraft<ReviewFormInitial> | null;
  submitLabel: string;
  busyLabel: string;
  successLabel: string;
  onPerform: (
    fields: ReviewFields,
    commentsScope: CommunityScope,
  ) => Promise<boolean>;
}) {
  const t = uiText(lang);
  const today = useLocalToday();
  const [reviewSection, setReviewSection] = useState<ReviewSection>("review");
  const [rating, setRating] = useState<number | null>(initial?.rating ?? null);
  const [ratingMode, setRatingMode] = useState<ReviewRatingMode>(
    initial?.ratingMode ?? "stars_5",
  );
  const [recommended, setRecommended] = useState<boolean | null>(
    initial?.recommended ?? null,
  );
  const [pending, setPending] = useState(false);
  const [content, setContent] = useState(initial?.content ?? "");
  const [spoilers, setSpoilers] = useState(initial?.spoilers ?? false);
  const [commentsScope, setCommentsScope] = useState<CommunityScope>(
    initial?.commentsScope ?? "EVERYONE",
  );
  const [visibility, setVisibility] = useState<Visibility>(
    initial?.visibility ?? "PUBLIC",
  );
  const [title, setTitle] = useState(initial?.title ?? "");
  const [mastered, setMastered] = useState(initial?.mastered ?? false);
  const [replay, setReplay] = useState(initial?.replay ?? false);
  const [startedOn, setStartedOn] = useState(initial?.startedOn ?? "");
  const [finishedOn, setFinishedOn] = useState(initial?.finishedOn ?? "");
  const [platform, setPlatform] = useState(initial?.platform ?? "");
  const [journeyId, setJourneyId] = useState<string | null>(
    initial?.journeyId ?? null,
  );
  const [aspects, setAspects] = useState<ReviewAspect[]>(
    initial?.aspects ?? [],
  );
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const titleId = useId();
  // Each aspect's note puts its editor's checked save here, by the aspect's
  // id: the review is sent from this form's state, not from `FormData`.
  const noteSaves = useRef(new Map<string, SaveRef>());
  const drafts = useComposerDraft<ReviewFormInitial>({
    kind: "review",
    game: draftGame ?? { id: 0, slug: "" },
    initial: draft,
  });

  /** Everything on screen, in the shape the form opens from. */
  function snapshot(): ReviewFormInitial {
    return {
      rating,
      ratingMode,
      recommended,
      content,
      spoilers,
      visibility,
      title,
      mastered,
      replay,
      startedOn,
      finishedOn,
      platform,
      aspects,
      journeyId,
      commentsScope,
    };
  }

  useEffect(() => {
    if (!draftKey || initial?.content) return;
    const frame = requestAnimationFrame(() => {
      let kept = localStorage.getItem(draftKey);
      if (kept === null && legacyDraftKey) {
        kept = localStorage.getItem(legacyDraftKey);
        localStorage.removeItem(legacyDraftKey);
        if (kept !== null) localStorage.setItem(draftKey, kept);
      }
      setContent(kept ?? "");
    });
    return () => cancelAnimationFrame(frame);
  }, [draftKey, legacyDraftKey, initial?.content]);

  const reviewHasSubstance =
    content.trim().length > 0 ||
    aspects.some(({ label }) => label.trim()) ||
    (ratingMode === "recommend" ? recommended !== null : rating !== null);

  async function submit() {
    if (pending) return;
    if (startedOn && finishedOn && finishedOn < startedOn) {
      setError(
        tri(
          lang,
          "A data de término não pode vir antes do início.",
          "The finish date cannot be before the start date.",
          "La fecha de fin no puede ser anterior a la de inicio.",
        ),
      );
      setReviewSection("details");
      return;
    }
    // Each note as its editor saves it (the text as typed while it is still
    // a textarea). One it cannot save as it looks says so under itself, so
    // nothing is sent and its tab is shown.
    const rated = aspects.filter(({ label }) => label.trim());
    const notes: string[] = [];
    for (const aspect of rated) {
      const save = noteSaves.current.get(aspect.id)?.current;
      const result = save ? save() : { ok: true, text: aspect.note };
      if (!result.ok) {
        setReviewSection("aspects");
        return;
      }
      notes.push(result.text);
    }
    setPending(true);
    setError(null);
    setSuccess(null);
    const saved = await onPerform(
      {
        rating,
        content,
        contains_spoilers: spoilers,
        visibility,
        title,
        rating_mode: ratingMode,
        recommended: ratingMode === "recommend" ? recommended : null,
        mastered,
        replay,
        started_on: startedOn || null,
        finished_on: finishedOn || null,
        platform,
        journey_id: journeyId,
        aspects: rated.map(({ label, rating, custom }, index) => ({
          label: label.trim(),
          rating,
          note: notes[index].trim() || null,
          custom: Boolean(custom),
        })),
      },
      commentsScope,
    );
    if (saved) {
      setSuccess(successLabel);
      if (draftKey) localStorage.removeItem(draftKey);
      void drafts.clear();
    } else {
      setError(
        tri(
          lang,
          "Não foi possível salvar. Confira os campos e tente novamente.",
          "Could not save. Check the fields and try again.",
          "No se pudo guardar. Revisa los campos e inténtalo de nuevo.",
        ),
      );
    }
    setPending(false);
  }

  return (
    <form
      className="social-editor-form"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <nav
        className={tabBarClass({
          className:
            "z-3 flex-none bg-(--overlay-panel-sticky) px-4 backdrop-blur-md max-sm:order-0 max-sm:px-2 max-sm:pt-1 max-sm:pb-2.5",
        })}
        role="tablist"
        aria-label={tri(
          lang,
          "Partes da avaliação",
          "Review sections",
          "Partes de la reseña",
        )}
      >
        {(
          [
            ["review", BookOpen, tri(lang, "Avaliação", "Review", "Reseña")],
            [
              "aspects",
              CircleGauge,
              tri(lang, "Aspectos", "Aspects", "Aspectos"),
            ],
            ["details", Gamepad2, tri(lang, "Detalhes", "Details", "Detalles")],
          ] as const
        ).map(([section, Icon, label]) => (
          <button
            key={section}
            type="button"
            role="tab"
            id={`review-tab-${section}`}
            aria-controls={`review-panel-${section}`}
            aria-selected={reviewSection === section}
            className={tabClass({
              className:
                "max-sm:min-h-11.5 max-sm:min-w-0 max-sm:flex-1 max-sm:basis-0 max-sm:px-2 max-sm:[&>span]:min-w-0 max-sm:[&>span]:truncate max-sm:[&>span]:text-11",
            })}
            data-ui
            data-active={reviewSection === section || undefined}
            onClick={() => setReviewSection(section)}
          >
            <Icon size={15} />
            <span>{label}</span>
            {section === "aspects" && aspects.length > 0 && (
              <small className={tabCountClass()}>{aspects.length}</small>
            )}
          </button>
        ))}
      </nav>

      {reviewSection === "review" && (
        <div
          className="review-editor-section"
          id="review-panel-review"
          role="tabpanel"
          aria-labelledby="review-tab-review"
          data-section="review"
        >
          <section className="review-score-stage">
            <header>
              <div>
                <h3>
                  {tri(
                    lang,
                    "Como você quer avaliar?",
                    "How do you want to rate it?",
                    "¿Cómo quieres valorarlo?",
                  )}
                </h3>
              </div>
              {rating !== null && ratingMode !== "recommend" && (
                <button type="button" onClick={() => setRating(null)}>
                  <RotateCcw size={13} /> {t.clear}
                </button>
              )}
            </header>
            <RatingModeSelect
              value={ratingMode}
              onChange={(next) => {
                setRatingMode(next);
                setRating(null);
                setRecommended(null);
              }}
              lang={lang}
            />
            <RatingInput
              mode={ratingMode}
              value={rating}
              recommended={recommended}
              onChange={setRating}
              onRecommend={setRecommended}
              lang={lang}
            />
            <div
              className="review-verdict-line"
              data-empty={
                (rating === null && recommended === null) || undefined
              }
            >
              <strong>
                {ratingMode === "recommend"
                  ? recommended === null
                    ? tri(
                        lang,
                        "Escolha uma opção",
                        "Choose an option",
                        "Elige una opción",
                      )
                    : recommended
                      ? t.recommended
                      : t.notRecommended
                  : rating === null
                    ? tri(lang, "Sem nota", "Not rated", "Sin nota")
                    : formatRating(rating, ratingMode, lang)}
              </strong>
              <span>
                {ratingMode === "recommend"
                  ? tri(
                      lang,
                      "Uma recomendação direta para outros jogadores.",
                      "A direct recommendation for other players.",
                      "Una recomendación directa para otros jugadores.",
                    )
                  : rating === null
                    ? tri(
                        lang,
                        "Sua avaliação começa vazia e a nota é opcional.",
                        "Your review starts empty and rating is optional.",
                        "Tu reseña empieza vacía y la nota es opcional.",
                      )
                    : ratingLabel(rating, lang)}
              </span>
            </div>
          </section>

          {/* Named by its label beside it, not around it: a wrapping label
              would read the emoji button's name into the title's. */}
          <div className="review-title-field grid min-w-0 gap-1.75">
            <span className="flex items-center justify-between gap-2">
              <label htmlFor={titleId} className="text-11 font-[550] text-dim">
                {tri(lang, "Título", "Title", "Encabezado")}
              </label>
              <small
                id={`${titleId}-count`}
                className="text-10 text-muted tabular-nums"
              >
                {title.length}/80
              </small>
            </span>
            <EmojiInput
              id={titleId}
              lang={lang}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={80}
              aria-describedby={`${titleId}-count`}
              placeholder={tri(
                lang,
                "Dê um título à sua experiência (opcional)",
                "Give your experience a title (optional)",
                "Ponle un título a tu experiencia (opcional)",
              )}
            />
          </div>
          <div className="review-writing-field">
            <header>
              <b>
                {tri(lang, "Sua avaliação", "Your review", "Tu valoración")}
              </b>
              <small>
                {tri(
                  lang,
                  "Markdown básico · menções e spoilers",
                  "Basic Markdown · mentions and spoilers",
                  "Markdown básico · menciones y spoilers",
                )}
              </small>
            </header>
            <MarkdownEditor
              name="content"
              maxLength={5000}
              value={content}
              onChange={(nextContent) => {
                setContent(nextContent);
                if (draftKey) localStorage.setItem(draftKey, nextContent);
              }}
              variant="review"
              lang={lang}
              placeholder={tri(
                lang,
                "O que funcionou? O que não funcionou? O que ficou com você?",
                "What worked? What didn't? What stayed with you?",
                "¿Qué funcionó? ¿Qué no? ¿Qué se te quedó?",
              )}
            />
          </div>
        </div>
      )}

      {/* Kept while another tab shows, hidden, so every note's editor is
          there to give its checked save when the review is sent. */}
      <AspectEditor
        hidden={reviewSection !== "aspects"}
        aspects={aspects}
        onChange={setAspects}
        saves={noteSaves}
        lang={lang}
      />

      {reviewSection === "details" && (
        <div
          className="review-editor-section review-details-section"
          id="review-panel-details"
          role="tabpanel"
          aria-labelledby="review-tab-details"
          data-section="details"
        >
          <div className="review-achievement-toggles">
            <Toggle
              pressed={mastered}
              onPressedChange={setMastered}
              className={achievementToggleClass}
            >
              <Trophy size={18} />
              <span className="grid gap-0.75">
                <strong className={achievementNameClass}>
                  {tri(lang, "Dominei", "Mastered", "Dominé")}
                </strong>
                <small className={achievementNoteClass}>
                  {tri(
                    lang,
                    "Completei tudo que importava para mim",
                    "Completed everything that mattered to me",
                    "Completé todo lo que me importaba",
                  )}
                </small>
              </span>
            </Toggle>
            <Toggle
              pressed={replay}
              onPressedChange={setReplay}
              className={achievementToggleClass}
            >
              <RotateCcw size={18} />
              <span className="grid gap-0.75">
                <strong className={achievementNameClass}>{t.replay}</strong>
                <small className={achievementNoteClass}>
                  {tri(
                    lang,
                    "Esta não foi minha primeira jornada",
                    "This was not my first journey",
                    "Este no fue mi primer recorrido",
                  )}
                </small>
              </span>
            </Toggle>
          </div>
          <label>
            <span>
              {tri(
                lang,
                "Plataforma jogada",
                "Platform played",
                "Plataforma jugada",
              )}
            </span>
            <PlatformSelect
              value={platform}
              onChange={setPlatform}
              platforms={platforms}
              lang={lang}
            />
          </label>
          {journeyOptions.length > 0 && (
            <label>
              <span>
                {tri(
                  lang,
                  "Jornada ligada",
                  "Linked journey",
                  "Recorrido vinculado",
                )}
              </span>
              <JourneySelect
                value={journeyId}
                onChange={setJourneyId}
                options={journeyOptions}
                lang={lang}
              />
            </label>
          )}
          <div className="social-form-row review-date-fields">
            <label>
              <span>{tri(lang, "Comecei em", "Started on", "Empecé el")}</span>
              <input
                type="date"
                value={startedOn}
                max={today || undefined}
                onChange={(event) => setStartedOn(event.target.value)}
              />
            </label>
            <label>
              <span>
                {tri(lang, "Terminei em", "Finished on", "Terminé el")}
              </span>
              <input
                type="date"
                value={finishedOn}
                min={startedOn || undefined}
                max={today || undefined}
                onChange={(event) => setFinishedOn(event.target.value)}
              />
            </label>
          </div>
          <div className="review-publishing-options">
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
              kind="review"
              checked={spoilers}
              onCheckedChange={setSpoilers}
              className="col-span-full"
            />
          </div>
        </div>
      )}

      {error && (
        <p className="social-form-error" role="alert">
          {error}
        </p>
      )}
      {success && (
        <p className="social-form-success" role="status">
          {success}
        </p>
      )}
      <footer className="review-action-bar">
        <span className="review-action-status" aria-live="polite">
          {success || ""}
        </span>
        {draftGame && !success && (
          <SaveDraftButton
            lang={lang}
            state={drafts.state}
            disabled={pending}
            onSave={() =>
              void drafts.save(
                title.trim() || content.trim().slice(0, 80),
                snapshot(),
              )
            }
          />
        )}
        <Dialog.Close type="button" disabled={pending}>
          {t.cancel}
        </Dialog.Close>
        <button
          type="submit"
          aria-busy={pending}
          data-loading={pending || undefined}
          disabled={pending || !reviewHasSubstance}
        >
          {pending && <LoaderCircle className="spin" size={15} aria-hidden />}
          {pending ? busyLabel : submitLabel}
        </button>
      </footer>
    </form>
  );
}

/**
 * The two achievements (mastered, replay) as cards on the shared Toggle: the
 * mark, a name and a line under it, pressed in the achievement's gold. The
 * pressed edge is the whole gold, 3:1 on the panel in every theme; the 30%
 * of it the composer's sheet drew was not, and that sheet also beat the
 * Toggle's own hover, so the cards had none.
 */
const achievementToggleClass =
  "group grid min-h-15.5 grid-cols-[34px_minmax(0,1fr)] items-center gap-2.25 rounded-9 bg-panel px-3 py-2.5 text-left data-pressed:border-gold data-pressed:bg-gold/8 data-pressed:text-gold";
const achievementNameClass = "text-11 text-dim group-data-pressed:text-fg";
const achievementNoteClass = "text-10 leading-[1.4] text-muted";

function ratingLabel(rating: number, lang: UiLang) {
  if (rating >= 90)
    return tri(lang, "Excepcional", "Exceptional", "Excepcional");
  if (rating >= 80) return tri(lang, "Ótimo", "Great", "Genial");
  if (rating >= 70) return tri(lang, "Muito bom", "Very good", "Muy bueno");
  if (rating >= 60) return tri(lang, "Bom", "Good", "Bueno");
  if (rating >= 40) return tri(lang, "Regular", "Mixed", "Regular");
  return tri(
    lang,
    "Não funcionou para mim",
    "Not for me",
    "No funcionó para mí",
  );
}

// Each way to rate has its own mark, in the list and in the trigger: they
// all wore the same gauge, which said nothing about any of them.
const ratingModes: Array<{
  value: ReviewRatingMode;
  icon: LucideIcon;
  label: (lang: UiLang) => string;
}> = [
  {
    value: "stars_5",
    icon: Star,
    label: (lang) =>
      tri(
        lang,
        "Estrelas · 0,5 a 5",
        "Stars · 0.5 to 5",
        "Estrellas · 0,5 a 5",
      ),
  },
  {
    value: "level_5",
    icon: Signal,
    label: (lang) =>
      tri(lang, "Níveis · 1 a 5", "Levels · 1 to 5", "Niveles · 1 a 5"),
  },
  {
    value: "score_10",
    icon: Hash,
    label: (lang) =>
      tri(lang, "Pontos · 0 a 10", "Score · 0 to 10", "Puntos · 0 a 10"),
  },
  {
    value: "score_100",
    icon: Target,
    label: (lang) =>
      tri(
        lang,
        "Precisão · 0 a 100",
        "Precision · 0 to 100",
        "Precisión · 0 a 100",
      ),
  },
  {
    value: "recommend",
    icon: ThumbsUp,
    label: (lang) =>
      tri(
        lang,
        "Recomendo / não recomendo",
        "Recommend / don't recommend",
        "Lo recomiendo / no lo recomiendo",
      ),
  },
];

function RatingModeSelect({
  value,
  onChange,
  lang,
}: {
  value: ReviewRatingMode;
  onChange: (value: ReviewRatingMode) => void;
  lang: UiLang;
}) {
  return (
    <Select.Root
      value={value}
      onValueChange={(next) => onChange(next as ReviewRatingMode)}
    >
      <Select.Trigger
        className={selectTriggerClass({ className: "w-full" })}
        aria-label={tri(
          lang,
          "Forma de avaliar",
          "Rating method",
          "Forma de valorar",
        )}
        data-ui
      >
        <Select.ValueIcon />
        <Select.Value />
        <Select.Icon />
      </Select.Trigger>
      <Select.Portal>
        <Select.Content>
          <Select.Viewport>
            {ratingModes.map((mode) => (
              <Select.Option
                key={mode.value}
                value={mode.value}
                label={mode.label(lang)}
                icon={<mode.icon size={14} aria-hidden />}
              />
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}

/** The platforms come from the game: no mark per row, the field's own in the trigger. */
function PlatformSelect({
  value,
  onChange,
  platforms,
  lang,
}: {
  value: string;
  onChange: (value: string) => void;
  platforms: string[];
  lang: UiLang;
}) {
  const options = Array.from(new Set(platforms.filter(Boolean)));
  return (
    <Select.Root value={value || undefined} onValueChange={onChange}>
      <Select.Trigger
        className={selectTriggerClass({
          className: "editor-select-trigger w-full justify-between",
        })}
        data-ui
      >
        <Gamepad2 size={14} aria-hidden />
        <Select.Value
          placeholder={tri(
            lang,
            "Selecione uma plataforma",
            "Select a platform",
            "Selecciona una plataforma",
          )}
        />
        <Select.Icon />
      </Select.Trigger>
      <Select.Portal>
        <Select.Content className="max-h-[min(60dvh,280px)]">
          <Select.Viewport>
            {options.map((option) => (
              <Select.Option key={option} value={option} label={option} />
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}

/** The journeys are the reader's own: no mark per row, the field's in the trigger. */
function JourneySelect({
  value,
  onChange,
  options,
  lang,
}: {
  value: string | null;
  onChange: (value: string | null) => void;
  options: JourneyOption[];
  lang: UiLang;
}) {
  return (
    <Select.Root
      value={value ?? "none"}
      onValueChange={(next) => onChange(next === "none" ? null : next)}
    >
      <Select.Trigger
        className={selectTriggerClass({
          className: "editor-select-trigger w-full justify-between",
        })}
        data-ui
      >
        <MapIcon size={14} aria-hidden />
        <Select.Value />
        <Select.Icon />
      </Select.Trigger>
      <Select.Portal>
        <Select.Content>
          <Select.Viewport>
            <Select.Option
              value="none"
              label={tri(lang, "Nenhuma", "None", "Ninguna")}
            />
            {options.map((option) => (
              <Select.Option
                key={option.id}
                value={option.id}
                label={option.title}
              />
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}

function RatingInput({
  mode,
  value,
  recommended,
  onChange,
  onRecommend,
  lang,
}: {
  mode: ReviewRatingMode;
  value: number | null;
  recommended: boolean | null;
  onChange: (value: number | null) => void;
  onRecommend: (value: boolean) => void;
  lang: UiLang;
}) {
  if (mode === "stars_5")
    return <StarRating value={value} onChange={onChange} lang={lang} />;
  if (mode === "recommend") {
    return (
      <div className="review-recommend-control">
        <button
          type="button"
          aria-pressed={recommended === true}
          onClick={() => {
            onRecommend(true);
            onChange(100);
          }}
        >
          <Heart size={17} />{" "}
          {tri(lang, "Recomendo", "Recommend", "Lo recomiendo")}
        </button>
        <button
          type="button"
          aria-pressed={recommended === false}
          onClick={() => {
            onRecommend(false);
            onChange(0);
          }}
        >
          <X size={17} />{" "}
          {tri(lang, "Não recomendo", "Don't recommend", "No lo recomiendo")}
        </button>
      </div>
    );
  }
  const step = mode === "score_100" ? 1 : mode === "score_10" ? 10 : 20;
  const max = mode === "score_100" ? 100 : mode === "score_10" ? 10 : 5;
  const display =
    value === null
      ? "-"
      : mode === "score_100"
        ? value
        : mode === "score_10"
          ? value / 10
          : Math.round(value / 20);
  return (
    <div className="review-range-control">
      <output>
        {display}
        <small>/{max}</small>
      </output>
      <input
        type="range"
        min={mode === "level_5" ? 20 : 0}
        max={100}
        step={step}
        value={value ?? (mode === "level_5" ? 20 : 0)}
        onChange={(event) => onChange(Number(event.target.value))}
        aria-label={tri(lang, "Nota", "Rating", "Nota")}
      />
      <div>
        <span>{mode === "level_5" ? "1" : "0"}</span>
        <span>{max}</span>
      </div>
    </div>
  );
}

const aspectPresets: Record<UiLang, string[]> = {
  "pt-BR": [
    "Gameplay",
    "Narrativa",
    "Visual",
    "Áudio",
    "Performance",
    "Conteúdo",
  ],
  en: ["Gameplay", "Narrative", "Visuals", "Audio", "Performance", "Content"],
  es: [
    "Jugabilidad",
    "Narrativa",
    "Visuales",
    "Audio",
    "Rendimiento",
    "Contenido",
  ],
};

/** A note's limit, as `create_review` counts it (held to it in dialects.test). */
const ASPECT_NOTE_MAX = dialectLimit("caption", "aspect") ?? undefined;

function AspectEditor({
  hidden,
  aspects,
  onChange,
  saves,
  lang,
}: {
  hidden: boolean;
  aspects: ReviewAspect[];
  onChange: Dispatch<SetStateAction<ReviewAspect[]>>;
  saves: RefObject<Map<string, SaveRef>>;
  lang: UiLang;
}) {
  const available = aspectPresets[lang].filter(
    (label) => !aspects.some((aspect) => aspect.label === label),
  );
  const customCount = aspects.filter((aspect) => aspect.custom).length;
  function add(label: string, custom = false) {
    if (aspects.length >= 8) return;
    onChange([
      ...aspects,
      { id: crypto.randomUUID(), label, rating: 50, note: "", custom },
    ]);
  }
  // From the list as it is when React applies it: a send that saves several
  // notes at once hands each its checked text in turn.
  function update(id: string, patch: Partial<ReviewAspect>) {
    onChange((current) =>
      current.map((aspect) =>
        aspect.id === id ? { ...aspect, ...patch } : aspect,
      ),
    );
  }
  return (
    <div
      className="review-editor-section review-aspects-section"
      id="review-panel-aspects"
      role="tabpanel"
      aria-labelledby="review-tab-aspects"
      data-section="aspects"
      hidden={hidden}
    >
      <header>
        <div>
          <small>
            {tri(
              lang,
              "LEITURA EM CAMADAS",
              "LAYERED VERDICT",
              "LECTURA POR CAPAS",
            )}
          </small>
          <h3>
            {tri(
              lang,
              "O que definiu sua experiência?",
              "What defined your experience?",
              "¿Qué definió tu experiencia?",
            )}
          </h3>
          <p>
            {tri(
              lang,
              "Avalie só o que importa. Os aspectos não alteram sua nota geral.",
              "Rate only what matters. Aspects do not change your overall score.",
              "Valora solo lo que importa. Los aspectos no cambian tu nota general.",
            )}
          </p>
        </div>
        <span>{aspects.length}/8</span>
      </header>
      {aspects.length < 8 && (
        <div className="review-aspect-presets">
          {available.map((label) => (
            <button type="button" key={label} onClick={() => add(label)}>
              <Plus size={13} /> {label}
            </button>
          ))}
          {customCount < 5 && (
            <button
              type="button"
              data-custom
              onClick={() =>
                add(
                  tri(
                    lang,
                    "Novo aspecto",
                    "Custom aspect",
                    "Aspecto personalizado",
                  ),
                  true,
                )
              }
            >
              <Plus size={13} />{" "}
              {tri(
                lang,
                "Aspecto personalizado",
                "Custom aspect",
                "Aspecto personalizado",
              )}
              <small>{customCount}/5</small>
            </button>
          )}
        </div>
      )}
      {aspects.length === 0 ? (
        <div className="review-aspects-empty">
          <CircleGauge size={21} />
          <strong>
            {tri(
              lang,
              "Nenhum aspecto adicionado",
              "No aspects added",
              "Ningún aspecto añadido",
            )}
          </strong>
          <p>
            {tri(
              lang,
              "Escolha uma categoria acima para detalhar seu julgamento.",
              "Choose a category above to detail your verdict.",
              "Elige una categoría arriba para detallar tu valoración.",
            )}
          </p>
        </div>
      ) : (
        <div className="review-aspect-list">
          {aspects.map((aspect) => (
            <article key={aspect.id}>
              <header>
                <input
                  value={aspect.label}
                  onChange={(event) =>
                    update(aspect.id, {
                      label: event.target.value.slice(0, 32),
                    })
                  }
                  aria-label={tri(
                    lang,
                    "Nome do aspecto",
                    "Aspect name",
                    "Nombre del aspecto",
                  )}
                />
                <output>{aspect.rating}</output>
                <button
                  type="button"
                  onClick={() =>
                    onChange(aspects.filter((item) => item.id !== aspect.id))
                  }
                  aria-label={tri(
                    lang,
                    `Remover ${aspect.label}`,
                    `Remove ${aspect.label}`,
                    `Quitar ${aspect.label}`,
                  )}
                >
                  <X size={15} />
                </button>
              </header>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={aspect.rating}
                onChange={(event) =>
                  update(aspect.id, { rating: Number(event.target.value) })
                }
                aria-label={tri(
                  lang,
                  `Nota de ${aspect.label}`,
                  `${aspect.label} rating`,
                  `Nota de ${aspect.label}`,
                )}
              />
              <AspectNote
                aspect={aspect}
                saves={saves}
                lang={lang}
                onChange={(note) => update(aspect.id, { note })}
              />
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * An aspect's note: a caption (bold, italic, mentions) of up to 240
 * characters, named after its aspect by a hidden label, as the card shows
 * the aspect's name above it. Its editor's checked save goes in `saves`
 * under the aspect's id for as long as the note is on the page.
 */
function AspectNote({
  aspect,
  saves,
  lang,
  onChange,
}: {
  aspect: ReviewAspect;
  saves: RefObject<Map<string, SaveRef>>;
  lang: UiLang;
  onChange: (note: string) => void;
}) {
  const id = useId();
  const save = useRef<SaveRef["current"]>(null);
  useEffect(() => {
    const kept = saves.current;
    kept.set(aspect.id, save);
    return () => {
      kept.delete(aspect.id);
    };
  }, [saves, aspect.id]);
  const name =
    aspect.label.trim() ||
    tri(lang, "este aspecto", "this aspect", "este aspecto");
  return (
    <>
      <span id={`${id}-name`} hidden>
        {tri(
          lang,
          `Observação sobre ${name}`,
          `Note on ${name}`,
          `Observación sobre ${name}`,
        )}
      </span>
      <CompactField
        id={id}
        dialect="caption"
        maxLength={ASPECT_NOTE_MAX}
        lang={lang}
        rows={2}
        value={aspect.note}
        labelledBy={`${id}-name`}
        saveRef={save}
        onChange={onChange}
        placeholder={tri(
          lang,
          "Uma observação curta sobre este aspecto (opcional)",
          "A short note about this aspect (optional)",
          "Una nota corta sobre este aspecto (opcional)",
        )}
      />
    </>
  );
}
