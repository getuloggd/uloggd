import {
  FieldSkeleton,
  authLeadLineClass,
  authTitleLineClass,
} from "@/features/auth/components/auth-step-frame";
import {
  authCardClass,
  authFrameClass,
} from "@/features/auth/components/auth-ui";
import { cn } from "@/shared/utils/utils";

/**
 * The sign-in form while it loads, in the frame's column (the layout draws
 * the card and its picture, and they stay): the title and the line under
 * it, the two fields, the security check (65px), the button, then the
 * other ways in and the legal line, at the heights the form draws them.
 */
export default function Loading() {
  return (
    <div className={authFrameClass} aria-busy="true" aria-hidden>
      <div className={authCardClass}>
        <span className="flex flex-col gap-2">
          <span className={authTitleLineClass}>
            <span className="skeleton-block h-6 w-28" />
          </span>
          <span className={authLeadLineClass}>
            <span className="skeleton-block h-3 w-3/4" />
          </span>
        </span>
        <span className="flex flex-col gap-4">
          <FieldSkeleton labelWidth="w-12" />
          <FieldSkeleton labelWidth="w-14" />
          <span className="skeleton-block h-[65px] w-full rounded-8" />
          <span className="skeleton-block h-11 w-full rounded-10" />
        </span>
        <span className="flex flex-col gap-4">
          <span className="flex h-4.5 items-center gap-3">
            <span className="h-px flex-1 bg-line" />
            <span className="skeleton-block h-3 w-24" />
            <span className="h-px flex-1 bg-line" />
          </span>
          {/* The providers' row: icon over name below 19rem, side by side
              from it, as the form draws them. */}
          <span className="@container grid grid-cols-3 gap-2">
            {[0, 1, 2].map((provider) => (
              <span
                key={provider}
                className="skeleton-block min-h-16 rounded-10 @min-[19rem]:min-h-11"
              />
            ))}
          </span>
          <span className="skeleton-block h-20.5 w-full rounded-12" />
        </span>
        <span className="flex flex-col items-center">
          {["w-full", "w-1/2"].map((width) => (
            <span
              key={width}
              className="flex h-[1.625em] w-full items-center justify-center text-12"
            >
              <span className={cn("skeleton-block h-3", width)} />
            </span>
          ))}
        </span>
      </div>
    </div>
  );
}
