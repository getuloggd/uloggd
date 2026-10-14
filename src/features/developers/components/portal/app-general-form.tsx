"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Check, Copy, ImageUp, LoaderCircle, Trash2 } from "lucide-react";
import * as Dialog from "@/components/ui/dialog";
import { ApiError, api } from "@/shared/api/api-client";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import type { DeveloperApp } from "@/features/developers/app-types";
import { arcadeRefusalFrom } from "@/features/arcade/refusal-messages";
import { AppIcon } from "./app-icon";
import { usePortalData } from "./portal-data";
import {
  dialogOverlay,
  dialogPopup,
  formError,
  portalCard,
  portalDanger,
  portalInput,
  portalLabel,
  portalPrimary,
  portalSecondary,
} from "./portal-ui";

/**
 * An app's identity: its icon, name and description, its id to copy, and
 * deleting it (which takes its keys with it, so it asks for the name).
 */
export function AppGeneralForm({
  lang,
  app,
}: {
  lang: UiLang;
  app: DeveloperApp;
}) {
  const t = (pt: string, en: string, es: string) => tri(lang, pt, en, es);
  const router = useRouter();
  const { storeApp, forgetApp } = usePortalData();
  const [deleteRefusal, setDeleteRefusal] = useState<
    "arcade" | "refused" | "network" | null
  >(null);
  const [name, setName] = useState(app.name);
  const [description, setDescription] = useState(app.description);
  const [icon, setIcon] = useState(app.icon_url);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [deleting, setDeleting] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const dirty =
    name.trim() !== app.name || description.trim() !== app.description;

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!dirty || !name.trim() || saving) return;
    setSaving(true);
    setError(null);
    try {
      const { data } = await api.patch<{ data: DeveloperApp }>(
        `/account/apps/${app.id}`,
        { name: name.trim(), description: description.trim() },
      );
      storeApp(data);
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2000);
    } catch {
      setError(
        t(
          "Não deu para salvar. Tente de novo.",
          "It could not be saved. Try again.",
          "No se pudo guardar. Inténtalo de nuevo.",
        ),
      );
    } finally {
      setSaving(false);
    }
  }

  async function upload(chosen: File | undefined) {
    if (!chosen) return;
    setUploading(true);
    setError(null);
    const form = new FormData();
    form.set("image", chosen);
    try {
      const { data } = await api.post<{ data: { icon_url: string } }>(
        `/account/apps/${app.id}/icon`,
        form,
      );
      setIcon(data.icon_url);
      storeApp({ ...app, icon_url: data.icon_url });
    } catch (reason) {
      setError(
        reason instanceof ApiError && reason.code === "invalid_request"
          ? reason.message
          : t(
              "Não deu para trocar o ícone. Tente de novo em instantes.",
              "The icon could not be changed. Try again in a moment.",
              "No se pudo cambiar el ícono. Inténtalo de nuevo en un momento.",
            ),
      );
    } finally {
      setUploading(false);
      if (file.current) file.current.value = "";
    }
  }

  async function removeIcon() {
    setUploading(true);
    setError(null);
    try {
      await api.delete(`/account/apps/${app.id}/icon`);
      setIcon(null);
      storeApp({ ...app, icon_url: null });
    } catch {
      setError(
        t(
          "Não deu para tirar o ícone.",
          "The icon could not be removed.",
          "No se pudo quitar el ícono.",
        ),
      );
    } finally {
      setUploading(false);
    }
  }

  async function remove() {
    if (confirm.trim() !== app.name || deleting) return;
    setDeleting(true);
    setDeleteRefusal(null);
    try {
      await api.delete(`/account/apps/${app.id}`);
      forgetApp(app.id);
      router.push(`/${lang}/developers/applications`);
    } catch (reason) {
      setDeleting(false);
      // Said inside the dialog, which stays open: the form's own error line
      // sits behind it. A game on Arcade is the refusal people meet, and it
      // has one way out, so it gets its own words and that way.
      setDeleteRefusal(
        arcadeRefusalFrom(reason).reason === "remove_from_arcade_first"
          ? "arcade"
          : reason instanceof ApiError
            ? "refused"
            : "network",
      );
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <form
        className={cn(portalCard, "flex flex-col gap-6 p-5 sm:p-6")}
        onSubmit={save}
      >
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
          <div className="flex flex-col items-start gap-3">
            <span className={portalLabel}>{t("Ícone", "Icon", "Ícono")}</span>
            <AppIcon name={name || app.name} iconUrl={icon} size={112} />
            <div className="flex flex-wrap gap-2">
              <input
                ref={file}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                className="sr-only"
                onChange={(event) => upload(event.target.files?.[0])}
                aria-label={t(
                  "Escolher imagem",
                  "Choose an image",
                  "Elegir imagen",
                )}
              />
              <button
                type="button"
                className={cn(portalSecondary, "min-h-9 px-3")}
                onClick={() => file.current?.click()}
                disabled={uploading}
                data-ui
              >
                {uploading ? (
                  <LoaderCircle className="spin" size={15} />
                ) : (
                  <ImageUp size={15} aria-hidden />
                )}
                {icon
                  ? t("Trocar", "Replace", "Cambiar")
                  : t("Enviar", "Upload", "Subir")}
              </button>
              {icon && (
                <button
                  type="button"
                  className={cn(portalSecondary, "min-h-9 px-3")}
                  onClick={removeIcon}
                  disabled={uploading}
                  data-ui
                >
                  {t("Remover", "Remove", "Quitar")}
                </button>
              )}
            </div>
            <span className="max-w-[220px] text-11 leading-snug text-muted">
              {t(
                "Quadrada, pelo menos 512 × 512. PNG, JPEG, WebP, GIF ou AVIF.",
                "Square, at least 512 × 512. PNG, JPEG, WebP, GIF or AVIF.",
                "Cuadrada, al menos 512 × 512. PNG, JPEG, WebP, GIF o AVIF.",
              )}
            </span>
          </div>

          <div className="flex min-w-0 flex-1 flex-col gap-5">
            <label className={portalLabel}>
              {t("Nome", "Name", "Nombre")}
              <input
                className={cn(portalInput, "h-11")}
                value={name}
                maxLength={60}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <label className={portalLabel}>
              {t("Descrição", "Description", "Descripción")}
              <textarea
                className={cn(portalInput, "min-h-20 py-3 leading-relaxed")}
                value={description}
                maxLength={400}
                onChange={(event) => setDescription(event.target.value)}
                placeholder={t(
                  "O que o aplicativo faz, para quem é.",
                  "What the app does, who it is for.",
                  "Qué hace la aplicación, para quién es.",
                )}
              />
              <span className="self-end text-11 font-normal text-muted tabular-nums">
                {description.length}/400
              </span>
            </label>
            <div className="flex flex-col gap-2">
              <span className={portalLabel}>
                {t("ID do aplicativo", "Application ID", "ID de la aplicación")}
              </span>
              <div className="flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-10 border border-line bg-inset px-3.5 py-2.5 font-mono text-12 text-fg">
                  {app.id}
                </code>
                <button
                  type="button"
                  className={cn(portalSecondary, "min-h-10 px-3")}
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(app.id);
                      setCopied(true);
                      window.setTimeout(() => setCopied(false), 1600);
                    } catch {}
                  }}
                  aria-label={t("Copiar o ID", "Copy the ID", "Copiar el ID")}
                  data-ui
                >
                  {copied ? (
                    <Check size={15} className="text-success" aria-hidden />
                  ) : (
                    <Copy size={15} aria-hidden />
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>

        {error && (
          <p className={formError} role="alert">
            {error}
          </p>
        )}
        <div className="flex items-center justify-end gap-3 border-t border-line pt-5">
          {saved && (
            <span className="text-13 text-success" role="status">
              {t("Salvo", "Saved", "Guardado")}
            </span>
          )}
          <button
            type="submit"
            className={portalPrimary}
            disabled={!dirty || !name.trim() || saving}
            data-ui
          >
            {saving && <LoaderCircle className="spin" size={16} />}
            {t("Salvar alterações", "Save changes", "Guardar cambios")}
          </button>
        </div>
      </form>

      <section
        className={cn(
          portalCard,
          "flex flex-col gap-4 border-danger/30 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6",
        )}
      >
        <div className="flex max-w-[560px] flex-col gap-1.5">
          <h2 className="text-15 font-semibold text-fg">
            {t(
              "Excluir aplicativo",
              "Delete application",
              "Eliminar aplicación",
            )}
          </h2>
          <p className="text-13 leading-relaxed text-dim">
            {t(
              "Apaga o aplicativo e todas as chaves dele, que param de funcionar na hora. Não dá para desfazer.",
              "Deletes the app and every key it holds, which stop working at once. It cannot be undone.",
              "Borra la aplicación y todas sus llaves, que dejan de funcionar al instante. No se puede deshacer.",
            )}
          </p>
        </div>
        <Dialog.Root
          onOpenChange={(open) => {
            if (!open) return;
            setConfirm("");
            setDeleteRefusal(null);
          }}
        >
          <Dialog.Trigger asChild>
            <button
              type="button"
              className={cn(portalDanger, "flex-none")}
              data-ui
            >
              <Trash2 size={15} aria-hidden />
              {t("Excluir", "Delete", "Eliminar")}
            </button>
          </Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Overlay className={dialogOverlay} />
            <Dialog.Content className={dialogPopup}>
              <Dialog.Title className="text-20 font-[740] tracking-[-0.025em] text-fg">
                {t(
                  `Excluir ${app.name}?`,
                  `Delete ${app.name}?`,
                  `¿Eliminar ${app.name}?`,
                )}
              </Dialog.Title>
              <Dialog.Description className="text-13 leading-relaxed text-dim">
                {t(
                  "As chaves deste aplicativo param de funcionar na hora. Digite o nome do aplicativo para confirmar.",
                  "This app's keys stop working at once. Type the app's name to confirm.",
                  "Las llaves de esta aplicación dejan de funcionar al instante. Escribe el nombre de la aplicación para confirmar.",
                )}
              </Dialog.Description>
              <input
                className={cn(portalInput, "h-11")}
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
                placeholder={app.name}
                aria-label={t(
                  "Nome do aplicativo",
                  "Application name",
                  "Nombre de la aplicación",
                )}
              />
              {deleteRefusal === "arcade" && (
                <p className={formError} role="alert">
                  {t(
                    "Este aplicativo tem um jogo no Arcade. Remova o jogo do Arcade primeiro e depois exclua o aplicativo.",
                    "This app has a game on Arcade. Remove the game from Arcade first, then delete the app.",
                    "Esta aplicación tiene un juego en Arcade. Quita el juego de Arcade primero y después elimina la aplicación.",
                  )}{" "}
                  <Link
                    className="font-semibold text-fg underline underline-offset-3"
                    href={`/${lang}/developers/applications/${app.id}/arcade`}
                    data-ui
                  >
                    {t("Abrir o Arcade", "Open Arcade", "Abrir Arcade")}
                  </Link>
                </p>
              )}
              {deleteRefusal === "refused" && (
                <p className={formError} role="alert">
                  {t(
                    "Não deu para excluir o aplicativo. Recarregue a página e tente de novo.",
                    "The app could not be deleted. Reload the page and try again.",
                    "No se pudo eliminar la aplicación. Recarga la página e inténtalo de nuevo.",
                  )}
                </p>
              )}
              {deleteRefusal === "network" && (
                <p className={formError} role="alert">
                  {t(
                    "A conexão caiu antes da resposta. Confira a internet e tente de novo.",
                    "The connection dropped before the answer. Check your internet and try again.",
                    "La conexión se cayó antes de la respuesta. Revisa tu internet e inténtalo de nuevo.",
                  )}
                </p>
              )}
              <div className="flex justify-end gap-2">
                <Dialog.Close asChild>
                  <button type="button" className={portalSecondary} data-ui>
                    {t("Cancelar", "Cancel", "Cancelar")}
                  </button>
                </Dialog.Close>
                <button
                  type="button"
                  className={portalDanger}
                  disabled={confirm.trim() !== app.name || deleting}
                  onClick={remove}
                  data-ui
                >
                  {deleting && <LoaderCircle className="spin" size={16} />}
                  {t(
                    "Excluir para sempre",
                    "Delete for good",
                    "Eliminar para siempre",
                  )}
                </button>
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      </section>
    </div>
  );
}
