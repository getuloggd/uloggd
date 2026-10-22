"use client";

import { NodeViewWrapper, type ReactNodeViewProps } from "@tiptap/react";
import { EyeOff, ImageOff, Pencil } from "lucide-react";
import { useState } from "react";
import { menuPanelClass } from "@/components/ui/dropdown-menu";
import * as Popover from "@/components/ui/popover";
import { Tooltip } from "@/components/ui/tooltip";
import { tri } from "@/shared/i18n/ui-text";
import { DIALECTS } from "@/shared/text/markdown/dialects";
import { cn } from "@/shared/utils/utils";
import { MediaForm, type MediaValues } from "../media-form";
import { useRichEditor } from "./editor-context";

/**
 * A picture's size as the page draws it (`sizeStyle` in
 * `markdown-content.tsx`): a width never wider than the text, the height
 * following; a height alone keeps its proportions.
 */
export function pictureSize(attrs: {
  width?: unknown;
  height?: unknown;
}): { width?: string; height?: string } | undefined {
  const width = Number(attrs.width) || 0;
  const height = Number(attrs.height) || 0;
  if (width) return { width: `min(${width}px, 100%)`, height: "auto" };
  if (height) return { height: `${height}px`, width: "auto" };
  return undefined;
}

/** The values a picture's form starts from. */
const valuesOf = (attrs: Record<string, unknown>): MediaValues => ({
  url: String(attrs.src ?? ""),
  text: String(attrs.alt ?? ""),
  width: attrs.width == null ? "" : String(attrs.width),
});

/** The attributes a picture's form gives back. */
function attrsOf(values: MediaValues, sized: boolean) {
  const width = sized && values.width.trim() ? Number(values.width) : null;
  return {
    src: values.url.trim(),
    alt: values.text.trim() || null,
    width,
  };
}

/**
 * A picture while it is written: drawn as the page draws it, at its size,
 * with a button to change its address, description and width once it is
 * selected. A spoiler picture shows plainly to its author, marked
 * "Spoiler" in the corner (the page covers it for readers).
 */
function PictureView({
  node,
  selected,
  updateAttributes,
  spoiler,
}: ReactNodeViewProps & { spoiler: boolean }) {
  const { lang, dialect } = useRichEditor();
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const sized = DIALECTS[dialect].imageSize;
  const src = String(node.attrs.src ?? "");
  const alt = String(node.attrs.alt ?? "");
  const size = pictureSize(node.attrs);
  const edit = tri(lang, "Editar imagem", "Edit image", "Editar imagen");
  return (
    <NodeViewWrapper
      as="span"
      className="relative inline-block max-w-full align-bottom"
      style={size?.width ? { width: size.width } : undefined}
      contentEditable={false}
      data-drag-handle
    >
      {failed === src ? (
        <span className="inline-flex min-h-16 min-w-40 items-center justify-center gap-2 rounded-9 border border-dashed border-line-strong bg-inset px-3 text-11 text-muted">
          <ImageOff size={15} aria-hidden />
          {alt ||
            tri(
              lang,
              "Imagem indisponível",
              "Image unavailable",
              "Imagen no disponible",
            )}
        </span>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- any https picture the author links, drawn as the page draws it
        <img
          src={src}
          alt={alt}
          draggable={false}
          onError={() => setFailed(src)}
          style={size?.width ? undefined : size}
          className={cn("block max-w-full rounded-9", size?.width && "w-full")}
        />
      )}
      {spoiler && (
        <span className="pointer-events-none absolute top-1.5 left-1.5 inline-flex items-center gap-1 rounded-6 bg-black/70 px-1.5 py-0.5 text-10 font-semibold text-white">
          <EyeOff size={11} aria-hidden />
          Spoiler
        </span>
      )}
      {selected && (
        <Popover.Root open={open} onOpenChange={setOpen}>
          <Tooltip label={edit}>
            <Popover.Trigger
              className="absolute top-1.5 right-1.5 grid size-8 cursor-pointer place-items-center rounded-8 bg-black/70 text-white hover:bg-black/85 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright"
              data-ui
              aria-label={edit}
            >
              <Pencil size={14} aria-hidden />
            </Popover.Trigger>
          </Tooltip>
          <Popover.Portal>
            <Popover.Content
              className={menuPanelClass("w-80 p-3")}
              aria-label={edit}
            >
              <MediaForm
                kind={spoiler ? "spoilerimage" : "image"}
                lang={lang}
                initial={valuesOf(node.attrs)}
                sized={sized}
                editing
                onCancel={() => setOpen(false)}
                onSubmit={(values) => {
                  setOpen(false);
                  const next = attrsOf(values, sized);
                  // A picture given a width can only be written as HTML.
                  updateAttributes(
                    spoiler
                      ? next
                      : {
                          ...next,
                          form:
                            next.width != null || node.attrs.height != null
                              ? "html"
                              : node.attrs.form,
                        },
                  );
                }}
              />
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      )}
    </NodeViewWrapper>
  );
}

export function ImageView(props: ReactNodeViewProps) {
  return <PictureView {...props} spoiler={false} />;
}

export function SpoilerImageView(props: ReactNodeViewProps) {
  return <PictureView {...props} spoiler />;
}
