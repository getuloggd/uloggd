/**
 * The version of the Arcade developer terms a publisher accepts. The database
 * stores it with the sha256 of the document's text in both languages
 * (`features/arcade/server/terms.ts`), so any change to the wording in
 * `legal-content.ts` is a new version and a new acceptance.
 *
 * It lives apart from the text so the portal's client pages (enabling Arcade,
 * accepting changed terms) name the version without carrying the legal
 * documents to the browser; `legal-content.ts` re-exports it beside them.
 */
export const ARCADE_DEVELOPER_TERMS_VERSION = "2026-10-13";
