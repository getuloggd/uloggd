"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { VisibilitySelect } from "@/components/shared/visibility-select";

import * as Dialog from "@/components/ui/dialog";
import * as DropdownMenu from "@/components/ui/dropdown-menu";
import {
  Flag,
  LoaderCircle,
  MoreHorizontal,
  Pencil,
  Trash2,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, settle } from "@/shared/api/api-client";
import { viewerFetch } from "@/shared/api/viewer-fetch";
import { ReportDialog } from "@/components/shared/report-dialog";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { requestXpRefresh } from "@/features/profile/xp-feedback";
import type { Visibility } from "@/features/privacy/visibility";
import { CommunityTextArea } from "@/features/comments/components/comment-parts";

export function ScreenshotActions({
  shot,
  viewerId,
  lang,
}: {
  shot: {
    id: string;
    publicId: string;
    ownerId: string;
    ownerUsername: string;
    description: string;
    spoilers: boolean;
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
  const [spoilers, setSpoilers] = useState(shot.spoilers);
  const [visibility, setVisibility] = useState(shot.visibility);
  const [pending, setPending] = useState(false);
  const [armed, setArmed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setPending(true);
    setError(null);
    const { error: updateError } = await settle(
      api.patch<{ data: unknown }>(`/screenshots/${shot.id}`, {
        description: description.trim() || null,
        contains_spoilers: spoilers,
        visibility,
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
    requestXpRefresh(false);
    router.push(`/${lang}/shots/${shot.ownerUsername}`);
    router.refresh();
  }
  if (!viewerId) return null;
  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <button
            className="screenshot-more-action"
            data-context-action="more"
            type="button"
            aria-label={t.moreActions}
          >
            <MoreHorizontal size={18} />
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content align="end" sideOffset={6}>
            {owner ? (
              <>
                <DropdownMenu.Item onSelect={() => setEditing(true)}>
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
                {tri(
                  lang,
                  "Denunciar captura",
                  "Report screenshot",
                  "Denunciar captura",
                )}
              </DropdownMenu.Item>
            )}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <Dialog.Root open={editing} onOpenChange={setEditing}>
        <Dialog.Portal>
          <Dialog.Overlay className="drawer-backdrop" />
          <Dialog.Content
            className="social-editor-dialog screenshot-edit-dialog"
            aria-describedby={undefined}
          >
            <header>
              <Dialog.Title>
                {tri(
                  lang,
                  "Editar captura",
                  "Edit screenshot",
                  "Editar captura",
                )}
              </Dialog.Title>
              <Dialog.Close aria-label={t.close}>
                <X size={18} />
              </Dialog.Close>
            </header>
            <form action={save} className="social-editor-form">
              <CommunityTextArea
                id="edit-screenshot-description"
                label={t.description}
                value={description}
                onChange={setDescription}
                maxLength={1000}
                rows={4}
                placeholder={tri(
                  lang,
                  "Conte o contexto da captura…",
                  "Add context to the screenshot…",
                  "Añade contexto a la captura…",
                )}
              />
              <label>
                <span>{t.visibility}</span>
                <VisibilitySelect
                  value={visibility}
                  onChange={setVisibility}
                  lang={lang}
                />
              </label>
              <label className="social-check">
                <Checkbox checked={spoilers} onCheckedChange={setSpoilers} />
                <span>{t.containsSpoilers}</span>
              </label>
              {error && (
                <p className="social-form-error" role="alert">
                  {error}
                </p>
              )}
              <footer>
                <Dialog.Close type="button">{t.cancel}</Dialog.Close>
                <button type="submit" disabled={pending}>
                  {pending && <LoaderCircle className="spin" size={14} />}{" "}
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
        }}
        lang={lang}
      />
    </>
  );
}
