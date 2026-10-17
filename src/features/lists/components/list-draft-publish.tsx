"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FilePen, LoaderCircle, Send } from "lucide-react";
import { api, settle } from "@/shared/api/api-client";
import { VisibilitySelect } from "@/components/shared/visibility-select";
import type { Visibility } from "@/features/privacy/visibility";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * The bar across a draft list's page, for its owner.
 *
 * A draft is private until it is published, so this is where the list's
 * visibility is finally chosen: it is the only thing that differs between
 * the draft and the published list, and the only decision publishing needs.
 */
export function ListDraftPublish({
  listId,
  lang,
}: {
  listId: string;
  lang: UiLang;
}) {
  const router = useRouter();
  const [visibility, setVisibility] = useState<Visibility>("PUBLIC");
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function publish() {
    if (pending) return;
    setPending(true);
    setFailed(false);
    const { error } = await settle(
      api.patch<{ data: unknown }>(`/lists/${listId}`, {
        draft: false,
        visibility,
      }),
    );
    if (error) {
      setFailed(true);
      setPending(false);
      return;
    }
    router.refresh();
  }

  return (
    <section
      className="list-draft-bar"
      aria-label={tri(lang, "Rascunho", "Draft", "Borrador")}
    >
      <p>
        <FilePen size={15} aria-hidden />
        <span>
          <strong>{tri(lang, "Rascunho", "Draft", "Borrador")}</strong>
          {tri(
            lang,
            "Só você vê esta lista até publicar.",
            "Only you can see this list until you publish it.",
            "Solo tú ves esta lista hasta publicarla.",
          )}
        </span>
      </p>
      <div>
        {/* Beside one button rather than filling a form row: 168px at the
            button's 38px, and sharing the row with it on a phone. */}
        <VisibilitySelect
          value={visibility}
          onChange={setVisibility}
          lang={lang}
          className="h-9.5 min-h-9.5 w-42 max-[601px]:w-auto max-[601px]:flex-1"
        />
        <button
          type="button"
          className="list-draft-publish-button"
          onClick={() => void publish()}
          disabled={pending}
        >
          {pending ? (
            <LoaderCircle className="spin" size={14} aria-hidden />
          ) : (
            <Send size={14} aria-hidden />
          )}
          {tri(lang, "Publicar lista", "Publish list", "Publicar lista")}
        </button>
      </div>
      {failed && (
        <small role="alert">
          {tri(
            lang,
            "Não deu para publicar agora.",
            "It could not be published right now.",
            "No se pudo publicar ahora.",
          )}
        </small>
      )}
    </section>
  );
}
