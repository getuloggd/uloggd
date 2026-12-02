"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Check, Copy, ImageUp, LoaderCircle, Trash2 } from "lucide-react";
import * as Dialog from "@/components/ui/dialog";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogDescriptionClass,
  dialogFooterClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import { ApiError, api } from "@/shared/api/api-client";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import type { DeveloperApp } from "@/features/developers/app-types";
import { MAX_IMAGE_INPUT_BYTES } from "@/features/media/image-input";
import { AppIcon } from "./app-icon";
import { usePortalData } from "./portal-data";
import {
  formError,
  portalDanger,
  portalInput,
  portalLabel,
  portalPrimary,
  portalSecondary,
  portalSectionTitle,
} from "./portal-ui";

/**
 * Why deleting an app did not go through, as the dialog says it.
 *
 * Arcade was retired on 2026-12-01 and its rows stay in the database: an app
 * that still owns a game there is refused (`remove_from_arcade_first`) until
 * the team removes the game, so that refusal gets its own words and the way
 * to ask for it. The others are named by what they
 * are (the session ended, the app is gone, too many tries, the server
 * failed), and the two the words cannot explain carry the answer's code,
 * status and reason, so the next report says what refused instead of only
 * that something did.
 */
export type AppDeleteRefusal = {
  kind:
    | "arcade"
    | "session"
    | "missing"
    | "busy"
    | "server"
    | "refused"
    | "network";
  /** The answer's code, status and reason, for the code line. */
  said: string | null;
  retryAfter: number | null;
};

export function appDeleteRefusal(reason: unknown): AppDeleteRefusal {
  // The API client turns every answer into an ApiError, a non-JSON one
  // included; anything else is the request never getting an answer.
  if (!(reason instanceof ApiError))
    return { kind: "network", said: null, retryAfter: null };
  const extra =
    typeof reason.extra.reason === "string" ? reason.extra.reason : null;
  const said = [reason.code, String(reason.status), extra]
    .filter(Boolean)
    .join(" · ");
  const wait = Number(reason.extra.retry_after);
  const kind: AppDeleteRefusal["kind"] =
    extra === "remove_from_arcade_first"
      ? "arcade"
      : reason.status === 401
        ? "session"
        : reason.status === 404
          ? "missing"
          : reason.code === "rate_limited" || reason.status === 429
            ? "busy"
            : reason.status >= 500
              ? "server"
              : "refused";
  return {
    kind,
    said,
    retryAfter: Number.isFinite(wait) && wait > 0 ? wait : null,
  };
}

/** "30 segundos", "2 minutes": how long to wait, rounded up. */
function waitWords(seconds: number, lang: UiLang) {
  if (seconds < 60) {
    const total = Math.ceil(seconds);
    return total === 1
      ? tri(lang, "1 segundo", "1 second", "1 segundo")
      : tri(lang, `${total} segundos`, `${total} seconds`, `${total} segundos`);
  }
  const minutes = Math.ceil(seconds / 60);
  return minutes === 1
    ? tri(lang, "1 minuto", "1 minute", "1 minuto")
    : tri(
        lang,
        `${minutes} minutos`,
        `${minutes} minutes`,
        `${minutes} minutos`,
      );
}

