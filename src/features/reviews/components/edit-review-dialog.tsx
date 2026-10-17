"use client";

import * as Dialog from "@/components/ui/dialog";
import {
  reviewStudioDialogClass,
  reviewStudioHeaderClass,
  reviewStudioTitleClass,
} from "@/features/reviews/review-studio-dialog";
import { dialogBackdropClass } from "@/components/ui/dialog-skin";
import { EditorDialogHeader } from "@/components/shared/editor-dialog";
import { useRouter } from "next/navigation";
import { api, settle } from "@/shared/api/api-client";
import { useState } from "react";
import type { SocialEntry } from "@/features/activity/types";
import type { CommunityScope } from "@/components/shared/community-scope-select";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import {
  ReviewStudioForm,
  type ReviewFormInitial,
  type ReviewFields,
} from "./review-studio-form";
import { slugTitle } from "@/shared/utils/slug-title";

export function EditReviewDialog({
  entry,
  lang,
  open,
  onOpenChange,
}: {
  entry: SocialEntry;
  lang: UiLang;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = uiText(lang);
  const router = useRouter();
  const [pending, setPending] = useState(false);

  const initial: ReviewFormInitial = {
    rating: typeof entry.rating === "number" ? entry.rating : null,
    ratingMode: entry.ratingMode ?? "stars_5",
    recommended: entry.recommended ?? null,
    content: entry.content ?? "",
    spoilers: entry.spoilers,
    visibility: entry.visibility,
    title: entry.title ?? "",
    mastered: entry.mastered ?? false,
    replay: entry.replay ?? false,
    startedOn: entry.startedOn ?? "",
    finishedOn: entry.finishedOn ?? "",
    platform: entry.platform ?? "",
    journeyId: entry.journeyId ?? null,
    commentsScope: entry.commentsScope ?? "EVERYONE",
    aspects: (entry.aspects ?? []).map((aspect, index) => ({
      id: `${entry.id}-${index}`,
      label: aspect.label,
      rating: aspect.rating,
      note: aspect.note ?? "",
      custom: Boolean(aspect.custom),
    })),
  };

  async function perform(fields: ReviewFields, commentsScope: CommunityScope) {
    setPending(true);
    const { error } = await settle(
      api.patch<{ data: unknown }>(`/reviews/${entry.id}`, {
        comments_scope: commentsScope,
        ...fields,
      }),
    );
    if (!error) {
      router.refresh();
      window.setTimeout(() => onOpenChange(false), 420);
    }
    setPending(false);
    return !error;
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!pending) onOpenChange(next);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={dialogBackdropClass()} />
        <Dialog.Content
          className={reviewStudioDialogClass}
          aria-describedby={undefined}
        >
          <EditorDialogHeader
            kicker={tri(
              lang,
              "Editar avaliação",
              "Edit review",
              "Editar reseña",
            )}
            title={entry.game?.name ?? slugTitle(entry.gameSlug)}
            closeLabel={t.close}
            disabled={pending}
            className={reviewStudioHeaderClass}
            titleClassName={reviewStudioTitleClass}
          />
          <ReviewStudioForm
            lang={lang}
            platforms={entry.platform ? [entry.platform] : []}
            journeyOptions={
              entry.journeyId
                ? [
                    {
                      id: entry.journeyId,
                      title:
                        entry.journeyTitle ??
                        tri(lang, "Jornada", "Journey", "Recorrido"),
                    },
                  ]
                : []
            }
            initial={initial}
            submitLabel={tri(
              lang,
              "Salvar alterações",
              "Save changes",
              "Guardar cambios",
            )}
            busyLabel={t.saving}
            successLabel={tri(
              lang,
              "Avaliação atualizada.",
              "Review updated.",
              "Reseña actualizada.",
            )}
            onPerform={perform}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
