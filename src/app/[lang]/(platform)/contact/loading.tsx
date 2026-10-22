import {
  contactFieldClass,
  contactFormClass,
  contactFrameClass,
  contactHeaderClass,
  contactMainClass,
  contactPageClass,
  contactPairClass,
  contactPanelClass,
  contactTilesClass,
} from "@/features/contact/contact-classes";
import { ContactMosaic } from "@/features/contact/components/contact-page";

/**
 * Contato while it loads, in the page's own frame and classes: the title
 * and its two lines of lead, the six subject tiles, the name and e-mail,
 * the message, the button and the line for business, and the panel with
 * its tiles (which wait for nothing) and its words and two rows at the
 * bottom.
 */
export default function Loading() {
  return (
    // A div, not a `main`: Next keeps this mounted while the page streams in
    // beside it (`PageSkeleton` says why).
    <div className={contactPageClass} aria-busy="true" aria-hidden>
      <div className={contactFrameClass}>
        <div className={contactMainClass}>
          <div className={contactHeaderClass}>
            <span className="skeleton-block h-8 w-[min(16rem,70%)] sm:h-9" />
            <span className="skeleton-block h-6 w-full max-w-[640px]" />
            <span className="skeleton-block h-6 w-[62%] max-w-[400px]" />
          </div>
          <div className={contactFormClass}>
            <div className={contactFieldClass}>
              <span className="skeleton-block h-4.5 w-16" />
              <div className={contactTilesClass}>
                {Array.from({ length: 6 }, (_, tile) => (
                  <span
                    key={tile}
                    className="skeleton-block block min-h-19 rounded-9"
                  />
                ))}
              </div>
            </div>
            <div className={contactPairClass}>
              <div className={contactFieldClass}>
                <span className="skeleton-block h-4.5 w-28" />
                <span className="skeleton-block h-11 w-full rounded-10" />
              </div>
              {/* The e-mail, with the line under it. */}
              <div className={contactFieldClass}>
                <span className="skeleton-block h-4.5 w-16" />
                <span className="skeleton-block h-11 w-full rounded-10" />
                <span className="skeleton-block h-4.5 w-[72%]" />
              </div>
            </div>
            <div className={contactFieldClass}>
              <span className="skeleton-block h-4.5 w-20" />
              {/* The message's box, at the textarea's minimum. */}
              <span className="skeleton-block h-36 w-full rounded-10" />
              <span className="skeleton-block h-4.5 w-[56%]" />
            </div>
            <span className="skeleton-block h-11 w-full rounded-10" />
          </div>
          <span className="skeleton-block mx-auto h-4.5 w-[min(22rem,80%)]" />
        </div>
        <div className={contactPanelClass}>
          <ContactMosaic />
          <div className="flex min-w-0 flex-col gap-2">
            <span className="skeleton-block h-7 w-[70%]" />
            <span className="skeleton-block h-5 w-full max-w-[460px]" />
            <span className="skeleton-block h-5 w-[64%]" />
          </div>
          <div className="grid min-w-0 gap-2">
            <span className="skeleton-block h-17 w-full rounded-9" />
            <span className="skeleton-block h-17 w-full rounded-9" />
          </div>
        </div>
      </div>
    </div>
  );
}
