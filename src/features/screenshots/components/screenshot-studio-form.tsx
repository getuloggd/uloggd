"use client";

import {
  SensitiveFlagField,
  SpoilerFlagField,
} from "@/components/shared/spoiler-flag-field";
import type { Visibility } from "@/features/privacy/visibility";
import { VisibilitySelect } from "@/components/shared/visibility-select";
import { dialogActionClass } from "@/components/ui/dialog-skin";

import { ImagePlus, LoaderCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { viewerFetch } from "@/shared/api/viewer-fetch";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  MAX_IMAGE_SOURCE_BYTES,
  prepareImageUpload,
} from "@/features/media/prepare-image-upload";
import { isAnimatedImage } from "@/features/media/image-animation";
import {
  ScreeningDialog,
  useImageScreening,
} from "@/features/media/components/image-screening";
import {
  CommunityScopeSelect,
  type CommunityScope,
} from "@/components/shared/community-scope-select";
import { requestXpRefresh } from "@/features/profile/xp-feedback";
import { getMediaUrl } from "@/features/media/media-url";
import { useComposerDraft } from "@/features/drafts/components/use-composer-draft";
import { SaveDraftButton } from "@/features/drafts/components/save-draft-button";
import type { ComposerDraft } from "@/features/drafts/drafts";
import { ShotDescriptionField, ShotSelectField } from "./screenshot-fields";

/** What a screenshot draft keeps besides its picture, which the server holds. */
export type ScreenshotDraftPayload = {
  description: string;
  visibility: Visibility;
  spoilers: boolean;
  sensitive: boolean;
  commentsScope: CommunityScope;
};

/** What the picker takes, and so what a drop or a paste may bring in. */
const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"];

/** The words for a failed publish, by the code the upload or the server gave. */
function publishError(code: string, lang: UiLang) {
  switch (code) {
    case "busy":
      return tri(
        lang,
        "Estamos processando muitas imagens agora. Tente de novo em alguns segundos.",
        "We are processing too many images right now. Try again in a few seconds.",
        "Estamos procesando muchas imágenes ahora. Inténtalo de nuevo en unos segundos.",
      );
    case "rate_limited":
      return tri(
        lang,
        "Você atingiu o limite temporário de publicações.",
        "You reached the temporary publishing limit.",
        "Alcanzaste el límite temporal de publicaciones.",
      );
    case "animated_image_unsupported":
      return animatedMessage(lang);
    case "invalid_image":
    case "transport_too_large":
      return tri(
        lang,
        "Não foi possível processar esta imagem. Tente outra captura.",
        "Could not process this image. Try another screenshot.",
        "No se pudo procesar esta imagen. Prueba otra captura.",
      );
    case "screening_unavailable":
      return tri(
        lang,
        "A verificação da imagem está indisponível. Tente de novo antes de publicar.",
        "Image screening is unavailable. Try again before publishing.",
        "La revisión de la imagen no está disponible. Inténtalo de nuevo antes de publicar.",
      );
    case "service_unavailable":
      return tri(
        lang,
        "O serviço está temporariamente indisponível. Tente novamente.",
        "The service is temporarily unavailable. Try again.",
        "El servicio no está disponible temporalmente. Inténtalo de nuevo.",
      );
    default:
      return tri(
        lang,
        "Não foi possível publicar a captura.",
        "Could not publish the screenshot.",
        "No se pudo publicar la captura.",
      );
  }
}

function animatedMessage(lang: UiLang) {
  return tri(
    lang,
    "Imagens animadas não são aceitas. Escolha uma imagem parada.",
    "Animated images are not accepted. Choose a still image.",
    "No se aceptan imágenes animadas. Elige una imagen fija.",
  );
}

/**
 * Publishing a capture: the picture, what was happening, who sees it, who
 * may comment, and the two marks.
 *
 * The picture comes in the way a screenshot is usually at hand: picked from
 * the files, dropped on the box, or pasted (the system's capture tool puts
 * it on the clipboard). A paste into the description is the description's;
 * only a paste elsewhere in the form is taken as the picture. Every way in
 * goes through `pick`, so a dropped GIF or a 30 MB file is refused with the
 * same words as a picked one.
 */
