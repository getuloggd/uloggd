import { ImageResponse } from "next/og";
import type { ReactElement } from "react";
import { loadSharp } from "@/server/media/image-processing";
import { OG_SIZE } from "./og-card";
import { ogFonts } from "./og-fonts";
import { drawableCard } from "./og-text";

/**
 * Draws a card and returns it as a JPEG.
 *
 * next/og answers PNG only, RGBA though every card is opaque: 90 to 350 KB a
 * card, the tier list's above the size some previewers are reported to skip.
 * The same pixels as JPEG at quality 85 measured 19 to 72 KB (mozjpeg) on
 * the first design, and 17 to 136 KB on the editorial one, whose covers and
 * shots are larger; so the PNG is converted once, here, and only the JPEG is
 * kept and sent. If a card is still over `CARD_MAX_BYTES` it is encoded
 * again at a lower quality; the largest drawn today (a ranked list with long
 * text) stays well under it.
 *
 * This is the only place a card is drawn: every route reaches it through
 * `shareImage`, which looks for the finished bytes in Redis first.
 */
export const CARD_MAX_BYTES = 200 * 1024;
const QUALITIES = [85, 75, 65];

export async function renderCardJpeg(element: ReactElement) {
  // Before next/og loads sharp to rasterise: its operation cache off, as
  // instrumentation.ts also sets at start (a no-op once done).
  const sharp = await loadSharp();
  const { fonts, covers } = ogFonts();
  const png = Buffer.from(
    await new ImageResponse(drawableCard(element, covers) as ReactElement, {
      ...OG_SIZE,
      fonts,
    }).arrayBuffer(),
  );
  let jpeg = png;
  for (const quality of QUALITIES) {
    jpeg = await sharp(png)
      .flatten({ background: "#17151b" })
      .jpeg({ quality, mozjpeg: true })
      .toBuffer();
    if (jpeg.length <= CARD_MAX_BYTES) break;
  }
  return jpeg;
}
