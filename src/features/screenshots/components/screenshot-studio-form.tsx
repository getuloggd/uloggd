"use client";

import { Checkbox } from "@/components/ui/checkbox";
import type { Visibility } from "@/features/privacy/visibility";
import { VisibilitySelect } from "@/components/shared/visibility-select";

import { EyeOff, ImagePlus, LoaderCircle, ShieldAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { viewerFetch } from "@/shared/api/viewer-fetch";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import {
  MAX_IMAGE_SOURCE_BYTES,
  prepareImageUpload,
} from "@/features/media/prepare-image-upload";
import {
  ScreeningDialog,
  useImageScreening,
} from "@/features/media/components/image-screening";
import { CommunityTextArea } from "@/features/comments/components/comment-parts";
import {
  CommunityScopeSelect,
  type CommunityScope,
} from "@/components/shared/community-scope-select";
import { requestXpRefresh } from "@/features/profile/xp-feedback";
import { getMediaUrl } from "@/features/media/media-url";
import { useComposerDraft } from "@/features/drafts/components/use-composer-draft";
import { SaveDraftButton } from "@/features/drafts/components/save-draft-button";
import type { ComposerDraft } from "@/features/drafts/drafts";

/** What a screenshot draft keeps besides its picture, which the server holds. */
export type ScreenshotDraftPayload = {
  description: string;
  visibility: Visibility;
  spoilers: boolean;
  sensitive: boolean;
  commentsScope: CommunityScope;
};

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
      const code = reason instanceof Error ? reason.message : "unknown";
      setError(
        code === "busy"
          ? tri(
              lang,
              "Estamos processando muitas imagens agora. Tente de novo em alguns segundos.",
              "We are processing too many images right now. Try again in a few seconds.",
              "Estamos procesando muchas imágenes ahora. Inténtalo de nuevo en unos segundos.",
            )
          : code === "rate_limited"
            ? tri(
                lang,
                "Você atingiu o limite temporário de publicações.",
                "You reached the temporary publishing limit.",
                "Alcanzaste el límite temporal de publicaciones.",
              )
            : code === "invalid_image" || code === "transport_too_large"
              ? tri(
                  lang,
                  "Não foi possível processar esta imagem. Tente outra captura.",
                  "Could not process this image. Try another screenshot.",
                  "No se pudo procesar esta imagen. Prueba otra captura.",
                )
              : code === "screening_unavailable"
                ? tri(
                    lang,
                    "A verificação da imagem está indisponível. Tente de novo antes de publicar.",
                    "Image screening is unavailable. Try again before publishing.",
                    "La revisión de la imagen no está disponible. Inténtalo de nuevo antes de publicar.",
                  )
                : code === "service_unavailable"
                  ? tri(
                      lang,
                      "O serviço está temporariamente indisponível. Tente novamente.",
                      "The service is temporarily unavailable. Try again.",
                      "El servicio no está disponible temporalmente. Inténtalo de nuevo.",
                    )
                  : tri(
                      lang,
                      "Não foi possível publicar a captura.",
                      "Could not publish the screenshot.",
                      "No se pudo publicar la captura.",
                    ),
      );
      setPending(false);
    }
  }

  return (
    <form className="screenshot-studio" onSubmit={submit}>
      <label className="screenshot-dropzone" data-filled={Boolean(preview)}>
        {preview ? (
          // Blob previews are local and cannot use the Next image optimizer.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={preview} alt="" />
        ) : (
          <span>
            <ImagePlus size={28} />
            <strong>
              {tri(
                lang,
                "Escolher captura",
                "Choose screenshot",
                "Elegir captura",
              )}
            </strong>
            <small>JPG, PNG ou WebP · 15 MB</small>
          </span>
        )}
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp,image/avif"
          disabled={pending}
          onChange={(event) => {
            const selected = event.target.files?.[0] ?? null;
            if (selected && selected.size > MAX_IMAGE_SOURCE_BYTES) {
              setError(
                tri(
                  lang,
                  "Imagem muito grande.",
                  "Image is too large.",
                  "La imagen es demasiado grande.",
                ),
              );
              event.target.value = "";
              return;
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
          }}
        />
      </label>
      <CommunityTextArea
        className="profile-comment-composer screenshot-description"
        id="screenshot-description"
        label={t.description}
        value={description}
        maxLength={2200}
        rows={4}
        placeholder={tri(
          lang,
          "O que estava acontecendo nesse momento?",
          "What was happening in this moment?",
          "¿Qué estaba pasando en este momento?",
        )}
        onChange={setDescription}
      />
      <div className="screenshot-options">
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
        <label className="screenshot-spoiler">
          <Checkbox checked={spoilers} onCheckedChange={setSpoilers} />
          <ShieldAlert size={16} />
          <span>{t.containsSpoilers}</span>
        </label>
        <label className="screenshot-spoiler">
          <Checkbox
            checked={sensitive}
            onCheckedChange={(next) => {
              setSensitive(next);
              // Once someone decides for themselves, the flag stops being the
              // check's and the row should say so.
              setSensitiveAuto(false);
            }}
          />
          <EyeOff size={16} />
          <span>
            {tri(
              lang,
              "Conteúdo sensível",
              "Sensitive content",
              "Contenido sensible",
            )}
          </span>
        </label>
        <ScreeningDialog
          state={screening.state}
          lang={lang}
          outcome="marks"
          onClose={screening.reset}
        />
      </div>
      {error && (
        <p className="social-form-error" role="alert">
          {error}
        </p>
      )}
      {draftImageFailed && (
        <p className="social-form-error" role="alert">
          {tri(
            lang,
            "O texto do rascunho foi salvo, mas a imagem não. Tente salvar de novo.",
            "The draft's text was saved but its image was not. Try saving again.",
            "El texto del borrador se guardó, pero la imagen no. Intenta guardar de nuevo.",
          )}
        </p>
      )}
      <footer>
        <button type="button" onClick={onCancel} disabled={pending}>
          {t.cancel}
        </button>
        <SaveDraftButton
          lang={lang}
          state={drafts.state}
          disabled={pending}
          onSave={() => void saveDraft()}
        />
        <button
          type="submit"
          disabled={!publishable || pending}
          aria-busy={pending}
        >
          {pending && <LoaderCircle className="spin" size={15} />}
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
