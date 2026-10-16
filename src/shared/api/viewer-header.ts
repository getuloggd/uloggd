/**
 * The account a page was rendered for, sent with a browser's writes.
 *
 * With several accounts in one browser, a tab left open on one account sends
 * its requests with whatever session is active now. A write that names an
 * account other than the session's is refused with 409 `account_changed`, and
 * the interface offers a reload. A request without it is not checked (raw
 * `fetch` callers, the previous build), and an API key never is.
 */
export const VIEWER_HEADER = "x-uloggd-viewer";
