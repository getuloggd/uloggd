/**
 * Which plate a company's logo stands on, read off its pixels.
 *
 * Logos are drawn for white far more often than for anything else, so the
 * white plate (`--logo-plate`) is the rule. The exception is a light mark
 * cut out of its background: a white wordmark on transparency, the way a
 * studio puts its logo over its own dark site, is nothing on white, and the
 * company page looked as if it had no logo at all. Such a logo stands on the
 * dark plate (`--logo-plate-dark`) instead.
 *
 * Both conditions must hold. A logo with its own opaque ground (a white
 * square around a black word, a black square around a white one) is never
 * see-through, and it reads on the white plate because it brings its own
 * ground. A see-through logo in colour or in black keeps white. Measured over
 * a sample of the catalogue, the marks that vanish on white come out at 0.9
 * and above, and brand colours that read on white (an orange, a red, a mid
 * grey with dark lettering) stay under 0.8.
 */
export type LogoGround = "light" | "dark";

/** At least this share of the logo is see-through around the mark. */
const CLEAR_SHARE = 0.1;
/** And what is drawn is, on average, at least this light. */
const LIGHT_INK = 0.85;

/** RGBA bytes, four per pixel, as sharp's `raw()` gives them. */
export function logoGround(rgba: Uint8Array): LogoGround {
  const pixels = Math.floor(rgba.length / 4);
  if (!pixels) return "light";
  let clear = 0;
  let ink = 0;
  let light = 0;
  for (let index = 0; index < pixels * 4; index += 4) {
    const alpha = rgba[index + 3] / 255;
    if (alpha < 0.1) {
      clear += 1;
      continue;
    }
    const luma =
      (0.2126 * rgba[index] +
        0.7152 * rgba[index + 1] +
        0.0722 * rgba[index + 2]) /
      255;
    ink += alpha;
    light += alpha * luma;
  }
  if (!ink || clear / pixels < CLEAR_SHARE) return "light";
  return light / ink >= LIGHT_INK ? "dark" : "light";
}
