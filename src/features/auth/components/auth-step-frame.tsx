import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { authCardClass, authFrameClass } from "./auth-ui";

/**
 * A step of signing up or in that stands alone (choosing a username, the
 * birth date, a new password): its page, the line of steps, and the form
 * the route waits with. A plain module, shared by the pages, their client
 * forms and the routes' `loading.tsx`, so the form waits where it lands.
 * The card and its picture around them are the sign-in pages' layout's
 * (`(access)/layout.tsx`).
 */

export function AuthStepFrame({ children }: { children: ReactNode }) {
  return <main className={authFrameClass}>{children}</main>;
}

const stepClass =
  "grid size-6 place-items-center rounded-full border border-control bg-inset";

/** A step reached: done (a check) or the one on screen. */
const reachedClass = "border-brand/50 bg-brand-wash text-fg";

/**
 * Where sign-up is: the username (1), then the birth date (2), joined by a
 * line. Said in words to a screen reader; the circles are drawn for the eye.
 */
export function OnboardingSteps({
  lang,
  current,
}: {
  lang: UiLang;
  current: 1 | 2;
}) {
  return (
    <div className="text-11 text-muted tabular-nums">
      <span className="sr-only">
        {tri(
          lang,
          `Etapa ${current} de 2`,
          `Step ${current} of 2`,
          `Paso ${current} de 2`,
        )}
      </span>
      <span
        className="grid w-max grid-cols-[24px_44px_24px] items-center"
        aria-hidden
      >
        <span className={cn(stepClass, reachedClass)}>
          {current > 1 ? <Check size={12} /> : 1}
        </span>
        <span className="h-px bg-brand/40" />
        <span className={cn(stepClass, current === 2 && reachedClass)}>2</span>
      </span>
    </div>
  );
}

/**
 * One line of the step's title (30px, 1.08) and of its help (14px,
 * relaxed), as tall as the text they stand for.
 */
const titleLine = "flex h-[1.08em] items-center text-30";
const leadLine = "flex h-[1.625em] items-center text-14";

/**
 * Where the Portuguese text of each step takes one line fewer, measured with
 * Inter at the width of the form's column (a container query, so a larger
 * reading size moves them with the text): the username's title ("Escolha
 * seu nome de usuário") fits one line from 24.75rem, which only the column
 * beside the picture reaches (from 1024px), and its help two from 20rem
 * (three on a 375px phone, two from a 390px one); the new password's title
 * one line from 17.125rem and its help one from 21.875rem. On a 320px
 * phone the first three wrap; the last wraps on every phone.
 */
const lines: Record<
  "username" | "password",
  { title: string; lead: readonly string[] }
> = {
  username: {
    title: "@min-[24.75rem]/auth:hidden",
    lead: ["", "@min-[20rem]/auth:hidden", ""],
  },
  password: {
    title: "@min-[17.125rem]/auth:hidden",
    lead: ["", "@min-[21.875rem]/auth:hidden"],
  },
};

/** A label (12px) over a 44px field, as `authLabelClass` spaces them. */
export function FieldSkeleton({ labelWidth }: { labelWidth: string }) {
  return (
    <span className="flex flex-col gap-2">
      <span className="flex h-[1.5em] items-center text-12">
        <span className={cn("skeleton-block h-3", labelWidth)} />
      </span>
      <span className="skeleton-block h-11 w-full rounded-10" />
    </span>
  );
}

/**
 * The step before its form arrives, in the frame's column. Hidden rather
 * than named, like the site's other route skeletons, and a div rather than
 * a second `main` beside the page Next streams in.
 *
 * The onboarding route draws the username step or the birth date step and
 * its wait state cannot tell which, so it draws the username step, the one
 * every new account sees first: the line of steps, the title and its help,
 * the field, its hint (one line at every width), the button and "Sair"
 * under a rule. The new password step has two fields and nothing around
 * them.
 */
export function AuthStepSkeleton({ step }: { step: "username" | "password" }) {
  const username = step === "username";
  const { title, lead } = lines[step];
  return (
    <div className={authFrameClass} aria-busy="true" aria-hidden>
      <div className={cn(authCardClass, "@container/auth")}>
        {username && <span className="skeleton-block h-6 w-23 rounded-full" />}
        <span className="flex flex-col gap-2">
          <span className="flex flex-col">
            <span className={titleLine}>
              <span className="skeleton-block h-6 w-3/4" />
            </span>
            <span className={cn(titleLine, title)}>
              <span className="skeleton-block h-6 w-1/3" />
            </span>
          </span>
          <span className="flex flex-col">
            {lead.map((shown, index) => (
              <span key={index} className={cn(leadLine, shown)}>
                <span
                  className={cn(
                    "skeleton-block h-3",
                    index === lead.length - 1 ? "w-1/2" : "w-full",
                  )}
                />
              </span>
            ))}
          </span>
        </span>
        <span className="flex flex-col gap-4">
          {username ? (
            <span className="flex flex-col gap-2">
              <FieldSkeleton labelWidth="w-20" />
              <span className="flex h-4.5 items-center">
                <span className="skeleton-block h-3 w-4/5" />
              </span>
            </span>
          ) : (
            <>
              <FieldSkeleton labelWidth="w-24" />
              <FieldSkeleton labelWidth="w-28" />
            </>
          )}
          <span className="skeleton-block h-11 w-full rounded-10" />
        </span>
        {username && (
          <span className="flex justify-center border-t border-line pt-4">
            <span className="flex h-10 items-center">
              <span className="skeleton-block h-3.5 w-16" />
            </span>
          </span>
        )}
      </div>
    </div>
  );
}

export { titleLine as authTitleLineClass, leadLine as authLeadLineClass };