export function ScreenshotStudioForm({
  game,
  lang,
  onCancel,
  draft = null,
}: {
  game: { id: number; slug: string; name: string };
  lang: UiLang;
  onCancel: () => void;
  draft?: ComposerDraft<ScreenshotDraftPayload> | null;
}) {
  const t = uiText(lang);
  const router = useRouter();
  const from = draft?.payload;
  const [image, setImage] = useState<File | null>(null);
  // The picture a saved draft already holds, processed and screened. A new
  // file replaces it; until then publishing uses this one.
  const [storedImage, setStoredImage] = useState(draft?.image_url ?? null);
  // Whether the file on screen has been handed to the draft yet.
  const [imageInDraft, setImageInDraft] = useState(Boolean(draft?.image_url));
  const [description, setDescription] = useState(from?.description ?? "");
  const [visibility, setVisibility] = useState<Visibility>(
    from?.visibility ?? "PUBLIC",
  );
  const [spoilers, setSpoilers] = useState(from?.spoilers ?? false);
  const [sensitive, setSensitive] = useState(from?.sensitive ?? false);
  // Whether the automatic check is what set the flag. Cleared the moment the
  // author touches the box, so an override is recorded as theirs.
  const [sensitiveAuto, setSensitiveAuto] = useState(false);
  const screening = useImageScreening();
  const [commentsScope, setCommentsScope] = useState<CommunityScope>(
    from?.commentsScope ?? "EVERYONE",
  );
  const drafts = useComposerDraft<ScreenshotDraftPayload>({
    kind: "screenshot",
    game,
    initial: draft,
  });
  const [draftImageFailed, setDraftImageFailed] = useState(false);
  // A file is being dragged over the box: it says it will take it.
  const [dragging, setDragging] = useState(false);

  /**
   * Saves the fields, then the picture if it has not gone yet. The picture is
   * uploaded to the draft by the same pipeline publishing uses, so a draft
   * reopened on another device has it, already checked.
   */
  async function saveDraft() {
    setDraftImageFailed(false);
    const saved = await drafts.save(
      description.trim().slice(0, 80) || game.name,
      { description, visibility, spoilers, sensitive, commentsScope },
    );
    if (!saved || !image || imageInDraft) return;
    try {
      const body = new FormData();
      body.set(
        "image",
        await prepareImageUpload(image, { name: "screenshot.webp" }),
      );
      const response = await viewerFetch(
        `/api/drafts/${saved.public_id}/image`,
        {
          method: "POST",
          body,
        },
      );
      if (!response.ok) throw new Error("upload");
      const stored = (await response.json()) as { image_url: string };
      setStoredImage(stored.image_url);
      setImageInDraft(true);
    } catch {
      setDraftImageFailed(true);
    }
  }
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const local = useMemo(
    () => (image ? URL.createObjectURL(image) : null),
    [image],
  );
  const preview = local ?? (storedImage ? getMediaUrl(storedImage) : null);
  useEffect(
    () => () => {
      if (local) URL.revokeObjectURL(local);
    },
    [local],
  );
  const publishable = Boolean(image) || Boolean(drafts.draft && storedImage);

  /** Takes a picture however it arrived: picked, dropped or pasted. */
  async function pick(selected: File | null) {
    if (!selected || pending) return false;
    if (!ACCEPTED_TYPES.includes(selected.type)) {
      setError(
        tri(
          lang,
          "Esse formato não é aceito. Use JPG, PNG, WebP ou AVIF.",
          "That format is not accepted. Use JPG, PNG, WebP or AVIF.",
          "Ese formato no se acepta. Usa JPG, PNG, WebP o AVIF.",
        ),
      );
      return false;
    }
    if (selected.size > MAX_IMAGE_SOURCE_BYTES) {
      setError(
        tri(
          lang,
          "Imagem muito grande.",
          "Image is too large.",
          "La imagen es demasiado grande.",
        ),
      );
      return false;
    }
    // An animated WebP or AVIF is refused at publish; said now, before the
    // author writes a description for a picture that cannot go up.
    if (await isAnimatedImage(selected)) {
      setError(animatedMessage(lang));
      return false;
    }
    setError(null);
    setImage(selected);
    setImageInDraft(false);
    drafts.touched();
    setSensitive(false);
    setSensitiveAuto(false);
    // Runs on the picked file, in this browser, before anything is
    // uploaded. A failure reports itself rather than passing silently,
    // so nobody is told their picture is fine when nothing looked.
    void screening.screen(selected).then((result) => {
      if (!result.sensitive) return;
      setSensitive(true);
      setSensitiveAuto(true);
    });
    return true;
  }

  // The paste listener is the document's, so a capture pasted right after
  // the dialog opens (focus on its first control, not in a field) still
  // arrives; it reads the latest `pick` from here rather than being added
  // again on every render.
  const pickRef = useRef(pick);
  useEffect(() => {
    pickRef.current = pick;
  });
  useEffect(() => {
    function paste(event: ClipboardEvent) {
      const target = event.target as Element | null;
      // Text pasted into the description, or any other field, is text.
      if (
        target?.closest?.(
          'textarea, input:not([type="file"]), [contenteditable=""], [contenteditable="true"]',
        )
      )
        return;
      const file = [...(event.clipboardData?.items ?? [])]
        .find((item) => item.kind === "file" && item.type.startsWith("image/"))
        ?.getAsFile();
      if (!file) return;
      event.preventDefault();
      void pickRef.current(file);
    }
    document.addEventListener("paste", paste);
    return () => document.removeEventListener("paste", paste);
  }, []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!publishable || pending) return;
    setPending(true);
    setError(null);
    const body = new FormData();
    // A draft whose picture is already stored sends the draft rather than
    // the file; a newly picked file is sent and wins.
    if (drafts.draft) body.set("draft", drafts.draft.public_id);
    body.set("gameId", String(game.id));
    body.set("gameSlug", game.slug);
    body.set("description", description);
    body.set("visibility", visibility);
    body.set("spoilers", String(spoilers));
    body.set("sensitive", String(sensitive));
    body.set("sensitiveAuto", String(sensitiveAuto));
    body.set("commentsScope", commentsScope);
    try {
      if (image && !(imageInDraft && drafts.draft))
        body.set(
          "image",
          await prepareImageUpload(image, { name: "screenshot.webp" }),
        );
      const response = await viewerFetch("/api/screenshots", {
        method: "POST",
        body,
      });
      const payload = (await response.json()) as {
        id?: string;
        error?: string;
      };
      if (!response.ok || !payload.id)
        throw new Error(
          response.status === 503 && payload.error === "busy"
            ? "busy"
            : payload.error,
        );
      requestXpRefresh();
      // Publishing with the draft clears it on the server; publishing a new
      // file leaves a draft behind, so it is cleared here.
      if (drafts.draft && !imageInDraft) void drafts.clear();
      router.push(`/${lang}/shot/${payload.id}`);
    } catch (reason) {
      setError(
        publishError(
          reason instanceof Error ? reason.message : "unknown",
          lang,
        ),
      );
      setPending(false);
    }
  }

  const footerButton = "max-sm:flex-1";
  return (
    <form
      className="grid min-h-0 gap-4 overflow-y-auto p-3 sm:p-5"
      onSubmit={submit}
    >
      <label
        className={cn(
          "relative grid min-h-60 cursor-pointer place-items-center overflow-hidden rounded-12 border border-dashed border-field bg-inset text-dim sm:min-h-75",
          "transition-colors duration-(--motion-quick) hover:border-field-hover hover:bg-hover",
          "has-[:focus-visible]:outline-solid has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand",
          "data-dragging:border-solid data-dragging:border-brand data-dragging:bg-brand-wash",
          pending && "cursor-not-allowed opacity-70",
        )}
        data-filled={Boolean(preview) || undefined}
        data-dragging={dragging || undefined}
        onDragEnter={(event) => {
          if (pending || !event.dataTransfer.types.includes("Files")) return;
          event.preventDefault();
          setDragging(true);
        }}
        onDragOver={(event) => {
          if (pending || !event.dataTransfer.types.includes("Files")) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
          setDragging(true);
        }}
        onDragLeave={(event) => {
          // Leaving for a child of the box is still over the box.
          if (!event.currentTarget.contains(event.relatedTarget as Node | null))
            setDragging(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          const file = [...event.dataTransfer.files].find((candidate) =>
            candidate.type.startsWith("image/"),
          );
          void pick(file ?? event.dataTransfer.files[0] ?? null);
        }}
      >
        {preview ? (
          // Blob previews are local and cannot use the Next image optimizer.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={preview}
            alt=""
            className={cn(
              "block max-h-[52dvh] w-full object-contain transition-opacity duration-(--motion-quick)",
              dragging && "opacity-35",
            )}
          />
        ) : (
          <span className="grid justify-items-center gap-2 p-4 text-center">
            <ImagePlus size={28} aria-hidden className="text-brand-bright" />
            <strong className="text-13 font-semibold text-fg">
              {dragging
                ? tri(
                    lang,
                    "Solte para usar esta imagem",
                    "Drop to use this picture",
                    "Suelta para usar esta imagen",
                  )
                : tri(
                    lang,
                    "Escolher captura",
                    "Choose screenshot",
                    "Elegir captura",
                  )}
            </strong>
            {/* Dragging and pasting are a computer's ways in; a phone picks
                from its gallery. */}
            <span className="hidden text-11 text-muted pointer-fine:inline">
              {tri(
                lang,
                "Arraste uma imagem para cá ou cole uma captura",
                "Drag a picture here or paste a screenshot",
                "Arrastra una imagen aquí o pega una captura",
              )}
            </span>
            <small className="text-10 text-muted">
              {tri(
                lang,
                "JPG, PNG, WebP ou AVIF, até 15 MB",
                "JPG, PNG, WebP or AVIF, up to 15 MB",
                "JPG, PNG, WebP o AVIF, hasta 15 MB",
              )}
            </small>
          </span>
        )}
        {preview && dragging && (
          <span className="absolute inset-0 grid place-items-center p-4 text-center text-13 font-semibold text-fg">
            {tri(
              lang,
              "Solte para trocar a imagem",
              "Drop to replace the picture",
              "Suelta para cambiar la imagen",
            )}
          </span>
        )}
        <input
          type="file"
          className="sr-only"
          accept={ACCEPTED_TYPES.join(",")}
          disabled={pending}
          aria-label={
            preview
              ? tri(
                  lang,
                  "Trocar captura",
                  "Replace screenshot",
                  "Cambiar captura",
                )
              : tri(
                  lang,
                  "Escolher captura",
                  "Choose screenshot",
                  "Elegir captura",
                )
          }
          onChange={(event) => {
            const input = event.currentTarget;
            void pick(input.files?.[0] ?? null).then((taken) => {
              if (!taken) input.value = "";
            });
          }}
        />
      </label>
      <ShotDescriptionField
        id="screenshot-description"
        label={t.description}
        value={description}
        disabled={pending}
        onChange={setDescription}
        placeholder={tri(
          lang,
          "O que estava acontecendo nesse momento?",
          "What was happening in this moment?",
          "¿Qué estaba pasando en este momento?",
        )}
      />
      <div className="grid gap-3 sm:grid-cols-2 sm:items-end">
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
        <SpoilerFlagField
          lang={lang}
          kind="screenshot"
          checked={spoilers}
          onCheckedChange={setSpoilers}
        />
        <SensitiveFlagField
          lang={lang}
          checked={sensitive}
          onCheckedChange={(next) => {
            setSensitive(next);
            // Once someone decides for themselves, the flag stops being the
            // check's and the row should say so.
            setSensitiveAuto(false);
          }}
        />
        <ScreeningDialog
          state={screening.state}
          lang={lang}
          outcome="marks"
          onClose={screening.reset}
        />
      </div>
      {error && (
        <p className="m-0 text-12 text-danger" role="alert">
          {error}
        </p>
      )}
      {draftImageFailed && (
        <p className="m-0 text-12 text-danger" role="alert">
          {tri(
            lang,
            "O texto do rascunho foi salvo, mas a imagem não. Tente salvar de novo.",
            "The draft's text was saved but its image was not. Try saving again.",
            "El texto del borrador se guardó, pero la imagen no. Intenta guardar de nuevo.",
          )}
        </p>
      )}
      {/* Pinned to the dialog's foot while the form scrolls, reaching its
          edges through the form's own padding. */}
      <footer className="sticky -bottom-3 z-2 -mx-3 -mb-3 flex flex-wrap items-center justify-end gap-2 border-t border-line bg-raised px-3 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))] sm:-bottom-5 sm:-mx-5 sm:-mb-5 sm:px-5">
        <button
          type="button"
          onClick={onCancel}
          disabled={pending}
          data-ui
          className={dialogActionClass({
            tone: "neutral",
            className: footerButton,
          })}
        >
          {t.cancel}
        </button>
        <SaveDraftButton
          lang={lang}
          state={drafts.state}
          disabled={pending}
          onSave={() => void saveDraft()}
          className={dialogActionClass({ tone: "neutral" })}
        />
        <button
          type="submit"
          disabled={!publishable || pending}
          aria-busy={pending}
          data-ui
          className={dialogActionClass({
            tone: "primary",
            className: footerButton,
          })}
        >
          {pending && <LoaderCircle className="spin" size={15} aria-hidden />}
          {pending
            ? tri(lang, "Publicando…", "Publishing…", "Publicando…")
            : tri(
                lang,
                "Publicar captura",
                "Publish screenshot",
                "Publicar captura",
              )}
        </button>
      </footer>
    </form>
  );
}
