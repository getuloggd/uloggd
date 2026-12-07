import "server-only";
import { acquireImageSlot, loadSharp } from "@/server/media/image-processing";
import { logoGround, type LogoGround } from "../logo-ground";
import { publicCatalogue } from "./catalog-runtime";

/**
 * The plate a company's logo stands on (`logo-ground.ts`), measured once per
 * IGDB image and kept with the catalogue: an image id names one upload, which
 * never changes, so the answer is good for as long as the company keeps it.
 *
 * Measured on IGDB's 284px PNG rendition, which keeps the transparency the
 * `.jpg` one fills in, shrunk to 64px: the share of see-through pixels and
 * the average lightness do not need more. Anything that goes wrong (IGDB
 * slow, the worker's image slot busy) answers the white plate, which is what
 * every logo had before, and the catalogue cache tries again later.
 */
const MONTH_MS = 30 * 24 * 60 * 60_000;
const TIMEOUT_MS = 1500;

/**
 * The plate, or null when it is not known within `waitMs`: for the header's
 * search, which answers on every keystroke and cannot wait for IGDB. The
 * measurement goes on after the answer and is kept, so the next search that
 * finds the company has it.
 */
export async function companyLogoGroundWithin(
  imageId: string,
  waitMs: number,
): Promise<LogoGround | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), waitMs);
  });
  try {
    return await Promise.race([companyLogoGround(imageId), late]);
  } finally {
    clearTimeout(timer);
  }
}

export async function companyLogoGround(imageId: string): Promise<LogoGround> {
  const key = `company-logo-ground:v1:${imageId}`;
  try {
    const answer = await publicCatalogue.read<LogoGround>(
      [key],
      async () => new Map([[key, [await measure(imageId)]]]),
      { ttlMs: MONTH_MS, staleMs: MONTH_MS },
    );
    return answer.get(key)?.[0] ?? "light";
  } catch (reason) {
    // Next's own errors (a prerender bailing out) are Next's to handle.
    // Imported here rather than at the top: the catalogue readers that
    // reach this module also run outside Next, in the unit tests.
    const { unstable_rethrow } = await import("next/navigation");
    unstable_rethrow(reason);
    return "light";
  }
}

async function measure(imageId: string): Promise<LogoGround> {
  const response = await fetch(
    `https://images.igdb.com/igdb/image/upload/t_logo_med/${imageId}.png`,
    { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) },
  );
  if (!response.ok) throw new Error(`IGDB logo answered ${response.status}`);
  const source = Buffer.from(await response.arrayBuffer());
  const release = await acquireImageSlot({ timeoutMs: 1000, maxQueued: 32 });
  try {
    const sharp = await loadSharp();
    const pixels = await sharp(source)
      .ensureAlpha()
      .resize(64, 64, { fit: "inside" })
      .raw()
      .toBuffer();
    return logoGround(pixels);
  } finally {
    release();
  }
}
