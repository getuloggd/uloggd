import Image from "next/image";
import Link from "next/link";
import type { CSSProperties, Ref } from "react";
import type { ElementOf } from "@/features/profile/layout/layout-blocks";
import { lineThickness } from "@/features/profile/layout/layout-canvas";
import type { CanvasSettings } from "@/features/profile/layout/profile-layout";
import type { ResolvedImage } from "@/features/profile/layout/block-data";
import type { UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  SpoilerVeil,
  veiledPictureClass,
} from "@/components/shared/spoiler-veil";
import { ELEVATION, canvasContentClass } from "./layout-grid";

/**
 * How each kind of canvas element is drawn, from data already read: an
 * image, a text and a shape. A block element is drawn by the block views,
 * inside its own frame, by whoever places the element (the public renderer
 * and the Studio's canvas), so there is no view for it here.
 *
 * Like the block views, these fetch nothing and import nothing server-only.
 * They fill the box their frame gives them (`CanvasElementFrame`); a
 * shape's colours are inline style from the validated document.
 */

const IMAGE_RADIUS: Record<ElementOf<"image">["config"]["radius"], string> = {
  none: "",
  sm: "rounded-6",
  md: "rounded-12",
  lg: "rounded-16",
  full: "rounded-full",
};

/** A picture in its box, linking to its page on the site when it has one. */
export function ImageElement({
  element,
  data,
  lang,
}: {
  element: ElementOf<"image">;
  data: ResolvedImage;
  lang: UiLang;
}) {
  const { fit, radius, shadow } = element.config;
  const picture = (
    <span
      className={cn(
        "relative block size-full overflow-hidden",
        IMAGE_RADIUS[radius],
        ELEVATION[shadow],
      )}
    >
      <Image
        src={data.url}
        alt={data.alt}
        fill
        sizes="(max-width: 620px) 100vw, 60vw"
        unoptimized
        className={cn(
          fit === "cover" ? "object-cover" : "object-contain",
          data.veiled && veiledPictureClass,
        )}
      />
      {data.veiled && <SpoilerVeil lang={lang} sensitive={data.sensitive} />}
    </span>
  );
  if (!data.href) return picture;
  return (
    <Link
      prefetch={false}
      href={`/${lang}${data.href}`}
      data-ui
      className="block size-full focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright"
    >
      {picture}
    </Link>
  );
}

const FONT: Record<ElementOf<"text">["config"]["font"], string> = {
  display: "tracking-tight",
  body: "tracking-normal",
  mono: "font-mono",
};

const WEIGHT: Record<ElementOf<"text">["config"]["weight"], string> = {
  regular: "font-normal",
  semibold: "font-semibold",
  bold: "font-bold",
};

const ALIGN: Record<ElementOf<"text">["config"]["align"], string> = {
  start: "text-start",
  center: "text-center",
  end: "text-end",
};

/** In em, so the room around the words follows their size. */
const TEXT_PADDING: Record<ElementOf<"text">["config"]["padding"], string> = {
  none: "",
  sm: "px-[0.5em] py-[0.25em]",
  md: "px-[1em] py-[0.5em]",
};

/**
 * The owner's words, as text. They are set at the reference width (the
 * size is a fraction of it: 0.05 is 50px, written in rem like the width)
 * in the site's own face, in a box as wide as the element is there, and
 * that box is scaled to the canvas (`canvasContentClass`), so the words
 * wrap in the same places at every width and for every reader, and the
 * box, which the editor keeps hugging their height, fits them everywhere:
 * a poster that shrinks to a phone is the same poster, smaller, and no word
 * is cut. In a phone's stacked column they are real text again, in the
 * reader's face, sized from the same fraction (60% of their size at the
 * reference width, from 12px to 40px at the usual root).
 * The colour is always the theme's (`text-fg`), read where it is drawn, so
 * it follows the visitor's theme and the tone of the background behind it.
 */
export function TextElement({
  element,
  data,
  phone = "scale",
  measureRef,
}: {
  element: ElementOf<"text">;
  data: string;
  phone?: CanvasSettings["phone"];
  /** The editor measures the set text's height through this. */
  measureRef?: Ref<HTMLDivElement>;
}) {
  const config = element.config;
  return (
    <div ref={measureRef} className={canvasContentClass(phone)}>
      <p
        className={cn(
          "m-0 text-[length:calc(var(--el-s)*62.5rem)] leading-[1.2] text-fg whitespace-pre-wrap [overflow-wrap:anywhere]",
          phone === "stack" &&
            "@max-3xl/profile:text-[length:clamp(0.75rem,calc(var(--el-s)*37.5rem),2.5rem)]",
          FONT[config.font],
          WEIGHT[config.weight],
          ALIGN[config.align],
          TEXT_PADDING[config.padding],
        )}
        style={{ "--el-s": config.size } as CSSProperties}
      >
        {data}
      </p>
    </div>
  );
}

const SHAPE_RADIUS: Record<ElementOf<"shape">["config"]["radius"], string> = {
  none: "",
  sm: "rounded-6",
  md: "rounded-12",
  lg: "rounded-16",
};

/**
 * Decoration: a rectangle, a circle or a line. A line is a stroke across
 * the middle of its box (which hugs it), as thick as its thickness, a
 * fraction of the canvas width, so it scales with the canvas (never under a
 * pixel). Its frame is `aria-hidden`.
 */
export function ShapeElement({ element }: { element: ElementOf<"shape"> }) {
  const { shape, fill, stroke, strokeWidth, radius } = element.config;
  if (shape === "line")
    return (
      <span
        className="absolute top-1/2 left-0 block h-[max(1px,calc(var(--line-t)*100cqw))] w-full -translate-y-1/2"
        style={
          {
            "--line-t": lineThickness(element.config),
            backgroundColor: stroke ?? fill ?? undefined,
          } as CSSProperties
        }
      />
    );
  return (
    <span
      className={cn(
        "block size-full",
        shape === "circle" ? "rounded-full" : SHAPE_RADIUS[radius],
      )}
      style={{
        backgroundColor: fill ?? undefined,
        border:
          stroke && strokeWidth > 0
            ? `${strokeWidth}px solid ${stroke}`
            : undefined,
      }}
    />
  );
}
