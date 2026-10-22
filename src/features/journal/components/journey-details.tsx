"use client";

import * as Dialog from "@/components/ui/dialog";
import { dialogBackdropClass } from "@/components/ui/dialog-skin";
import { EditorDialogHeader } from "@/components/shared/editor-dialog";
import { editorDialogClass } from "@/components/shared/editor-dialog-class";
import * as Select from "@/components/ui/select";
import { selectTriggerClass } from "@/components/ui/field";
import { Checkbox } from "@/components/ui/checkbox";
import {
  CalendarClock,
  Check,
  CircleCheck,
  CircleDashed,
  CircleX,
  Flag,
  Gamepad2,
  Gauge,
  LoaderCircle,
  MapPin,
  Monitor,
  Pause,
  Pencil,
  Play,
  Repeat,
  Star,
  Trophy,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ApiError, api, settle } from "@/shared/api/api-client";
import type { JourneyOverview } from "@/features/activity/content-types";
import {
  copyLabel,
  mediumLabel,
  ownershipLabel,
  storefrontLabel,
  type Copy,
} from "@/features/library/library-copies";
import {
  COPIES_CHANGED_EVENT,
  announceCopies,
} from "@/features/library/copies-event";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { calendarDate } from "@/shared/utils/dates";
import { cn } from "@/shared/utils/utils";
import { journeyStatusLabel } from "@/features/games/game-status";
import { UnsavedChangesGuard } from "@/components/ui/unsaved-changes";
import { DiscardChangesDialog } from "@/features/library/components/confirm-dialog";
import {
  finishedBeforeStarted,
  journeyDetailsBody,
  journeyDetailsChanged,
  type JourneyDetailsFields,
} from "@/features/journal/journey-details-patch";

type Status = "PLANNED" | "PLAYING" | "COMPLETED" | "DROPPED" | "ON_HOLD";

const STATUSES: Status[] = [
  "PLANNED",
  "PLAYING",
  "ON_HOLD",
  "COMPLETED",
  "DROPPED",
];

/** The run's own vocabulary, which lives beside the library's. */
function statusLabel(status: Status, lang: UiLang) {
  return journeyStatusLabel(status, lang);
}

/** The mark of each state of a run, in its select. */
const STATUS_ICONS: Record<Status, LucideIcon> = {
  PLANNED: CalendarClock,
  PLAYING: Gamepad2,
  ON_HOLD: Pause,
  COMPLETED: CircleCheck,
  DROPPED: CircleX,
};

/**
 * One fact about the run, a chip on the raised step under the byline: a
 * chip rather than a definition list, because most runs carry one or two of
 * these and a table of mostly empty rows reads as a form somebody failed to
 * fill in. Over the game's art on the raised step at 88%, so a busy picture
 * behind the hero never shows through its words.
 */
const factClass =
  "inline-flex min-h-6.5 max-w-full min-w-0 items-center gap-1.5 rounded-full border border-control bg-raised/88 px-2.25 text-11 font-[550] text-dim [&>svg]:flex-none [&>svg]:text-muted";

/** The review and the owner's "Editar", which take the pointer. */
const factLinkClass =
  "no-underline transition-colors duration-(--motion-quick) hover:border-brand hover:bg-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright";

/** The dialog's fields as the run has them now, empty where it says nothing. */
function fieldsOf(overview: JourneyOverview | null): JourneyDetailsFields {
  return {
    status: overview?.status ?? "",
    startedOn: overview?.started_on ?? "",
    finishedOn: overview?.finished_on ?? "",
    difficulty: overview?.difficulty ?? "",
    progress: overview?.progress ?? "",
    replay: Boolean(overview?.replay),
    mastered: Boolean(overview?.mastered),
  };
}

/**
 * The one select shape this file needs, so it is written once. The run's
 * states give each option its icon, shown in the trigger for the chosen one;
 * the copies and the platforms carry none.
 */
