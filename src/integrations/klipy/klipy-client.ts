import type { UiLang } from "@/shared/i18n/ui-text";
import type { KlipyCategory, KlipyPage } from "./klipy-items";
import { klipyAppKey } from "./klipy-key";

/*
 * The browser's client for KLIPY's GIF API (docs/architecture/rich-text.md,
 * "GIFs in comments"). KLIPY's standard integration: requests go from the
 * reader's browser straight to api.klipy.com with the public key in the
 * path, never through our servers, and nothing KLIPY answers is kept
 * beyond the page (the categories, for as long as the page is open).
 *
 * Every call asks for `content_filter=medium` (G and PG; the Partner Panel
 * holds the same level, so a call that forgot it could not fall back to
 * none) and the reader's language, and goes without cookies or a referrer.
 * No call names the reader: KLIPY's `customer_id` is optional (it serves
 * its ads and recents, which we do not use), and any value made in the
 * browser from the reader's id could be made again by anyone from the
 * public ids the API serves, tying the searches to the account.
 */

const API = "https://api.klipy.com/api/v1";

/** Results asked for at a time: KLIPY's default, a few rows of the grid. */
export const KLIPY_PAGE_SIZE = 24;

/**
 * The formats asked for: the WebP previews and the MP4, WebP and JPG a
 * comment stores. Never the GIF format itself, which runs to megabytes.
 */
const FORMATS = "webp,mp4,jpg";

/**
 * KLIPY could not answer: no key in this build, a refusal (the test key's
 * hundred requests an hour run out as 429), or something that is not its
 * answer. The picker says GIFs are unavailable for now, whatever it was.
 */
export class KlipyUnavailable extends Error {
  constructor(readonly status: number) {
    super(`KLIPY unavailable (${status})`);
    this.name = "KlipyUnavailable";
  }
}

/**
 * The reader's place for trending and search, which KLIPY reads as an
 * ISO 3166 country code: Brazil for Portuguese, Spain for Spanish, the
 * United States for English. Search also follows the language typed.
 */
export function klipyLocale(lang: UiLang) {
  return lang === "pt-BR" ? "br" : lang === "es" ? "es" : "us";
}

/** The categories' language and country, `xx_YY`, as KLIPY names them. */
export function klipyCategoryLocale(lang: UiLang) {
  return lang === "pt-BR" ? "pt_BR" : lang === "es" ? "es_ES" : "en_US";
}

function endpoint(
  path: string,
  params: Record<string, string | number | null | undefined>,
) {
  const key = klipyAppKey();
  if (!key) throw new KlipyUnavailable(0);
  const url = new URL(`${API}/${encodeURIComponent(key)}/${path}`);
  for (const [name, value] of Object.entries(params))
    if (value !== null && value !== undefined && value !== "")
      url.searchParams.set(name, String(value));
  url.searchParams.set("content_filter", "medium");
  return url;
}

/**
 * Without cookies, and without the page's address: the site's policy
 * (`origin-when-cross-origin`) would otherwise tell KLIPY where the reader
 * is. The GIF's clip cannot be asked this way (a video has no referrer
 * policy of its own), so KLIPY's media still sees the site's origin.
 */
const PRIVATE = {
  credentials: "omit",
  referrerPolicy: "no-referrer",
} as const satisfies RequestInit;

async function read<T>(url: URL, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { ...PRIVATE, signal });
  if (!response.ok) throw new KlipyUnavailable(response.status);
  const body = (await response.json().catch(() => null)) as {
    result?: boolean;
    data?: T;
  } | null;
  if (!body || body.result === false || !body.data)
    throw new KlipyUnavailable(response.status);
  return body.data;
}

type Ask = {
  lang: UiLang;
  /** From 1. */
  page?: number;
  signal?: AbortSignal;
};

function readPage(page: KlipyPage | null | undefined): KlipyPage {
  return {
    data: Array.isArray(page?.data) ? page.data : [],
    current_page: page?.current_page,
    per_page: page?.per_page,
    has_next: page?.has_next === true,
  };
}

/** `gifs/trending`: what is being shared now, a page at a time. */
export async function klipyTrending({
  lang,
  page = 1,
  signal,
}: Ask): Promise<KlipyPage> {
  return readPage(
    await read<KlipyPage>(
      endpoint("gifs/trending", {
        page,
        per_page: KLIPY_PAGE_SIZE,
        locale: klipyLocale(lang),
        format_filter: FORMATS,
      }),
      signal,
    ),
  );
}

/** `gifs/search`: the GIFs for what was typed, or a category's query. */
export async function klipySearch({
  q,
  lang,
  page = 1,
  signal,
}: Ask & { q: string }): Promise<KlipyPage> {
  return readPage(
    await read<KlipyPage>(
      endpoint("gifs/search", {
        q,
        page,
        per_page: KLIPY_PAGE_SIZE,
        locale: klipyLocale(lang),
        format_filter: FORMATS,
      }),
      signal,
    ),
  );
}

const categories = new Map<string, Promise<KlipyCategory[]>>();

/**
 * `gifs/categories`: KLIPY's categories in the reader's language, each a
 * name and the search it stands for. Asked once while the page is open;
 * a failure is not kept, so the next opening asks again.
 */
export function klipyCategories({ lang }: { lang: UiLang }) {
  const locale = klipyCategoryLocale(lang);
  let held = categories.get(locale);
  if (!held) {
    held = Promise.resolve()
      .then(() =>
        read<{ categories?: KlipyCategory[] }>(
          endpoint("gifs/categories", { locale }),
        ),
      )
      .then((data) =>
        (Array.isArray(data.categories) ? data.categories : []).filter(
          (category) =>
            typeof category?.category === "string" &&
            typeof category.query === "string" &&
            category.query.trim() !== "",
        ),
      );
    categories.set(locale, held);
    held.catch(() => categories.delete(locale));
  }
  return held;
}

/**
 * KLIPY's share event (`gifs/share/{slug}`), sent once a comment carrying
 * the GIF is published: `q` is the search that led to it, empty when it
 * came from trending. Fire and forget; a failure changes nothing for the
 * comment.
 */
export async function klipyShare(
  slug: string,
  { q, lang }: { q: string; lang: UiLang },
) {
  try {
    await fetch(
      endpoint(`gifs/share/${encodeURIComponent(slug)}`, {
        locale: klipyLocale(lang),
      }),
      {
        ...PRIVATE,
        method: "POST",
        keepalive: true,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ q }),
      },
    );
  } catch {
    // Nothing to tell the reader: their comment is published either way.
  }
}
