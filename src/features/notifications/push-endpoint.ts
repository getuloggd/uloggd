/**
 * The form field a sign-out sends this browser's push endpoint in, so the
 * accounts leaving the browser stop being pushed to here
 * (`forgetBrowserPush`).
 */
export const PUSH_ENDPOINT_FIELD = "push_endpoint";

/**
 * This browser's push endpoint, or null: no support, no service worker, or
 * no subscription. Never waits on `navigator.serviceWorker.ready`, which does
 * not settle without a registration, and gives up after a moment, because
 * signing out must not hang on it.
 */
export async function browserPushEndpoint(
  timeoutMs = 1500,
): Promise<string | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator))
    return null;
  const lookup = (async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    const subscription = await registration?.pushManager?.getSubscription();
    return subscription?.endpoint ?? null;
  })().catch(() => null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
  });
  try {
    return await Promise.race([lookup, late]);
  } finally {
    clearTimeout(timer);
  }
}
