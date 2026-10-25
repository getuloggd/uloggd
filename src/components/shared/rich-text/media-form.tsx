"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { buttonClass } from "@/components/ui/button";
import { fieldClass, fieldLabelClass } from "@/components/ui/field";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import {
  IMAGE_PROTOCOLS,
  LINK_PROTOCOLS,
  usesProtocol,
} from "@/shared/text/markdown/dialects";
import { useFocusWhenDrawn } from "./focus-when-drawn";

/** What a form asks for: a link, a picture (with a size or not) or a video. */
export type MediaKind = "link" | "image" | "spoilerimage" | "youtube";

export type MediaValues = {
  url: string;
  /** A link's words, or a picture's description. */
  text: string;
  /** A picture's width in pixels, or empty. */
  width: string;
};

const YOUTUBE =
  /^(?:https?:\/\/)?(?:www\.)?(?:youtube\.com\/watch\?v=|youtu\.be\/)[\w-]{11}/;

/** A link typed without its scheme is an https one, as the editor's links. */
export function linkAddress(url: string) {
  const trimmed = url.trim();
  if (!trimmed || /^[a-z][a-z\d+.-]*:/i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

/** Why the values cannot be used, or null when they can. */
export function mediaProblem(
  kind: MediaKind,
  values: MediaValues,
  lang: UiLang,
) {
  const url = values.url.trim();
  if (!url)
    return tri(
      lang,
      "Informe um endereço.",
      "Enter an address.",
      "Escribe una dirección.",
    );
  if (kind === "link" && !usesProtocol(linkAddress(url), LINK_PROTOCOLS))
    return tri(
      lang,
      "Use um endereço http, https ou mailto.",
      "Use an http, https or mailto address.",
      "Usa una dirección http, https o mailto.",
    );
  if (
    (kind === "image" || kind === "spoilerimage") &&
    !usesProtocol(url, IMAGE_PROTOCOLS)
  )
    return tri(
      lang,
      "A imagem precisa de um endereço https.",
      "The image needs an https address.",
      "La imagen necesita una dirección https.",
    );
  if (kind === "youtube" && !YOUTUBE.test(url))
    return tri(
      lang,
      "Use um link de vídeo do YouTube.",
      "Use a YouTube video link.",
      "Usa un enlace de video de YouTube.",
    );
  if (values.width.trim() && !/^\d{1,4}$/.test(values.width.trim()))
    return tri(
      lang,
      "A largura é um número de pixels.",
      "The width is a number of pixels.",
      "El ancho es un número de píxeles.",
    );
  return null;
}

/**
 * The few words a tool needs before it can insert: a link's address (and
 * its words when nothing is selected), a picture's address, description
 * and width, a video's address. Drawn inside a popover; a form of its own,
 * whose submit stops here, so it never reaches the page's form around the
 * editor (React carries events through portals).
 */
export function MediaForm({
  kind,
  lang,
  initial,
  withText = false,
  sized = false,
  editing = false,
  onSubmit,
  onCancel,
  onRemove,
}: {
  kind: MediaKind;
  lang: UiLang;
  initial?: Partial<MediaValues>;
  /** Ask for a link's words (nothing was selected). */
  withText?: boolean;
  /** Ask for a picture's width. */
  sized?: boolean;
  /** Changing what is there rather than inserting. */
  editing?: boolean;
  onSubmit: (values: MediaValues) => void;
  onCancel: () => void;
  /** Take the link off (only when there is one). */
  onRemove?: () => void;
}) {
  const id = useId();
  const t = uiText(lang);
  const [values, setValues] = useState<MediaValues>({
    url: initial?.url ?? "",
    text: initial?.text ?? "",
    width: initial?.width ?? "",
  });
  const [problem, setProblem] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  useFocusWhenDrawn(field);
  const picture = kind === "image" || kind === "spoilerimage";

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();
    const found = mediaProblem(kind, values, lang);
    setProblem(found);
    if (!found) onSubmit(values);
  }

  const set = (key: keyof MediaValues) => (value: string) =>
    setValues((current) => ({ ...current, [key]: value }));

  return (
    <form className="grid gap-3" onSubmit={submit} noValidate>
      <label className={fieldLabelClass}>
        {kind === "link"
          ? tri(
              lang,
              "Endereço do link",
              "Link address",
              "Dirección del enlace",
            )
          : kind === "youtube"
            ? tri(
                lang,
                "Endereço do vídeo",
                "Video address",
                "Dirección del video",
              )
            : tri(
                lang,
                "Endereço da imagem",
                "Image address",
                "Dirección de la imagen",
              )}
        <input
          className={fieldClass({ size: "md" })}
          type="url"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          ref={field}
          value={values.url}
          placeholder={
            kind === "youtube"
              ? "https://www.youtube.com/watch?v=…"
              : "https://…"
          }
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? `${id}-problem` : undefined}
          onChange={(event) => set("url")(event.target.value)}
        />
      </label>
      {(withText || picture) && (
        <label className={fieldLabelClass}>
          {kind === "link"
            ? tri(lang, "Texto", "Text", "Texto")
            : t.description}
          <input
            className={fieldClass({ size: "md" })}
            value={values.text}
            onChange={(event) => set("text")(event.target.value)}
          />
        </label>
      )}
      {picture && sized && (
        <label className={fieldLabelClass}>
          {tri(
            lang,
            "Largura em pixels",
            "Width in pixels",
            "Ancho en píxeles",
          )}
          <input
            className={fieldClass({ size: "md" })}
            inputMode="numeric"
            value={values.width}
            placeholder="400"
            onChange={(event) => set("width")(event.target.value)}
          />
        </label>
      )}
      {problem && (
        <p
          id={`${id}-problem`}
          className="m-0 text-11 text-danger"
          role="alert"
        >
          {problem}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {onRemove && (
          <button
            type="button"
            data-ui
            className={buttonClass({
              tone: "quiet",
              size: "sm",
              className: "mr-auto text-danger",
            })}
            onClick={onRemove}
          >
            {tri(lang, "Remover link", "Remove link", "Quitar enlace")}
          </button>
        )}
        <button
          type="button"
          data-ui
          className={buttonClass({ tone: "quiet", size: "sm" })}
          onClick={onCancel}
        >
          {t.cancel}
        </button>
        <button
          type="submit"
          data-ui
          className={buttonClass({ tone: "primary", size: "sm" })}
        >
          {editing ? t.apply : t.insert}
        </button>
      </div>
    </form>
  );
}
