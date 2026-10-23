/**
 * A codec failure, as an error event the client error reporter sends on
 * (`ClientErrorReporter`). The message names what failed (the dialect, the
 * block types, an error's name), never the author's text. Nothing outside
 * a browser.
 */
export function reportCodecFailure(message: string) {
  if (typeof window === "undefined" || typeof ErrorEvent === "undefined")
    return;
  window.dispatchEvent(new ErrorEvent("error", { message }));
}