/** The refusal's words inside the delete dialog, with its way out if it has one. */
export function AppDeleteRefusalNote({
  lang,
  appId,
  refusal,
}: {
  lang: UiLang;
  appId: string;
  refusal: AppDeleteRefusal;
}) {
  const t = (pt: string, en: string, es: string) => tri(lang, pt, en, es);
  const link = "font-semibold text-fg underline underline-offset-3";
  const here = `/${lang}/developers/applications/${appId}`;
  return (
    <p className={formError} role="alert" data-delete-refusal={refusal.kind}>
      {refusal.kind === "arcade" ? (
        <>
          {t(
            "Este aplicativo ainda tem um jogo do Arcade, que foi descontinuado. Nossa equipe precisa remover o jogo antes que o aplicativo possa ser excluído.",
            "This app still has a game from Arcade, which has been retired. Our team has to remove the game before the app can be deleted.",
            "Esta aplicación todavía tiene un juego de Arcade, que fue retirado. Nuestro equipo tiene que quitar el juego antes de que se pueda eliminar la aplicación.",
          )}{" "}
          <Link className={link} href={`/${lang}/contact`} data-ui>
            {t("Fale com a gente", "Contact us", "Contáctanos")}
          </Link>
        </>
      ) : refusal.kind === "session" ? (
        <>
          {t(
            "Sua sessão terminou. Entre de novo para excluir o aplicativo.",
            "Your session has ended. Sign in again to delete the app.",
            "Tu sesión terminó. Inicia sesión de nuevo para eliminar la aplicación.",
          )}{" "}
          <Link
            className={link}
            href={`/${lang}/login?next=${encodeURIComponent(here)}`}
            data-ui
          >
            {t("Entrar de novo", "Sign in again", "Iniciar sesión de nuevo")}
          </Link>
        </>
      ) : refusal.kind === "missing" ? (
        t(
          "Este aplicativo não está mais na sua conta: talvez já tenha sido excluído em outra aba. Recarregue a página.",
          "This app is no longer on your account: it may already have been deleted in another tab. Reload the page.",
          "Esta aplicación ya no está en tu cuenta: quizá ya se eliminó en otra pestaña. Recarga la página.",
        )
      ) : refusal.kind === "busy" ? (
        refusal.retryAfter ? (
          t(
            `Muitas tentativas seguidas. Tente de novo em ${waitWords(refusal.retryAfter, lang)}.`,
            `Too many attempts in a row. Try again in ${waitWords(refusal.retryAfter, lang)}.`,
            `Demasiados intentos seguidos. Inténtalo de nuevo en ${waitWords(refusal.retryAfter, lang)}.`,
          )
        ) : (
          t(
            "Muitas tentativas seguidas. Espere um pouco e tente de novo.",
            "Too many attempts in a row. Wait a little and try again.",
            "Demasiados intentos seguidos. Espera un poco e inténtalo de nuevo.",
          )
        )
      ) : refusal.kind === "network" ? (
        t(
          "A conexão caiu antes da resposta. Confira a internet e tente de novo.",
          "The connection dropped before the answer. Check your internet and try again.",
          "La conexión se cayó antes de la respuesta. Revisa tu internet e inténtalo de nuevo.",
        )
      ) : (
        <>
          {refusal.kind === "server"
            ? t(
                "O servidor não conseguiu excluir o aplicativo agora. Tente de novo em instantes.",
                "The server could not delete the app just now. Try again in a moment.",
                "El servidor no pudo eliminar la aplicación ahora. Inténtalo de nuevo en un momento.",
              )
            : t(
                "O servidor recusou a exclusão do aplicativo.",
                "The server refused to delete the app.",
                "El servidor rechazó la eliminación de la aplicación.",
              )}
          {refusal.said && (
            <span className="mt-1 block text-12">
              {t("Código do erro", "Error code", "Código del error")}{" "}
              <code className="font-mono">{refusal.said}</code>
            </span>
          )}
        </>
      )}
    </p>
  );
}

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
  const [deleteRefusal, setDeleteRefusal] = useState<AppDeleteRefusal | null>(
    null,
  );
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
    } catch (reason) {
      setDeleting(false);
      // Said inside the dialog, which stays open: the form's own error line
      // sits behind it.
      setDeleteRefusal(appDeleteRefusal(reason));
      return;
    }
    // Outside the try: once the app is gone, nothing after it is a refusal.
    forgetApp(app.id);
    router.push(`/${lang}/developers/applications`);
  }

  const maxMegabytes = Math.round(MAX_IMAGE_INPUT_BYTES / (1024 * 1024));
  const iconRules = [
    t(
      "Quadrada, na proporção 1:1",
      "Square, a 1:1 ratio",
      "Cuadrada, en proporción 1:1",
    ),
    t("Pelo menos 512 × 512", "At least 512 × 512", "Al menos 512 × 512"),
    t(
      "PNG, JPEG, WebP, GIF ou AVIF",
      "PNG, JPEG, WebP, GIF or AVIF",
      "PNG, JPEG, WebP, GIF o AVIF",
    ),
    t(
      `Até ${maxMegabytes} MB`,
      `Up to ${maxMegabytes} MB`,
      `Hasta ${maxMegabytes} MB`,
    ),
  ];

  return (
    <div className="flex flex-col gap-10">
      {/* No box around the form: the page is its surface, the icon on the
          left with what it must be, the words on the right. */}
      <form className="flex flex-col gap-8" onSubmit={save}>
        <div className="grid gap-8 md:grid-cols-[minmax(0,200px)_minmax(0,1fr)] lg:grid-cols-[minmax(0,232px)_minmax(0,1fr)] lg:gap-12">
          <div className="flex flex-col items-start gap-4" data-app-icon-column>
            <span className={portalLabel}>{t("Ícone", "Icon", "Ícono")}</span>
            <AppIcon name={name || app.name} iconUrl={icon} size={128} />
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
            <ul
              className="m-0 flex list-none flex-col gap-1 p-0 text-12 leading-snug text-muted"
              aria-label={t(
                "O que o ícone precisa ter",
                "What the icon must be",
                "Lo que debe tener el ícono",
              )}
            >
              {iconRules.map((rule) => (
                <li key={rule} className="flex items-baseline gap-2">
                  <span
                    className="size-1 flex-none translate-y-[-0.2em] rounded-full bg-muted"
                    aria-hidden
                  />
                  {rule}
                </li>
              ))}
            </ul>
          </div>

          <div className="flex min-w-0 flex-col gap-6">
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
              <span>
                {t("Descrição", "Description", "Descripción")}{" "}
                <span className="font-normal text-muted">
                  {t(
                    "(máximo de 400 caracteres)",
                    "(up to 400 characters)",
                    "(máximo de 400 caracteres)",
                  )}
                </span>
              </span>
              <span className="-mt-1 text-12 font-normal text-muted">
                {t(
                  "Uma ou duas frases sobre o que o aplicativo faz e para quem é.",
                  "A sentence or two on what the app does and who it is for.",
                  "Una o dos frases sobre qué hace la aplicación y para quién es.",
                )}
              </span>
              <textarea
                className={cn(portalInput, "min-h-20 py-3 leading-relaxed")}
                value={description}
                maxLength={400}
                onChange={(event) => setDescription(event.target.value)}
                placeholder={t(
                  "Ex.: um bot do Discord que mostra o que estou jogando.",
                  "E.g. a Discord bot that shows what I am playing.",
                  "Ej.: un bot de Discord que muestra a qué estoy jugando.",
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
                  className={cn(portalSecondary, "min-h-10 flex-none px-3")}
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
                  <span className="max-sm:hidden" aria-hidden>
                    {copied
                      ? t("Copiado", "Copied", "Copiado")
                      : t("Copiar", "Copy", "Copiar")}
                  </span>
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
        className="flex flex-col gap-4 rounded-16 border border-danger/30 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6"
        aria-labelledby="app-delete"
      >
        <div className="flex max-w-[560px] flex-col gap-1.5">
          <h2 id="app-delete" className={portalSectionTitle}>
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
            <Dialog.Overlay className={dialogBackdropClass()} />
            <Dialog.Content
              className={dialogPopupClass({ size: "sm", tone: "danger" })}
            >
              <div className="min-w-0">
                <Dialog.Title className={cn(dialogTitleClass, "wrap-anywhere")}>
                  {t(
                    `Excluir ${app.name}?`,
                    `Delete ${app.name}?`,
                    `¿Eliminar ${app.name}?`,
                  )}
                </Dialog.Title>
                <Dialog.Description className={dialogDescriptionClass}>
                  {t(
                    "As chaves deste aplicativo param de funcionar na hora. Digite o nome do aplicativo para confirmar.",
                    "This app's keys stop working at once. Type the app's name to confirm.",
                    "Las llaves de esta aplicación dejan de funcionar al instante. Escribe el nombre de la aplicación para confirmar.",
                  )}
                </Dialog.Description>
              </div>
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
              {deleteRefusal && (
                <AppDeleteRefusalNote
                  lang={lang}
                  appId={app.id}
                  refusal={deleteRefusal}
                />
              )}
              <div className={dialogFooterClass}>
                <Dialog.Close asChild>
                  <button type="button" className={dialogActionClass()} data-ui>
                    {t("Cancelar", "Cancel", "Cancelar")}
                  </button>
                </Dialog.Close>
                <button
                  type="button"
                  className={dialogActionClass({ tone: "danger" })}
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
