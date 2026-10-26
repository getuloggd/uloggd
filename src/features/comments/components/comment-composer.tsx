"use client";

import { LoaderCircle, Send } from "lucide-react";
import type { ReactNode } from "react";
import { CompactField } from "@/components/shared/rich-text/compact-field";
import { SpoilerFlagField } from "@/components/shared/spoiler-flag-field";
import { tri, uiText } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  commentSave,
  commentSendable,
  commentSubmitClass,
  useCommentSave,
} from "./comment-parts";
import { commentComposerClass } from "./comment-thread-classes";
import { gifFormParts } from "./gif-button";
import type { CommentController } from "./use-comment-thread";

/**
 * The form a conversation starts from, under its heading: the comment
 * field, the author's spoiler mark and Comentar. On the comment page it
 * answers the opened comment (`parentId`), under its own words.
 * `profile-comment-composer` stays as the specs' hook.
 *
 * The GIF button sits beside the emoji button, in a build with KLIPY's
 * key, and the GIF picked under the field; with one attached the comment
 * may go without words, and it is sent with them (`gifField("draft")`).
 * `tools` are more controls for what the comment carries, beside the
 * spoiler mark, and `attachment` what else is attached, under the field.
 *
 * `narrowSubmit` is for a box narrower than its row of spoiler mark,
 * counter and button: the comment page's, inside its panel, is 266px on a
 * 320px phone and the row takes 290px with "Responder" (297px in Spanish),
 * so the button wrapped onto a line of its own at the left. Below 19rem the
 * button shows its icon alone and stays at the row's end, its word kept for
 * screen readers; a review's box, 30px wider, keeps "Comentar".
 */
export function CommentComposer({
  controller,
  id,
  parentId = null,
  label,
  placeholder,
  submitLabel,
  tools,
  attachment,
  narrowSubmit = false,
  className,
}: {
  controller: CommentController;
  /** The field's id, unique on the page. */
  id: string;
  /** The comment this answers; none for a new conversation. */
  parentId?: string | null;
  label?: ReactNode;
  placeholder?: string;
  submitLabel?: string;
  tools?: ReactNode;
  attachment?: ReactNode;
  narrowSubmit?: boolean;
  className?: string;
}) {
  const { lang, pending } = controller;
  const t = uiText(lang);
  const save = useCommentSave();
  const sending = pending === "create";
  const gif = controller.gifField("draft");
  const gifParts = gifFormParts({
    field: gif,
    lang,
    text: controller.draft,
    disabled: sending,
  });
  return (
    <form
      className={cn(
        "profile-comment-composer",
        commentComposerClass,
        narrowSubmit && "@container/composer",
        className,
      )}
      onSubmit={(event) => {
        event.preventDefault();
        const result = commentSave(save, controller.draft);
        if (result.ok) void controller.submitDraft(result.text, parentId);
      }}
    >
      <CompactField
        id={id}
        dialect="comment"
        lang={lang}
        value={controller.draft}
        rows={2}
        saveRef={save}
        onSubmit={(text) => void controller.submitDraft(text, parentId)}
        label={
          label ??
          tri(
            lang,
            "Inicie uma conversa",
            "Start a conversation",
            "Inicia una conversación",
          )
        }
        placeholder={
          placeholder ??
          tri(
            lang,
            "Adicione algo à conversa…",
            "Add something to the conversation…",
            "Añade algo a la conversación…",
          )
        }
        onChange={(value) => {
          controller.setDraft(value);
          controller.clearTargetedError("create");
        }}
        error={
          controller.errorTarget === "create"
            ? (controller.error ?? undefined)
            : undefined
        }
        tools={gifParts.tools}
        attachment={
          (gifParts.preview || attachment) && (
            <>
              {gifParts.preview}
              {attachment}
            </>
          )
        }
        start={
          <>
            <SpoilerFlagField
              lang={lang}
              kind="comment"
              compact
              checked={controller.draftSpoilers}
              onCheckedChange={controller.setDraftSpoilers}
              disabled={sending}
            />
            {tools}
          </>
        }
        action={
          <button
            type="submit"
            data-ui
            className={commentSubmitClass}
            disabled={
              !commentSendable(controller.draft, gif.value) || Boolean(pending)
            }
          >
            {sending ? (
              <LoaderCircle className="animate-spin" size={14} aria-hidden />
            ) : (
              <Send size={14} />
            )}
            <span
              className={cn(narrowSubmit && "@max-[19rem]/composer:sr-only")}
            >
              {submitLabel ?? t.comment}
            </span>
          </button>
        }
      />
    </form>
  );
}
