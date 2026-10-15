import type {
  ArcadeMedia,
  ArcadeMediaKind,
  ArcadeOwnerView,
  Listing,
  Release,
  UrlCheck,
} from "@/features/arcade/contracts";
import { arcadeFieldRefusal } from "@/features/arcade/refusal-messages";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * The portal's Arcade rules that are not markup: which revision the store
 * page starts from, which releases can be checked, which inputs a refusal
 * marks and the words under them, and the in-place updates the section's
 * provider makes. A plain module, so the tests read it as it is.
 */

/**
 * The owner view's store page revisions. `rejected` is the newest revision
 * moderation refused, when it is newer than the approved one; it is read
 * when the owner view carries it.
 */
type OwnerListings = ArcadeOwnerView["listing"] & { rejected?: Listing | null };

/**
 * The refused revision the developer was working on, with the reasons it was
 * refused, until something newer is sent for review.
 */
export function rejectedListing(app: ArcadeOwnerView): Listing | null {
  const listing = app.listing as OwnerListings;
  return listing.pending ? null : (listing.rejected ?? null);
}

/**
 * The revision the editor and the images start from: the draft, else what
 * is in review, else what was refused, else what players see. The next draft
 * is copied from the same one, its images included.
 */
export function listingSource(app: ArcadeOwnerView): Listing | null {
  return (
    app.listing.draft ??
    app.listing.pending ??
    rejectedListing(app) ??
    app.listing.approved
  );
}

/**
 * Whether Verificar URL runs on a release: every status a manual check
 * takes (`begin_arcade_url_check`), the live release among them. A check
 * under 24 hours old is what makes a release testable.
 */
export function releaseCheckable(release: Pick<Release, "status">) {
  return (
    release.status === "draft" ||
    release.status === "submitted" ||
    release.status === "in_review" ||
    release.status === "approved"
  );
}

/**
 * Whether an approved release of the app can go live at all
 * (`arcade_can_make_live`): never while moderation holds the game.
 */
export function appCanGoLive(status: ArcadeOwnerView["status"]) {
  return status === "draft" || status === "listed" || status === "hidden";
}

/**
 * Whether a field the server named marks the input at `path`: the same
 * path, the input whose words were reserved (`name_reserved` marks `name`),
 * or the list the input belongs to (`third_parties` marks each row's
 * inputs).
 */
export function serverFieldMarks(
  field: string | null | undefined,
  path: string,
) {
  if (!field) return false;
  return (
    field === path ||
    field === `${path}_reserved` ||
    path.startsWith(`${field}.`)
  );
}

/** A release form's inputs, by the path their refusals name. */
export const RELEASE_PATHS = [
  "entry_url",
  "capabilities",
  "scopes",
  "orientation",
  "platforms",
  "third_parties",
  "data_events_url",
  "notes",
] as const;

/** Whether a field the server named is one of the release form's inputs. */
export function releaseFieldShown(field: string | null | undefined) {
  return Boolean(
    field &&
    RELEASE_PATHS.some(
      (path) => field === path || field.startsWith(`${path}.`),
    ),
  );
}

/**
 * The input a refusal is about: the one the server named, or the entry URL
 * for `domain_too_new`, which the database raises about the domain of the
 * release's entry URL without naming the input.
 */
export function refusalField(
  reason: string | null | undefined,
  field: unknown,
): string | null {
  if (typeof field === "string" && field) return field;
  return reason === "domain_too_new" ? "entry_url" : null;
}

/**
 * An address as it will be saved, when that is not what was typed. The
 * server takes printable ASCII only, so a name with accents or another
 * script goes in the form the browser's URL parser writes (`xn--` labels,
 * a path percent-encoded), the form Arcade stores and shows everywhere.
 * Null when the text is already ASCII, has an ASCII control character (which
 * the parser would drop unseen) or does not parse: then it is sent as typed,
 * and the form's own rules say what is wrong. A third party is saved as its
 * origin.
 */
export function savedUrl(
  input: string,
  as: "url" | "origin" = "url",
): string | null {
  const typed = input.trim();
  const codes = [...typed].map((one) => one.codePointAt(0) ?? 0);
  if (!codes.some((code) => code > 0x7f)) return null;
  if (codes.some((code) => code < 0x20 || code === 0x7f)) return null;
  let url: URL;
  try {
    url = new URL(typed);
  } catch {
    return null;
  }
  const saved =
    as === "origin" && url.pathname === "/" && !url.search && !url.hash
      ? url.origin
      : url.href;
  return saved === typed ? null : saved;
}

/** The paths a set of refused paths marks at `path`, the schema's way. */
export function pathRefused(paths: Iterable<string>, path: string) {
  for (const one of paths)
    if (one === path || one.startsWith(`${path}.`)) return true;
  return false;
}

const HTTPS = (lang: UiLang) =>
  tri(
    lang,
    "Use um endereço https completo, que comece com https://.",
    "Use a full https address, starting with https://.",
    "Usa una dirección https completa, que empiece con https://.",
  );

const PLAIN = (lang: UiLang, limit: string) =>
  tri(
    lang,
    `${limit}, sem caracteres invisíveis.`,
    `${limit}, with no invisible characters.`,
    `${limit}, sin caracteres invisibles.`,
  );

