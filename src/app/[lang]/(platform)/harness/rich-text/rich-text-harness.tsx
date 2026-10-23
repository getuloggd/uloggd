"use client";

import { X } from "lucide-react";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { CompactField } from "@/components/shared/rich-text/compact-field";
import { FullEditor } from "@/components/shared/rich-text/lazy-full-editor";
import type { SaveRef } from "@/components/shared/rich-text/notices";
import { sectionTitleClass } from "@/components/shared/page-sections";
import { buttonClass } from "@/components/ui/button";
import * as Dialog from "@/components/ui/dialog";
import {
  dialogBackdropClass,
  dialogCloseClass,
  dialogFooterClass,
  dialogHeaderClass,
  dialogPopupClass,
  dialogTitleClass,
  dialogActionClass,
} from "@/components/ui/dialog-skin";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import type { SaveResult } from "@/shared/text/markdown/codec/markdown-codec";

export type HarnessField =
  "review" | "showcase" | "comment" | "bio" | "thought";

type Sent = { state: "idle" | "sent" | "blocked"; text: string; count: number };

const IDLE: Sent = { state: "idle", text: "", count: 0 };

/**
 * The editors as the surfaces will hold them (docs/architecture/rich-text.md,
 * section 3), each sending the way its form will: the review and the bio and
 * the thought through a form that reads the hidden input (`FormData`), the
 * showcase and the comment by asking the editor for its checked save
 * (`saveRef`), the comment's Enter through `onSubmit`. What was sent shows
 * under each field, exactly, so a spec reads the stored text.
 */
