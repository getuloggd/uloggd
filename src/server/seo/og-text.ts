import { cloneElement, isValidElement, type ReactNode } from "react";

/**
 * Text a share card can draw from its own fonts, and nothing else.
 *
 * The renderer asks for whatever its fonts lack, and next/og answers by
 * downloading it during the render: emoji from jsDelivr (Twemoji 14, older
 * than the 17 the site draws, no timeout, and a failure fails the card) and
 * a Google Fonts subset for every distinct run of Japanese, Korean, Arabic
 * and the rest, each then kept in that process forever. A card is drawn from
 * what is in the build or not at all, so every piece of text is reduced to
 * what the bundled faces cover before it reaches the renderer, and the
 * renderer never has a reason to ask.
 *
 * - Emoji are left out. The site draws them as Twemoji 17 images, but the
 *   repository holds those only as the picker's sprite sheets (cutting one
 *   out decodes a 2,074 or 4,026 pixel square), and the renderer can place
 *   an image inside a line of text only through the download it must not
 *   make. "Café ☕" reads "Café". An emoji whose text form the font has
 *   (❤, ♥) keeps that form.
 * - Any other character the faces lack (a Japanese name, an Arabic one) is
 *   drawn as a box, one per character, as a browser without the font does:
 *   the card says something is there rather than silently dropping it.
 *   Inter covers Latin, Greek, Cyrillic and Vietnamese.
 * - Invisible marks the font lacks (joiners, variation selectors, stray
 *   combining marks) are dropped rather than boxed.
 */

const BOX = "□";
const graphemes = new Intl.Segmenter("en", { granularity: "grapheme" });
const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|⃣/u;
const INVISIBLE = /^[\p{M}\p{Cf}︀-️]$/u;
const LONE_SURROGATE = /[\uD800-\uDFFF]/;
const LAYOUT = new Set([0x09, 0x0a, 0x0d]);

export function cardText(
  text: string,
  covers: (codePoint: number) => boolean,
): string {
  let out = "";
  let dropped = false;
  for (const { segment } of graphemes.segment(text)) {
    let kept = "";
    let missing = false;
    for (const character of segment) {
      const codePoint = character.codePointAt(0)!;
      if (LAYOUT.has(codePoint) || covers(codePoint)) kept += character;
      // Half of a pair cut by a careless slice: nothing to draw.
      else if (LONE_SURROGATE.test(character)) dropped = true;
      else if (INVISIBLE.test(character)) dropped = true;
      else missing = true;
    }
    if (!missing) out += kept;
    else if (EMOJI.test(segment)) dropped = true;
    else out += BOX;
  }
  // What an emoji leaves behind: "I 🎮 games" is "I games", not "I  games".
  return dropped ? out.replace(/[ \t]{2,}/g, " ").trim() : out;
}

/**
 * The card's element tree with every piece of text passed through
 * `cardText`. The cards are plain elements; a component is called here the
 * way the renderer would call it, so its text is reached too.
 */
export function drawableCard(
  node: ReactNode,
  covers: (codePoint: number) => boolean,
): ReactNode {
  if (typeof node === "string") return cardText(node, covers);
  if (Array.isArray(node))
    return node.map((child) => drawableCard(child, covers));
  if (!isValidElement<{ children?: ReactNode }>(node)) return node;
  if (typeof node.type === "function") {
    const render = node.type as (props: unknown) => ReactNode;
    return drawableCard(render(node.props), covers);
  }
  if (node.props.children === undefined) return node;
  return cloneElement(node, {
    children: drawableCard(node.props.children, covers),
  });
}
