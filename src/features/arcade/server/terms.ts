import "server-only";
import { createHash } from "node:crypto";
import {
  getLegalContent,
  isLegalDocument,
  legalLocales,
  type LegalDocument,
} from "@/features/legal/legal-content";

const DOCUMENT = "arcade-developer-terms";

/**
 * The sha256 of the Arcade developer terms this build shows, stored with the
 * developer's acceptance (`arcade.md` 5.6) so the acceptance names the exact
 * text. The terms exist in pt-BR and en, each binding in its language, so
 * the digest covers both: one version, one text, one hash. Null while the
 * document is not in this build, and enabling is then refused.
 */
export function arcadeTermsSha256() {
  if (!isLegalDocument(DOCUMENT)) return null;
  const texts = legalLocales.map((lang) =>
    getLegalContent(lang, DOCUMENT as LegalDocument),
  );
  return createHash("sha256").update(JSON.stringify(texts)).digest("hex");
}
