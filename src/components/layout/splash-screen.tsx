import Image from "next/image";

/**
 * The splash screen: the mark, centred on the page's own colour, while the
 * site opens. Like an app's, it greets the first page of a visit, once per
 * tab: a reload or a link inside the site goes straight to the page.
 *
 * Whether it shows is decided by `splashBootstrapScript`, in <head>, before
 * the first paint (the way the theme is), so it never flashes in and out:
 * it sets `data-splash="show"` on <html>, and without that the screen is not
 * displayed at all. `SplashDismiss` takes it away once the page has hydrated;
 * if that never happens, a CSS animation does after a few seconds.
 *
 * Nobody waits for it: the page renders underneath, and it leaves as soon as
 * the page can be used (after about half a second at least, so it does not
 * blink). Automated browsers and crawlers never see it.
 */

export const SPLASH_STORAGE_KEY = "uloggd-splash";

export const splashBootstrapScript = `(() => {
  try {
    if (navigator.webdriver) return;
    if (/bot|crawl|spider|slurp|lighthouse|headless|preview/i.test(navigator.userAgent)) return;
    if (sessionStorage.getItem(${JSON.stringify(SPLASH_STORAGE_KEY)})) return;
    sessionStorage.setItem(${JSON.stringify(SPLASH_STORAGE_KEY)}, "1");
    document.documentElement.dataset.splash = "show";
  } catch {}
})();`;

export function SplashScreen() {
  return (
    <div
      className="fixed inset-0 z-(--layer-splash) hidden place-items-center bg-page transition-[opacity,visibility] duration-300 ease-out in-data-[splash=leaving]:grid in-data-[splash=leaving]:pointer-events-none in-data-[splash=leaving]:opacity-0 in-data-[splash=show]:grid in-data-[splash=show]:animate-[splash-failsafe_300ms_ease-out_4s_forwards] motion-reduce:transition-none"
      aria-hidden
    >
      <Image
        className="size-22 rounded-[22%] animate-[splash-mark-in_420ms_cubic-bezier(0.2,0.8,0.2,1)_both] motion-reduce:animate-none"
        src="/icons/icon-192.png"
        alt=""
        width={88}
        height={88}
        priority
      />
    </div>
  );
}