function checkField(lang: UiLang) {
  return tri(
    lang,
    "Confira este campo.",
    "Check this field.",
    "Revisa este campo.",
  );
}

/**
 * What is wrong with a store page field, in words under it: a schema miss,
 * or the field the server named (a reserved word has its own sentence).
 */
export function listingFieldMessage(
  path: string,
  lang: UiLang,
  serverField?: string | null,
) {
  const reserved = arcadeFieldRefusal(
    serverField === `${path}_reserved` ? serverField : null,
    lang,
  );
  if (reserved) return reserved;
  if (path.startsWith("description."))
    return PLAIN(
      lang,
      tri(
        lang,
        "Até 2000 caracteres",
        "Up to 2000 characters",
        "Hasta 2000 caracteres",
      ),
    );
  switch (path) {
    case "name":
      return PLAIN(
        lang,
        tri(
          lang,
          "De 2 a 40 caracteres",
          "2 to 40 characters",
          "De 2 a 40 caracteres",
        ),
      );
    case "tagline":
      return PLAIN(
        lang,
        tri(
          lang,
          "Até 80 caracteres",
          "Up to 80 characters",
          "Hasta 80 caracteres",
        ),
      );
    case "description":
      return tri(
        lang,
        "A descrição no idioma principal é obrigatória. Cada uma vai até 2000 caracteres, sem caracteres invisíveis.",
        "The description in the main language is required. Each one takes up to 2000 characters, with no invisible characters.",
        "La descripción en el idioma principal es obligatoria. Cada una llega a 2000 caracteres, sin caracteres invisibles.",
      );
    case "controller_name":
      return PLAIN(
        lang,
        tri(
          lang,
          "De 2 a 120 caracteres",
          "2 to 120 characters",
          "De 2 a 120 caracteres",
        ),
      );
    case "controller_country":
      return tri(
        lang,
        "As duas letras do código ISO do país, como BR.",
        "The country's two-letter ISO code, like BR.",
        "Las dos letras del código ISO del país, como BR.",
      );
    case "privacy_contact":
      return tri(
        lang,
        "Isto não é um e-mail nem uma página https.",
        "This is neither an email address nor an https page.",
        "Esto no es un correo ni una página https.",
      );
    case "privacy_url":
    case "support_url":
    case "terms_url":
      return HTTPS(lang);
    default:
      return checkField(lang);
  }
}

/** What is wrong with a release field, in words under it. */
export function releaseFieldMessage(path: string, lang: UiLang) {
  if (/^third_parties\.\d+\.origin$/.test(path))
    return tri(
      lang,
      "Use a origem https do serviço, como https://api.exemplo.com.",
      "Use the service's https origin, like https://api.example.com.",
      "Usa el origen https del servicio, como https://api.ejemplo.com.",
    );
  if (/^third_parties\.\d+\.purpose$/.test(path))
    return PLAIN(
      lang,
      tri(
        lang,
        "Diga para que o serviço serve, em até 200 caracteres",
        "Say what the service is for, in up to 200 characters",
        "Di para qué sirve el servicio, en hasta 200 caracteres",
      ),
    );
  switch (path) {
    case "entry_url":
    case "data_events_url":
      return HTTPS(lang);
    case "third_parties":
      return tri(
        lang,
        "Cada terceiro precisa de uma origem https e de uma finalidade, sem caracteres invisíveis, e são no máximo 20.",
        "Each third party needs an https origin and a purpose, with no invisible characters, and there are at most 20.",
        "Cada tercero necesita un origen https y una finalidad, sin caracteres invisibles, y son como máximo 20.",
      );
    case "notes":
      return PLAIN(
        lang,
        tri(
          lang,
          "Até 2000 caracteres",
          "Up to 2000 characters",
          "Hasta 2000 caracteres",
        ),
      );
    default:
      return checkField(lang);
  }
}

/**
 * The form-level line when the fields are refused: what is wrong is said
 * under each one, and the first is focused.
 */
export function fieldsRefusedMessage(lang: UiLang) {
  return tri(
    lang,
    "Alguns campos não estão certos. O que corrigir está escrito embaixo de cada um.",
    "Some fields are not right. What to fix is written under each one.",
    "Algunos campos no están bien. Lo que hay que corregir está escrito debajo de cada uno.",
  );
}

/** A release's newest check, put in place on the newest copy of the app. */
export function withReleaseCheck(
  app: ArcadeOwnerView,
  releaseId: string,
  check: UrlCheck,
): ArcadeOwnerView {
  return {
    ...app,
    releases: app.releases.map((one) =>
      one.id === releaseId ? { ...one, last_check: check } : one,
    ),
  };
}

/**
 * One image slot of the draft changed, on the newest copy of the app, so two
 * uploads that finish in either order both stay on the page. Null when the
 * copy has no draft yet: the upload made one, and only a read can show it.
 */
export function withDraftMedia(
  app: ArcadeOwnerView,
  slot: { kind: ArcadeMediaKind; position: number },
  media: ArcadeMedia | null,
): ArcadeOwnerView | null {
  const draft = app.listing.draft;
  if (!draft) return null;
  const others = draft.media.filter(
    (one) => !(one.kind === slot.kind && one.position === slot.position),
  );
  return {
    ...app,
    listing: {
      ...app.listing,
      draft: { ...draft, media: media ? [...others, media] : others },
    },
  };
}