export function RichTextHarness({
  lang,
  initial,
}: {
  lang: UiLang;
  initial: Record<HarnessField, string>;
}) {
  const t = uiText(lang);
  const [values, setValues] = useState(initial);
  const [sent, setSent] = useState<Record<HarnessField, Sent>>({
    review: IDLE,
    showcase: IDLE,
    comment: IDLE,
    bio: IDLE,
    thought: IDLE,
  });
  const [showcaseOpen, setShowcaseOpen] = useState(false);
  const showcaseSave: SaveRef = useRef<(() => SaveResult) | null>(null);
  const commentSave: SaveRef = useRef<(() => SaveResult) | null>(null);

  const change = (field: HarnessField) => (value: string) =>
    setValues((current) => ({ ...current, [field]: value }));

  function record(field: HarnessField, result: SaveResult) {
    setSent((current) => ({
      ...current,
      [field]: {
        state: result.ok ? "sent" : "blocked",
        text: result.text,
        count: current[field].count + 1,
      },
    }));
  }

  // A form reading `FormData`: the editor has already put its checked text
  // in the hidden input, or stopped the submit.
  const submitForm =
    (field: HarnessField) => (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const text = new FormData(event.currentTarget).get(field);
      record(field, { ok: true, text: typeof text === "string" ? text : "" });
    };

  // A form that saves by itself: the editor's checked save, or the text as
  // typed while a compact field is still its textarea.
  function saveOwn(field: HarnessField, save: SaveRef) {
    const result = save.current?.() ?? { ok: true, text: values[field] };
    record(field, result);
    return result.ok;
  }

  const sendLabel = tri(lang, "Enviar", "Send", "Enviar");

  return (
    <div className="grid w-full max-w-[880px] min-w-0 gap-10">
      <HarnessSection
        id="harness-review"
        title={tri(lang, "Resenha", "Review", "Reseña")}
        lang={lang}
        sent={sent.review}
      >
        <form className="grid min-w-0 gap-3" onSubmit={submitForm("review")}>
          <FullEditor
            name="review"
            value={values.review}
            onChange={change("review")}
            dialect="review"
            lang={lang}
            labelledBy="harness-review-title"
            placeholder={tri(
              lang,
              "Escreva sua resenha…",
              "Write your review…",
              "Escribe tu reseña…",
            )}
          />
          <div className="flex justify-end">
            <button
              type="submit"
              data-ui
              className={buttonClass({ tone: "primary" })}
            >
              {sendLabel}
            </button>
          </div>
        </form>
      </HarnessSection>

      <HarnessSection
        id="harness-showcase"
        title={tri(lang, "Vitrine", "Showcase", "Vitrina")}
        lang={lang}
        sent={sent.showcase}
      >
        <Dialog.Root open={showcaseOpen} onOpenChange={setShowcaseOpen}>
          <Dialog.Trigger
            data-ui
            className={buttonClass({ className: "justify-self-start" })}
          >
            {tri(
              lang,
              "Editar a vitrine",
              "Edit the showcase",
              "Editar la vitrina",
            )}
          </Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Overlay className={dialogBackdropClass()} />
            <Dialog.Content className={dialogPopupClass({ size: "lg" })}>
              <header className={dialogHeaderClass}>
                <Dialog.Title
                  id="harness-showcase-dialog-title"
                  className={dialogTitleClass}
                >
                  {tri(lang, "Vitrine", "Showcase", "Vitrina")}
                </Dialog.Title>
                <Dialog.Close
                  className={dialogCloseClass}
                  aria-label={t.close}
                  data-ui
                >
                  <X size={18} aria-hidden />
                </Dialog.Close>
              </header>
              <FullEditor
                value={values.showcase}
                onChange={change("showcase")}
                dialect="showcase"
                maxLength={4000}
                lang={lang}
                labelledBy="harness-showcase-dialog-title"
                saveRef={showcaseSave}
              />
              <div className={dialogFooterClass}>
                <Dialog.Close data-ui className={dialogActionClass()}>
                  {t.cancel}
                </Dialog.Close>
                <button
                  type="button"
                  data-ui
                  className={dialogActionClass({ tone: "primary" })}
                  onClick={() => {
                    if (saveOwn("showcase", showcaseSave))
                      setShowcaseOpen(false);
                  }}
                >
                  {t.save}
                </button>
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      </HarnessSection>

      <HarnessSection
        id="harness-comment"
        title={tri(lang, "Comentário", "Comment", "Comentario")}
        lang={lang}
        sent={sent.comment}
      >
        <CompactField
          id="harness-comment-field"
          label={tri(lang, "Seu comentário", "Your comment", "Tu comentario")}
          value={values.comment}
          onChange={change("comment")}
          dialect="comment"
          lang={lang}
          placeholder={tri(
            lang,
            "Escreva um comentário…",
            "Write a comment…",
            "Escribe un comentario…",
          )}
          saveRef={commentSave}
          onSubmit={(text) => record("comment", { ok: true, text })}
          action={
            <button
              type="button"
              data-ui
              className={buttonClass({ tone: "primary", size: "sm" })}
              onClick={() => saveOwn("comment", commentSave)}
            >
              {sendLabel}
            </button>
          }
        />
      </HarnessSection>

      <HarnessSection id="harness-bio" title="Bio" lang={lang} sent={sent.bio}>
        <form className="grid min-w-0" onSubmit={submitForm("bio")}>
          <CompactField
            id="harness-bio-field"
            name="bio"
            label={tri(lang, "Sua bio", "Your bio", "Tu bio")}
            value={values.bio}
            onChange={change("bio")}
            dialect="bio"
            lang={lang}
            rows={3}
            action={
              <button
                type="submit"
                data-ui
                className={buttonClass({ tone: "primary", size: "sm" })}
              >
                {t.save}
              </button>
            }
          />
        </form>
      </HarnessSection>

      <HarnessSection
        id="harness-thought"
        title={tri(lang, "Pensamento", "Thought", "Pensamiento")}
        lang={lang}
        sent={sent.thought}
      >
        <form className="grid min-w-0" onSubmit={submitForm("thought")}>
          <CompactField
            id="harness-thought-field"
            name="thought"
            label={tri(
              lang,
              "No que você está pensando?",
              "What are you thinking about?",
              "¿En qué estás pensando?",
            )}
            value={values.thought}
            onChange={change("thought")}
            dialect="thought"
            lang={lang}
            action={
              <button
                type="submit"
                data-ui
                className={buttonClass({ tone: "primary", size: "sm" })}
              >
                {t.save}
              </button>
            }
          />
        </form>
      </HarnessSection>
    </div>
  );
}

/** A field's section: its title, the field, and what it last sent. */
function HarnessSection({
  id,
  title,
  lang,
  sent,
  children,
}: {
  id: string;
  title: string;
  lang: UiLang;
  sent: Sent;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={`${id}-title`} className="grid min-w-0 gap-3">
      <h2 id={`${id}-title`} className={sectionTitleClass}>
        {title}
      </h2>
      {children}
      <div className="grid min-w-0 gap-1.5">
        <span id={`${id}-sent`} className="text-11 font-semibold text-dim">
          {tri(lang, "Texto enviado", "Sent text", "Texto enviado")}
        </span>
        {/* Exactly as stored: the page's Twemoji would draw an emoji as a
            picture, which has no text. */}
        <output
          data-no-twemoji
          aria-labelledby={`${id}-sent`}
          data-state={sent.state}
          data-count={sent.count}
          className="block min-h-10 min-w-0 rounded-10 border border-line bg-inset px-3 py-2.5 font-mono text-11 leading-normal whitespace-pre-wrap text-fg [overflow-wrap:anywhere] data-[state=idle]:text-muted"
        >
          {sent.state === "idle"
            ? tri(
                lang,
                "Nada enviado ainda.",
                "Nothing sent yet.",
                "Nada enviado todavía.",
              )
            : sent.state === "blocked"
              ? tri(
                  lang,
                  "O editor recusou o envio.",
                  "The editor refused to send it.",
                  "El editor rechazó el envío.",
                )
              : sent.text}
        </output>
      </div>
    </section>
  );
}
