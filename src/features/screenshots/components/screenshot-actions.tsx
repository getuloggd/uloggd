"use client";

import {
  SensitiveFlagField,
  SpoilerFlagField,
} from "@/components/shared/spoiler-flag-field";
import { VisibilitySelect } from "@/components/shared/visibility-select";
import {
  CommunityScopeSelect,
  type CommunityScope,
} from "@/components/shared/community-scope-select";

import * as Dialog from "@/components/ui/dialog";
import * as DropdownMenu from "@/components/ui/dropdown-menu";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogCloseClass,
  dialogFooterClass,
  dialogHeaderClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import {
  Flag,
  LoaderCircle,
  MoreHorizontal,
  Pencil,
  Trash2,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { api, settle } from "@/shared/api/api-client";
import { viewerFetch } from "@/shared/api/viewer-fetch";
import { ReportDialog } from "@/components/shared/report-dialog";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import type { Visibility } from "@/features/privacy/visibility";
import type { SaveResult } from "@/shared/text/markdown/codec/markdown-codec";
import { editedDescription } from "./screenshot-edit";
import {
  ShotDescriptionField,
  ShotSelectField,
  checkedDescription,
} from "./screenshot-fields";

/**
 * The "..." on a shot's or a clip's page: the author edits or deletes it,
 * anybody else signed in reports it.
 *
 * Editing asks what publishing asked, with the same limits: the words (a
 * rich text field, whose checked save is what goes), who sees it, who may
 * comment, and both marks, each either way. The sensitive
 * mark can be taken off as well as put on; when the automatic check raised
 * it, the database keeps that record apart from the author's choice
 * (`sensitive_detected`), so turning it off does not erase where it came
 * from.
 */
export function ScreenshotActions({
  shot,
  viewerId,
  lang,
}: {
  shot: {
    id: string;
    publicId: string;
    /** A clip: the same row and the same menu, named as a clip. */
    clip?: boolean;
    ownerId: string;
    ownerUsername: string;
    description: string;
    spoilers: boolean;
    sensitive: boolean;
    commentsScope: CommunityScope;
    visibility: Visibility;
  };
  viewerId: string | null;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const router = useRouter();
  const owner = viewerId === shot.ownerId;
  const [editing, setEditing] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [description, setDescription] = useState(shot.description);
  const descriptionSave = useRef<(() => SaveResult) | null>(null);
  const [spoilers, setSpoilers] = useState(shot.spoilers);
  const [sensitive, setSensitive] = useState(shot.sensitive);
  const [commentsScope, setCommentsScope] = useState(shot.commentsScope);
  const [visibility, setVisibility] = useState(shot.visibility);
  const [pending, setPending] = useState(false);
  const [armed, setArmed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Opens on what the item says now, not on an edit cancelled earlier. */
  function edit() {
    setDescription(shot.description);
    setSpoilers(shot.spoilers);
    setSensitive(shot.sensitive);
    setCommentsScope(shot.commentsScope);
    setVisibility(shot.visibility);
    setError(null);
    setEditing(true);
  }

  /** Sends the edit, with the description as its field checked it. */
  async function save(text: string) {
    setPending(true);
    setError(null);
    const { error: updateError } = await settle(
      api.patch<{ data: unknown }>(`/screenshots/${shot.id}`, {
        // An empty text takes the description away; null keeps it.
        description: editedDescription(shot.description, text),
        contains_spoilers: spoilers,
        sensitive,
        visibility,
        // Sent only when it changed: it is its own call on the server.
        ...(commentsScope !== shot.commentsScope
          ? { comments_scope: commentsScope }
          : {}),
      }),
    );
    if (updateError) setError(t.couldNotSave);
    else {
      setEditing(false);
      router.refresh();
    }
    setPending(false);
  }
  async function remove() {
    if (!armed) {
      setArmed(true);
      window.setTimeout(() => setArmed(false), 4000);
      return;
    }
    setPending(true);
    setError(null);
    const response = await viewerFetch(
      `/api/screenshots?id=${encodeURIComponent(shot.id)}`,
      { method: "DELETE" },
    );
    if (!response.ok) {
      setError(t.couldNotRemove);
      setPending(false);
      return;
    }
    // Back to the gallery's tab it was on.
    router.push(
      `/${lang}/gallery/${shot.ownerUsername}${shot.clip ? "?kind=clips" : ""}`,
    );
    router.refresh();
  }
  if (!viewerId) return null;
  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <button
            className="grid size-10 flex-none place-items-center rounded-8 text-muted transition-colors duration-(--motion-quick) hover:bg-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright data-popup-open:bg-hover data-popup-open:text-fg pointer-coarse:size-11"
            data-ui
            data-context-action="more"
            type="button"
            aria-label={t.moreActions}
          >
            <MoreHorizontal size={18} aria-hidden />
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content align="end" sideOffset={6}>
            {owner ? (
              <>
                <DropdownMenu.Item onSelect={edit}>
                  <Pencil size={14} /> {t.edit}
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  tone="danger"
                  onSelect={(event) => {
                    if (!armed) event.preventDefault();
                    void remove();
                  }}
                >
                  <Trash2 size={14} />{" "}
                  {armed
                    ? tri(
                        lang,
                        "Excluir mesmo?",
                        "Really delete?",
                        "¿Eliminar de verdad?",
                      )
                    : t.delete}
                </DropdownMenu.Item>
              </>
            ) : (
              <DropdownMenu.Item onSelect={() => setReporting(true)}>
                <Flag size={14} />{" "}
                {shot.clip
                  ? tri(lang, "Denunciar clip", "Report clip", "Denunciar clip")
                  : tri(
                      lang,
                      "Denunciar shot",
                      "Report shot",
                      "Denunciar shot",
                    )}
              </DropdownMenu.Item>
            )}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      {/* A failed delete has no dialog to say so in, so it says it beside
          the menu it was asked from; it used to fail without a word. */}
      {error && !editing && (
        <span role="alert" className="text-11 text-danger">
          {error}
        </span>
      )}
      <Dialog.Root
        open={editing}
        onOpenChange={(open) => {
          if (!pending) setEditing(open);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className={dialogBackdropClass()} />
          <Dialog.Content
            className={dialogPopupClass({ size: "lg" })}
            aria-describedby={undefined}
          >
            <header className={dialogHeaderClass}>
              <Dialog.Title className={dialogTitleClass}>
                {shot.clip
                  ? tri(lang, "Editar clip", "Edit clip", "Editar clip")
                  : tri(lang, "Editar shot", "Edit shot", "Editar shot")}
              </Dialog.Title>
              <Dialog.Close
                className={dialogCloseClass}
                aria-label={t.close}
                disabled={pending}
                data-ui
              >
                <X size={18} aria-hidden />
              </Dialog.Close>
            </header>
            <form
              className="flex min-w-0 flex-col gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                if (pending) return;
                // The field's save, the Markdown as written; Mod+Enter in
                // the description lands here too, as the field submits its
                // form.
                const checked = checkedDescription(
                  descriptionSave,
                  description,
                );
                if (checked.ok) void save(checked.text);
              }}
            >
              <ShotDescriptionField
                id="edit-screenshot-description"
                label={t.description}
                value={description}
                disabled={pending}
                lang={lang}
                saveRef={descriptionSave}
                onChange={setDescription}
                placeholder={
                  shot.clip
                    ? tri(
                        lang,
                        "Conte o contexto do clip…",
                        "Add context to the clip…",
                        "Añade contexto al clip…",
                      )
                    : tri(
                        lang,
                        "Conte o contexto do shot…",
                        "Add context to the shot…",
                        "Añade contexto al shot…",
                      )
                }
              />
              <div className="grid gap-3 sm:grid-cols-2">
                <ShotSelectField label={t.visibility}>
                  <VisibilitySelect
                    value={visibility}
                    onChange={setVisibility}
                    lang={lang}
                  />
                </ShotSelectField>
                <ShotSelectField label={t.comments}>
                  <CommunityScopeSelect
                    value={commentsScope}
                    onChange={setCommentsScope}
                    lang={lang}
                  />
                </ShotSelectField>
              </div>
              <SpoilerFlagField
                lang={lang}
                kind={shot.clip ? "clip" : "screenshot"}
                checked={spoilers}
                onCheckedChange={setSpoilers}
                disabled={pending}
              />
              <SensitiveFlagField
                lang={lang}
                kind={shot.clip ? "clip" : "shot"}
                checked={sensitive}
                onCheckedChange={setSensitive}
                disabled={pending}
              />
              {error && (
                <p className="m-0 text-12 text-danger" role="alert">
                  {error}
                </p>
              )}
              <footer className={dialogFooterClass}>
                <Dialog.Close
                  type="button"
                  className={dialogActionClass({ tone: "neutral" })}
                  disabled={pending}
                  data-ui
                >
                  {t.cancel}
                </Dialog.Close>
                <button
                  type="submit"
                  className={dialogActionClass({ tone: "primary" })}
                  disabled={pending}
                  aria-busy={pending || undefined}
                  data-ui
                >
                  {pending && (
                    <LoaderCircle className="spin" size={14} aria-hidden />
                  )}
                  {t.save}
                </button>
              </footer>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <ReportDialog
        open={reporting}
        onOpenChange={setReporting}
        subject={{
          kind: "SCREENSHOT",
          id: shot.id,
          username: shot.ownerUsername,
          media: shot.clip ? "clip" : "shot",
        }}
        lang={lang}
      />
    </>
  );
}