function Picker({
  value,
  onChange,
  placeholder,
  options,
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
  options: { value: string; label: string; icon?: LucideIcon }[];
}) {
  const chosen = options.find((option) => option.value === value);
  return (
    <Select.Root value={value} onValueChange={onChange}>
      <Select.Trigger
        className={selectTriggerClass({
          className: "editor-select-trigger w-full justify-between",
        })}
        data-ui
      >
        <Select.ValueIcon />
        <Select.Value>{chosen?.label ?? placeholder}</Select.Value>
        <Select.Icon />
      </Select.Trigger>
      <Select.Portal>
        <Select.Content>
          <Select.Viewport>
            {options.map((option) => (
              <Select.Option
                key={option.value}
                value={option.value}
                label={option.label}
                icon={option.icon && <option.icon size={14} aria-hidden />}
              />
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}

/**
 * What kind of run this was, beside the sessions that make it up.
 *
 * A journey has always been a name over a list of sessions. These are the
 * facts that make it a playthrough: where it got to, what it was played on,
 * whether it was a replay, and the review that came out of it. Every one of
 * them is optional, and a run with none of them filled in is the ordinary
 * case rather than an unfinished form.
 */
export function JourneyDetails({
  journeyId,
  overview,
  copies,
  platforms,
  game,
  isOwner,
  lang,
}: {
  journeyId: string;
  overview: JourneyOverview | null;
  copies: Copy[];
  platforms: { id: number; name: string }[];
  game: { id: number; slug: string };
  isOwner: boolean;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [, setRefreshTick] = useState(0);
  const [refreshPending, setRefreshPending] = useState(false);
  const refreshSource = useRef(overview);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState(() => fieldsOf(overview));
  const [known, setKnown] = useState(copies);
  // "" is unspecified, NEW is "add one", anything else is a copy's id. A run
  // with no copy is the honest state of most runs and stays reachable.
  const [chosen, setChosen] = useState(overview?.copy_id ?? "");
  const [platform, setPlatform] = useState("");
  const [askDiscard, setAskDiscard] = useState(false);
  const set = <K extends keyof JourneyDetailsFields>(
    key: K,
    value: JourneyDetailsFields[K],
  ) => setFields((was) => ({ ...was, [key]: value }));
  // Unsaved: anything the form says that the run does not. Escape, the
  // backdrop and Cancel all ask before throwing it away.
  const dirty =
    open &&
    (journeyDetailsChanged(fieldsOf(overview), fields) ||
      chosen !== (overview?.copy_id ?? "") ||
      (chosen === "NEW" && platform !== ""));
  const datesWrong = finishedBeforeStarted(fields);
  const datesMessage = tri(
    lang,
    "O término não pode vir antes do começo.",
    "The finish cannot come before the start.",
    "El final no puede ir antes del comienzo.",
  );

  /**
   * Opens on what the run says now. The form is filled again on every open,
   * so a discarded edit does not come back, and neither does a value the
   * page has refreshed since.
   */
  function openEditor() {
    setFields(fieldsOf(overview));
    setChosen(overview?.copy_id ?? "");
    setPlatform("");
    setError(null);
    setOpen(true);
  }

  function requestClose() {
    if (pending) return;
    if (dirty) setAskDiscard(true);
    else setOpen(false);
  }

  useEffect(() => {
    if (!refreshPending) return;
    // A production refresh can receive new RSC data without committing the
    // router transition. An urgent render makes React retry that transition.
    const interval = window.setInterval(
      () => setRefreshTick((tick) => tick + 1),
      250,
    );
    const timeout = window.setTimeout(() => setRefreshPending(false), 5000);
    return () => {
      window.clearInterval(interval);
      window.clearTimeout(timeout);
    };
  }, [refreshPending]);

  useEffect(() => {
    if (refreshPending && overview !== refreshSource.current)
      setRefreshPending(false);
  }, [overview, refreshPending]);

  useEffect(() => {
    function heard(event: Event) {
      const detail = (event as CustomEvent<{ gameId: number; copies: Copy[] }>)
        .detail;
      if (detail.gameId === game.id) setKnown(detail.copies);
    }
    window.addEventListener(COPIES_CHANGED_EVENT, heard);
    return () => window.removeEventListener(COPIES_CHANGED_EVENT, heard);
  }, [game.id]);

  // The state itself is the hero's, beside the word "Jornada", where it is
  // read first. What stays here is what the run says about itself, the
  // dates it was declared to start and end on among it: the journey's period
  // is the span of its sessions, and these two say what was written.
  const facts: { icon: typeof Flag; text: string }[] = [];
  if (overview?.started_on)
    facts.push({
      icon: Play,
      text: tri(
        lang,
        `Começou em ${calendarDate(overview.started_on, lang)}`,
        `Started on ${calendarDate(overview.started_on, lang)}`,
        `Empezó el ${calendarDate(overview.started_on, lang)}`,
      ),
    });
  if (overview?.finished_on)
    facts.push({
      icon: Flag,
      text: tri(
        lang,
        `Terminou em ${calendarDate(overview.finished_on, lang)}`,
        `Finished on ${calendarDate(overview.finished_on, lang)}`,
        `Terminó el ${calendarDate(overview.finished_on, lang)}`,
      ),
    });
  // One chip for the copy, not one per field of it: "PS5 · Digital ·
  // PlayStation Store" is a thing, and three chips beside each other are a
  // form somebody filled in.
  if (overview?.copy_id)
    facts.push({
      icon: Monitor,
      text: copyLabel(
        {
          id: overview.copy_id,
          igdb_id: game.id,
          game_slug: game.slug,
          platform_id: overview.copy_platform_id,
          platform_name: overview.copy_platform_name,
          storefront: overview.copy_storefront,
          ownership: overview.copy_ownership,
          medium: overview.copy_medium,
          edition: overview.copy_edition,
          region: null,
          note: null,
          acquired_on: null,
        },
        lang,
      ),
    });
  if (overview?.difficulty)
    facts.push({ icon: Gauge, text: overview.difficulty });
  if (overview?.progress) facts.push({ icon: MapPin, text: overview.progress });
  if (overview?.replay)
    facts.push({
      icon: Repeat,
      text: t.replay,
    });
  if (overview?.mastered)
    facts.push({
      icon: Trophy,
      text: tri(lang, "Platinada", "Mastered", "Platinada"),
    });

  async function save() {
    if (pending) return;
    if (datesWrong) {
      setError(datesMessage);
      return;
    }
    setPending(true);
    setError(null);

    // The copy first, because the run points at one. Picking a platform for
    // a run it does not have a copy for makes one with the platform filled in
    // and nothing else, which is the smallest true thing somebody can say
    // about how they played. The API answers with the copy that already
    // matches rather than making a second identical row.
    let copyId: string | null =
      chosen && chosen !== "NEW" ? chosen : (overview?.copy_id ?? null);
    const clearCopy = chosen === "" && Boolean(overview?.copy_id);
    if (clearCopy) copyId = null;

    if (chosen === "NEW" && platform) {
      const named = platforms.find((one) => String(one.id) === platform);
      const { data, error: failure } = await settle(
        api.post<{ data: Copy }>("/library/copies", {
          igdb_id: game.id,
          game_slug: game.slug,
          platform_id: Number(platform),
          platform_name: named?.name ?? null,
        }),
      );
      if (failure || !data) {
        setPending(false);
        setError(
          tri(
            lang,
            "Não deu para salvar a plataforma.",
            "The platform could not be saved.",
            "No se pudo guardar la plataforma.",
          ),
        );
        return;
      }
      copyId = data.id;
      const next = known.some((one) => one.id === data.id)
        ? known.map((one) => (one.id === data.id ? data : one))
        : [...known, data];
      setKnown(next);
      announceCopies(game.id, next);
    }

    // An emptied box goes in `clear`, so a date, a state, a difficulty or
    // how far it got can come off a run again. The copy keeps its own
    // `clear_copy`, which the API has always had.
    const { error: failure } = await settle(
      api.patch<{ data: unknown }>(`/journal/journeys/${journeyId}`, {
        ...journeyDetailsBody(fieldsOf(overview), fields),
        ...(copyId ? { library_entry_id: copyId } : {}),
        ...(clearCopy ? { clear_copy: true } : {}),
      }),
    );
    setPending(false);
    if (failure) {
      setError(
        failure instanceof ApiError &&
          failure.message === "finished before started"
          ? datesMessage
          : tri(
              lang,
              "Não deu para salvar agora.",
              "That could not be saved right now.",
              "No se pudo guardar ahora.",
            ),
      );
      return;
    }
    setOpen(false);
    refreshSource.current = overview;
    setRefreshPending(true);
    router.refresh();
  }

  if (!facts.length && !overview?.review_public_id && !isOwner) return null;

  return (
    <div
      className="flex min-w-0 flex-wrap items-center gap-1.5"
      data-journey-facts
    >
      {facts.map(({ icon: Icon, text }) => (
        <span key={text} className={factClass}>
          <Icon size={12} aria-hidden />
          <span className="truncate">{text}</span>
        </span>
      ))}
      {overview?.review_public_id && (
        <Link
          className={cn(
            factClass,
            factLinkClass,
            "border-wishlist-border text-wishlist [&>svg]:text-wishlist",
          )}
          href={`/${lang}/review/${overview.review_public_id}`}
          data-ui
        >
          <Star size={12} aria-hidden />
          {tri(lang, "Avaliação", "Review", "Reseña")}
        </Link>
      )}
      {isOwner && (
        <>
          <button
            type="button"
            className={cn(
              factClass,
              factLinkClass,
              "cursor-pointer border-dashed bg-transparent text-muted",
            )}
            data-ui
            data-journey-fact="edit"
            onClick={openEditor}
          >
            <Pencil size={12} aria-hidden />
            {facts.length || overview?.status
              ? t.edit
              : tri(
                  lang,
                  "Detalhar a jornada",
                  "Describe the run",
                  "Detallar el recorrido",
                )}
          </button>
          <UnsavedChangesGuard dirty={dirty} lang={lang} />
          <Dialog.Root
            open={open}
            onOpenChange={(next) => {
              if (next) setOpen(true);
              else requestClose();
            }}
          >
            <Dialog.Portal>
              <Dialog.Overlay className={dialogBackdropClass()} />
              <Dialog.Content
                className={editorDialogClass({
                  size: "md",
                  className: "journey-details-dialog",
                })}
                aria-describedby={undefined}
              >
                <EditorDialogHeader
                  title={tri(
                    lang,
                    "Sobre esta jornada",
                    "About this run",
                    "Sobre este recorrido",
                  )}
                  note={tri(
                    lang,
                    "Tudo aqui é opcional.",
                    "Everything here is optional.",
                    "Todo aquí es opcional.",
                  )}
                  closeLabel={t.close}
                  disabled={pending}
                />
                <div className="social-editor-form">
                  <label>
                    <span>{tri(lang, "Situação", "State", "Situación")}</span>
                    {/* "Sem definir" is a choice, not only the placeholder:
                        it is how a state set by mistake comes off again. */}
                    <Picker
                      value={fields.status}
                      onChange={(next) => set("status", next as Status | "")}
                      placeholder={tri(
                        lang,
                        "Sem definir",
                        "Unset",
                        "Sin definir",
                      )}
                      options={[
                        {
                          value: "",
                          label: tri(
                            lang,
                            "Sem definir",
                            "Unset",
                            "Sin definir",
                          ),
                          icon: CircleDashed,
                        },
                        ...STATUSES.map((one) => ({
                          value: one,
                          label: statusLabel(one, lang),
                          icon: STATUS_ICONS[one],
                        })),
                      ]}
                    />
                  </label>
                  <label>
                    <span>{tri(lang, "Cópia", "Copy", "Copia")}</span>
                    <Picker
                      value={chosen}
                      onChange={setChosen}
                      placeholder={tri(
                        lang,
                        "Não especificada",
                        "Unspecified",
                        "Sin especificar",
                      )}
                      options={[
                        {
                          value: "",
                          label: tri(
                            lang,
                            "Não especificada",
                            "Unspecified",
                            "Sin especificar",
                          ),
                        },
                        ...known.map((copy) => ({
                          value: copy.id,
                          label: copyLabel(copy, lang),
                        })),
                        ...(platforms.length
                          ? [
                              {
                                value: "NEW",
                                label: tri(
                                  lang,
                                  "Adicionar nova cópia",
                                  "Add a new copy",
                                  "Añadir nueva copia",
                                ),
                              },
                            ]
                          : []),
                      ]}
                    />
                    {chosen && chosen !== "NEW" && (
                      <small>
                        {(() => {
                          const copy = known.find((one) => one.id === chosen);
                          if (!copy) return null;
                          return [
                            copy.medium ? mediumLabel(copy.medium, lang) : null,
                            copy.storefront
                              ? storefrontLabel(copy.storefront, lang)
                              : null,
                            copy.ownership
                              ? ownershipLabel(copy.ownership, lang)
                              : null,
                            copy.region,
                          ]
                            .filter(Boolean)
                            .join(" · ");
                        })()}
                      </small>
                    )}
                  </label>
                  {chosen === "NEW" && platforms.length > 0 && (
                    <label>
                      <span>{t.platform}</span>
                      <Picker
                        value={platform}
                        onChange={setPlatform}
                        placeholder={tri(
                          lang,
                          "Escolha uma",
                          "Pick one",
                          "Elige una",
                        )}
                        options={platforms.map((one) => ({
                          value: String(one.id),
                          label: one.name,
                        }))}
                      />
                      {/* The rest of what a copy can say lives with the
                          copies, on the game's page, so this dialog never
                          becomes a second place to edit them. */}
                      <small>
                        {tri(
                          lang,
                          "Mídia, loja e edição ficam em Suas cópias, na página do jogo.",
                          "Medium, storefront and edition live in Your copies, on the game's page.",
                          "Medio, tienda y edición están en Tus copias, en la página del juego.",
                        )}
                      </small>
                    </label>
                  )}
                  <div className="journey-details-dates">
                    <label>
                      <span>{tri(lang, "Começou", "Started", "Empezó")}</span>
                      <input
                        type="date"
                        value={fields.startedOn}
                        max={fields.finishedOn || undefined}
                        aria-invalid={datesWrong || undefined}
                        aria-describedby={
                          datesWrong ? `${journeyId}-dates` : undefined
                        }
                        onChange={(change) =>
                          set("startedOn", change.target.value)
                        }
                      />
                    </label>
                    <label>
                      <span>
                        {tri(lang, "Terminou", "Finished", "Terminó")}
                      </span>
                      <input
                        type="date"
                        value={fields.finishedOn}
                        min={fields.startedOn || undefined}
                        aria-invalid={datesWrong || undefined}
                        aria-describedby={
                          datesWrong ? `${journeyId}-dates` : undefined
                        }
                        onChange={(change) =>
                          set("finishedOn", change.target.value)
                        }
                      />
                    </label>
                  </div>
                  {datesWrong && (
                    <p
                      id={`${journeyId}-dates`}
                      className="play-bar-error"
                      role="alert"
                    >
                      {datesMessage}
                    </p>
                  )}
                  <label>
                    <span>
                      {tri(lang, "Dificuldade", "Difficulty", "Dificultad")}
                    </span>
                    <input
                      value={fields.difficulty}
                      maxLength={80}
                      onChange={(change) =>
                        set("difficulty", change.target.value)
                      }
                      placeholder={tri(
                        lang,
                        "Difícil, Nightmare, Nível 3",
                        "Hard, Nightmare, Level 3",
                        "Difícil, Nightmare, Nivel 3",
                      )}
                    />
                  </label>
                  <label>
                    <span>
                      {tri(lang, "Onde cheguei", "Progress", "Progreso")}
                    </span>
                    <input
                      value={fields.progress}
                      maxLength={160}
                      onChange={(change) =>
                        set("progress", change.target.value)
                      }
                      placeholder={tri(
                        lang,
                        "Créditos, capítulo 7, 80%",
                        "Credits, chapter 7, 80%",
                        "Créditos, capítulo 7, 80%",
                      )}
                    />
                  </label>
                  <label className="journey-details-check">
                    <Checkbox
                      checked={fields.replay}
                      onCheckedChange={(next) => set("replay", Boolean(next))}
                    />
                    <span>
                      <Repeat size={13} aria-hidden />
                      {tri(
                        lang,
                        "Já tinha jogado antes",
                        "I had played it before",
                        "Ya lo había jugado antes",
                      )}
                    </span>
                  </label>
                  <label className="journey-details-check">
                    <Checkbox
                      checked={fields.mastered}
                      onCheckedChange={(next) => set("mastered", Boolean(next))}
                    />
                    <span>
                      <Trophy size={13} aria-hidden />
                      {tri(
                        lang,
                        "Platinei nesta jornada",
                        "I mastered it in this run",
                        "La platiné en este recorrido",
                      )}
                    </span>
                  </label>
                  {error && !(datesWrong && error === datesMessage) && (
                    <p className="play-bar-error" role="alert">
                      {error}
                    </p>
                  )}
                  <footer className="play-close-actions">
                    <Dialog.Close type="button" disabled={pending}>
                      {t.cancel}
                    </Dialog.Close>
                    <button
                      type="button"
                      className="play-close-confirm"
                      onClick={() => void save()}
                      disabled={pending || datesWrong}
                    >
                      {pending ? (
                        <LoaderCircle size={14} className="spin" aria-hidden />
                      ) : (
                        <Check size={14} aria-hidden />
                      )}
                      {t.save}
                    </button>
                  </footer>
                </div>
                {/* A child of the editor, so Escape answers the question
                    rather than closing the editor under it. */}
                <DiscardChangesDialog
                  open={askDiscard}
                  onOpenChange={setAskDiscard}
                  lang={lang}
                  onDiscard={() => {
                    setAskDiscard(false);
                    setOpen(false);
                  }}
                />
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
        </>
      )}
    </div>
  );
}
