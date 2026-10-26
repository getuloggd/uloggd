"use client";

import * as Dialog from "@/components/ui/dialog";
import { dialogBackdropClass } from "@/components/ui/dialog-skin";
import { EditorDialogHeader } from "@/components/shared/editor-dialog";
import { editorDialogClass } from "@/components/shared/editor-dialog-class";
import * as Select from "@/components/ui/select";
import { selectTriggerClass } from "@/components/ui/field";
import {
  Check,
  CloudDownload,
  Disc3,
  HandHelping,
  History,
  Hourglass,
  KeyRound,
  LoaderCircle,
  Pencil,
  Plus,
  Repeat,
  Trash2,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";
import { api, settle, isReadAccessFailure } from "@/shared/api/api-client";
import { LoadError } from "@/components/ui/load-error";
import {
  copyDetail,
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
import { useEffect } from "react";
import { UnsavedChangesGuard } from "@/components/ui/unsaved-changes";
import {
  ConfirmDialog,
  DiscardChangesDialog,
} from "@/features/library/components/confirm-dialog";

const STOREFRONTS = [
  "STEAM",
  "PLAYSTATION",
  "NINTENDO",
  "XBOX",
  "GOG",
  "EPIC",
  "ITCH",
  "NUUVEM",
  "BATTLE_NET",
  "UBISOFT",
  "EA",
  "AMAZON",
  "HUMBLE",
  "GOOGLE_PLAY",
  "APP_STORE",
  "RETAIL",
  "OTHER",
];
const OWNERSHIPS = [
  "OWNED",
  "SUBSCRIPTION",
  "BORROWED",
  "RENTED",
  "SHARED",
  "PREVIOUSLY_OWNED",
];
const MEDIUMS = ["PHYSICAL", "DIGITAL"];

/** The mark of each medium and each way of having a copy, in their selects. */
const MEDIUM_ICONS: Record<string, LucideIcon> = {
  PHYSICAL: Disc3,
  DIGITAL: CloudDownload,
};
const OWNERSHIP_ICONS: Record<string, LucideIcon> = {
  OWNED: KeyRound,
  SUBSCRIPTION: Repeat,
  BORROWED: HandHelping,
  RENTED: Hourglass,
  SHARED: UsersRound,
  PREVIOUSLY_OWNED: History,
};

/**
 * The select shape this file needs, written once. A fixed set (the medium,
 * the ownership) gives each option its icon, shown in the trigger for the
 * chosen one; the platforms and the stores carry none.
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

type Draft = {
  id: string | null;
  platform: string;
  medium: string;
  storefront: string;
  ownership: string;
  edition: string;
  region: string;
  acquired: string;
  note: string;
};

const EMPTY: Draft = {
  id: null,
  platform: "",
  medium: "",
  storefront: "",
  ownership: "",
  edition: "",
  region: "",
  acquired: "",
  note: "",
};

/**
 * The copies somebody has of this game.
 *
 * In the rail beside the status and the rating, because it answers the same
 * kind of question: where does this game stand with me. One line while there
 * is nothing to say, a row of copies once there is, and everything past the
 * platform behind "more details" for the people who want it.
 *
 * "I played it on PS5" is a copy with a platform and nothing else, and that
 * has to stay the fast answer: a person who never opens the rest should not
 * be able to tell it is there.
 */
export function GameCopies({
  game,
  platforms,
  initial,
  initialError = false,
  lang,
  enabled,
}: {
  game: { id: number; slug: string };
  platforms: { id: number; name: string }[];
  initial: Copy[];
  initialError?: boolean;
  lang: UiLang;
  enabled: boolean;
}) {
  const t = uiText(lang);
  const [copies, setCopies] = useState(initial);
  const [readError, setReadError] = useState(initialError);
  const [reading, setReading] = useState(false);
  const [open, setOpen] = useState(false);
  const [more, setMore] = useState(false);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  // What the editor opened with, so closing it can tell an untouched form
  // from one with changes in it.
  const [openedDraft, setOpenedDraft] = useState<Draft>(EMPTY);
  const [askDiscard, setAskDiscard] = useState(false);
  const [pending, setPending] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<Copy | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const dirty = open && JSON.stringify(draft) !== JSON.stringify(openedDraft);

  // A run editor can make a copy too, and the two live on different pages of
  // the same tree. They meet over the same event the rest of the site uses.
  useEffect(() => {
    function heard(event: Event) {
      const detail = (event as CustomEvent<{ gameId: number; copies: Copy[] }>)
        .detail;
      if (detail.gameId === game.id) setCopies(detail.copies);
    }
    window.addEventListener(COPIES_CHANGED_EVENT, heard);
    return () => window.removeEventListener(COPIES_CHANGED_EVENT, heard);
  }, [game.id]);

  if (!enabled) return null;

  function openDraft(next: Draft) {
    setDraft(next);
    setOpenedDraft(next);
    setError(null);
    setOpen(true);
  }

  function requestClose() {
    if (pending) return;
    if (dirty) setAskDiscard(true);
    else setOpen(false);
  }

  async function reload() {
    if (reading) return;
    setReading(true);
    const answer = await settle(
      api.get<{ data: Copy[] }>(`/library/copies?game=${game.id}`),
    );
    setReading(false);
    setReadError(Boolean(answer.error));
    if (isReadAccessFailure(answer.error)) setCopies([]);
    if (answer.data) setCopies(answer.data);
  }

  function edit(copy: Copy) {
    openDraft({
      id: copy.id,
      platform: copy.platform_id ? String(copy.platform_id) : "",
      medium: copy.medium ?? "",
      storefront: copy.storefront ?? "",
      ownership: copy.ownership ?? "",
      edition: copy.edition ?? "",
      region: copy.region ?? "",
      acquired: copy.acquired_on ?? "",
      note: copy.note ?? "",
    });
    setMore(
      Boolean(
        copy.medium ||
        copy.storefront ||
        copy.ownership ||
        copy.edition ||
        copy.region ||
        copy.acquired_on ||
        copy.note,
      ),
    );
  }

  async function save() {
    if (pending) return;
    setPending(true);
    setError(null);
    const named = platforms.find((one) => String(one.id) === draft.platform);
    // Editing sends every field, with null for the empty ones, because a
    // field left out of a PATCH stays as it was and somebody emptying a box
    // means to empty it. Creating sends only what was filled in, so the
    // collection can find a copy that already matches.
    const said = <T,>(value: T | "" | null) =>
      value === "" || value === null ? (draft.id ? null : undefined) : value;
    const body = {
      igdb_id: game.id,
      game_slug: game.slug,
      platform_id: said(draft.platform ? Number(draft.platform) : ""),
      platform_name: said(draft.platform ? (named?.name ?? "") : ""),
      medium: said(draft.medium),
      storefront: said(draft.storefront),
      ownership: said(draft.ownership),
      edition: said(draft.edition.trim()),
      region: said(draft.region.trim()),
      acquired_on: said(draft.acquired),
      note: said(draft.note.trim()),
    };
    // A copy that exists is changed where it lives, and a new one is asked
    // for from the collection, which answers with the one that already
    // matches rather than making a second identical row.
    const { data, error: failure } = await settle(
      draft.id
        ? api.patch<{ data: Copy }>(`/library/copies/${draft.id}`, body)
        : api.post<{ data: Copy; created: boolean }>("/library/copies", body),
    );
    setPending(false);
    if (failure || !data) {
      setError(
        tri(
          lang,
          "Não deu para salvar a cópia.",
          "The copy could not be saved.",
          "No se pudo guardar la copia.",
        ),
      );
      return;
    }
    const next = copies.some((one) => one.id === data.id)
      ? copies.map((one) => (one.id === data.id ? data : one))
      : [...copies, data];
    setCopies(next);
    announceCopies(game.id, next);
    setOpen(false);
    setDraft(EMPTY);
  }

  /**
   * Deletes a copy once its dialog has been answered. It used to go on the
   * first click of the bin, beside the pencil, with nothing to say a run
   * played on it would forget which copy that was.
   */
  async function remove(id: string) {
    if (removing) return;
    setRemoving(id);
    setRemoveError(null);
    const { error: failure } = await settle(
      api.delete<{ data: unknown }>(`/library/copies/${id}`),
    );
    setRemoving(null);
    if (failure) {
      setRemoveError(
        tri(
          lang,
          "Não deu para remover a cópia.",
          "The copy could not be removed.",
          "No se pudo eliminar la copia.",
        ),
      );
      return;
    }
    const next = copies.filter((one) => one.id !== id);
    setCopies(next);
    announceCopies(game.id, next);
    setRemoveTarget(null);
  }

  return (
    <section className="game-copies">
      <header>
        <span>
          <Disc3 size={13} aria-hidden />
          {tri(lang, "Suas cópias", "Your copies", "Tus copias")}
        </span>
        <button
          type="button"
          onClick={() => {
            openDraft(EMPTY);
            setMore(false);
          }}
          aria-label={tri(
            lang,
            "Adicionar cópia",
            "Add a copy",
            "Añadir copia",
          )}
        >
          <Plus size={14} />
        </button>
      </header>
      {readError && (
        <LoadError
          lang={lang}
          onRetry={() => void reload()}
          what={tri(lang, "suas cópias", "your copies", "tus copias")}
        />
      )}
      {reading && <p role="status">{t.loading}</p>}
      {copies.length === 0 && readError ? null : copies.length === 0 ? (
        <p>
          {tri(
            lang,
            "Registre onde você tem este jogo.",
            "Record where you have this game.",
            "Registra dónde tienes este juego.",
          )}
        </p>
      ) : (
        <ul>
          {copies.map((copy) => {
            const detail = copyDetail(copy, lang);
            return (
              <li key={copy.id}>
                <div>
                  <strong>{copyLabel(copy, lang)}</strong>
                  {detail && <small>{detail}</small>}
                </div>
                <button
                  type="button"
                  onClick={() => edit(copy)}
                  aria-label={t.edit}
                >
                  <Pencil size={13} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRemoveError(null);
                    setRemoveTarget(copy);
                  }}
                  disabled={removing === copy.id}
                  aria-label={t.delete}
                >
                  {removing === copy.id ? (
                    <LoaderCircle size={13} className="spin" />
                  ) : (
                    <Trash2 size={13} />
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <ConfirmDialog
        open={removeTarget !== null}
        onOpenChange={(next) => {
          if (!next) setRemoveTarget(null);
        }}
        lang={lang}
        icon={<Trash2 size={20} />}
        title={tri(
          lang,
          "Excluir esta cópia?",
          "Delete this copy?",
          "¿Eliminar esta copia?",
        )}
        description={
          removeTarget
            ? tri(
                lang,
                `${copyLabel(removeTarget, lang)} sai da sua coleção. As jornadas jogadas nela continuam, com as sessões, mas deixam de dizer em que cópia foram jogadas. Isso não pode ser desfeito.`,
                `${copyLabel(removeTarget, lang)} leaves your collection. Runs played on it stay, with their sessions, but no longer say which copy they were played on. This cannot be undone.`,
                `${copyLabel(removeTarget, lang)} sale de tu colección. Los recorridos jugados en ella siguen, con sus sesiones, pero dejan de decir en qué copia se jugaron. Esto no se puede deshacer.`,
              )
            : ""
        }
        confirmLabel={removing ? t.deleting : t.delete}
        busy={removing !== null}
        error={removeError}
        onConfirm={() => {
          if (removeTarget) void remove(removeTarget.id);
        }}
      />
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
              className: "game-copy-dialog",
            })}
            aria-describedby={undefined}
          >
            <EditorDialogHeader
              title={
                draft.id
                  ? tri(lang, "Editar cópia", "Edit copy", "Editar copia")
                  : tri(lang, "Nova cópia", "New copy", "Nueva copia")
              }
              note={tri(
                lang,
                "Só a plataforma já basta.",
                "The platform alone is enough.",
                "Solo la plataforma ya basta.",
              )}
              closeLabel={t.close}
              disabled={pending}
            />
            <div className="social-editor-form">
              <label>
                <span>{t.platform}</span>
                <Picker
                  value={draft.platform}
                  onChange={(next) =>
                    setDraft((was) => ({ ...was, platform: next }))
                  }
                  placeholder={tri(lang, "Sem definir", "Unset", "Sin definir")}
                  options={platforms.map((one) => ({
                    value: String(one.id),
                    label: one.name,
                  }))}
                />
              </label>
              {!more && (
                <button
                  type="button"
                  className="game-copy-more"
                  onClick={() => setMore(true)}
                >
                  <Plus size={13} />
                  {tri(
                    lang,
                    "Detalhes da cópia",
                    "Copy details",
                    "Detalles de la copia",
                  )}
                </button>
              )}
              {more && (
                <>
                  <div className="game-copy-pair">
                    <label>
                      <span>{tri(lang, "Mídia", "Medium", "Medio")}</span>
                      <Picker
                        value={draft.medium}
                        onChange={(next) =>
                          setDraft((was) => ({ ...was, medium: next }))
                        }
                        placeholder={tri(
                          lang,
                          "Sem definir",
                          "Unset",
                          "Sin definir",
                        )}
                        options={MEDIUMS.map((one) => ({
                          value: one,
                          label: mediumLabel(one, lang),
                          icon: MEDIUM_ICONS[one],
                        }))}
                      />
                    </label>
                    <label>
                      <span>{tri(lang, "Loja", "Storefront", "Tienda")}</span>
                      <Picker
                        value={draft.storefront}
                        onChange={(next) =>
                          setDraft((was) => ({ ...was, storefront: next }))
                        }
                        placeholder={tri(
                          lang,
                          "Sem definir",
                          "Unset",
                          "Sin definir",
                        )}
                        options={STOREFRONTS.map((one) => ({
                          value: one,
                          label: storefrontLabel(one, lang),
                        }))}
                      />
                    </label>
                  </div>
                  <div className="game-copy-pair">
                    <label>
                      <span>{t.ownership}</span>
                      <Picker
                        value={draft.ownership}
                        onChange={(next) =>
                          setDraft((was) => ({ ...was, ownership: next }))
                        }
                        placeholder={tri(
                          lang,
                          "Sem definir",
                          "Unset",
                          "Sin definir",
                        )}
                        options={OWNERSHIPS.map((one) => ({
                          value: one,
                          label: ownershipLabel(one, lang),
                          icon: OWNERSHIP_ICONS[one],
                        }))}
                      />
                    </label>
                    <label>
                      <span>{tri(lang, "Edição", "Edition", "Edición")}</span>
                      <input
                        value={draft.edition}
                        maxLength={120}
                        onChange={(change) =>
                          setDraft((was) => ({
                            ...was,
                            edition: change.target.value,
                          }))
                        }
                        placeholder={tri(
                          lang,
                          "Deluxe, Collector's",
                          "Deluxe, Collector's",
                          "Deluxe, Collector's",
                        )}
                      />
                    </label>
                  </div>
                  <div className="game-copy-pair">
                    <label>
                      <span>{tri(lang, "Região", "Region", "Región")}</span>
                      <input
                        value={draft.region}
                        maxLength={60}
                        onChange={(change) =>
                          setDraft((was) => ({
                            ...was,
                            region: change.target.value,
                          }))
                        }
                        placeholder="NTSC-U, PAL"
                      />
                    </label>
                    <label>
                      <span>
                        {tri(lang, "Adquirida em", "Acquired", "Adquirida en")}
                      </span>
                      <input
                        type="date"
                        value={draft.acquired}
                        onChange={(change) =>
                          setDraft((was) => ({
                            ...was,
                            acquired: change.target.value,
                          }))
                        }
                      />
                    </label>
                  </div>
                  <label>
                    <span>{tri(lang, "Observação", "Note", "Nota")}</span>
                    <input
                      value={draft.note}
                      maxLength={300}
                      onChange={(change) =>
                        setDraft((was) => ({
                          ...was,
                          note: change.target.value,
                        }))
                      }
                      placeholder={tri(
                        lang,
                        "O caso incomum que a lista não cobre.",
                        "The unusual case the list does not cover.",
                        "El caso raro que la lista no cubre.",
                      )}
                    />
                  </label>
                </>
              )}
              {error && (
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
                  disabled={pending}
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
            {/* A child of the editor, so Escape answers the question rather
                than closing the editor under it. */}
            <DiscardChangesDialog
              open={askDiscard}
              onOpenChange={setAskDiscard}
              lang={lang}
              onDiscard={() => {
                setAskDiscard(false);
                setOpen(false);
                setDraft(EMPTY);
              }}
            />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  );
}
