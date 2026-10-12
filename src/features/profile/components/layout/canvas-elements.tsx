import Image from "next/image";
import Link from "next/link";
import type { CSSProperties } from "react";
import type { ElementOf } from "@/features/profile/layout/layout-blocks";
import type { ResolvedImage } from "@/features/profile/layout/block-data";
import type { UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { SpoilerVeil } from "./blocks/media-blocks";
import { ELEVATION, backgroundToneProps, colorTone } from "./layout-grid";

/**
 * How each kind of canvas element is drawn, from data already read: an
 * image, a text and a shape. A block element is drawn by the block views,
 * inside its own frame, by whoever places the element (the public renderer
 * and the Studio's canvas), so there is no view for it here.
 *
 * Like the block views, these fetch nothing and import nothing server-only.
 * They fill the box their frame gives them (`CanvasElementFrame`); the
 * owner's colours are inline style from the validated document.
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
          data.veiled && "blur-lg",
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
      className="block size-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright"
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

const TEXT_RADIUS: Record<ElementOf<"text">["config"]["radius"], string> = {
  none: "",
  sm: "rounded-6",
  md: "rounded-12",
  lg: "rounded-16",
};

/** In em, so the room around the words follows their size. */
const TEXT_PADDING: Record<ElementOf<"text">["config"]["padding"], string> = {
  none: "",
  sm: "px-[0.5em] py-[0.25em]",
  md: "px-[1em] py-[0.5em]",
};

/**
 * The owner's words, as text. The size is a fraction of the canvas width
 * (`cqw` of the canvas container) and never under 12px, so a poster that
 * shrinks to a phone keeps its words legible even when its layout cannot
 * keep them in their box. With no colour of its own, the text is the
 * theme's (`text-fg`), read where it is drawn, so it follows the visitor's
 * theme and the tone of the background it sits on; on a background colour
 * of its own, that colour's tone decides, as a section's would.
 */
export function TextElement({
  element,
  data,
}: {
  element: ElementOf<"text">;
  data: string;
}) {
  const config = element.config;
  const tone =
    config.color === null && config.background
      ? colorTone(config.background)
      : null;
  return (
    <p
      {...backgroundToneProps(tone)}
      className={cn(
        "m-0 size-full overflow-hidden text-[length:max(12px,calc(var(--el-s)*100cqw))] leading-[1.2] whitespace-pre-wrap [overflow-wrap:anywhere]",
        FONT[config.font],
        WEIGHT[config.weight],
        ALIGN[config.align],
        TEXT_RADIUS[config.radius],
        TEXT_PADDING[config.padding],
        config.color === null && "text-fg",
      )}
      style={
        {
          "--el-s": config.size,
          color: config.color ?? undefined,
          backgroundColor: config.background ?? undefined,
        } as CSSProperties
      }
    >
      {data}
    </p>
  );
}

const SHAPE_RADIUS: Record<ElementOf<"shape">["config"]["radius"], string> = {
  none: "",
  sm: "rounded-6",
  md: "rounded-12",
  lg: "rounded-16",
};

/** Decoration: a rectangle, a circle or a line across the box. Its frame is `aria-hidden`. */
export function ShapeElement({ element }: { element: ElementOf<"shape"> }) {
  const { shape, fill, stroke, strokeWidth, radius } = element.config;
  if (shape === "line")
    return (
      <span
        className="absolute top-1/2 left-0 block w-full -translate-y-1/2"
        style={{
          height: Math.max(strokeWidth, 1),
          backgroundColor: stroke ?? fill ?? undefined,
        }}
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
