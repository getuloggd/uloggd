import { portalCard } from "@/features/developers/components/portal/portal-ui";
import { cn } from "@/shared/utils/utils";

/**
 * The Arcade pages before their read lands, in the portal's own frame: the
 * page heading, then the shape of what that page draws. Drawn by the
 * section's `loading.tsx` and by each page while the app's Arcade state is
 * read, so the two cannot drift. Plain markup, for a server file too.
 */

export type ArcadePage =
  "overview" | "listing" | "releases" | "players" | "override";

/** Which page a portal address is, from the segment after `arcade`. */
export function arcadePageFromPath(pathname: string): ArcadePage {
  const rest = pathname.split("/arcade")[1] ?? "";
  if (rest.startsWith("/listing")) return "listing";
  if (rest.startsWith("/releases")) return "releases";
  if (rest.startsWith("/players")) return "players";
  if (rest.startsWith("/override")) return "override";
  return "overview";
}

// The portal's own card, so a placeholder keeps the look of the page it
// stands in for.
const card = portalCard;

/**
 * How many lines each page's lead takes, measured in pt-BR (the product's
 * first language; the skeleton cannot know the language) at 15px Inter:
 * `lines` where its column is wide, and one line more for each width in
 * `extra` the column is narrower than. The column is read by a container
 * query on the heading itself, so the sidebar, the page's padding and a
 * scrollbar all count, and in rem, so a larger reading size moves the width
 * with the text.
 */
const LEAD: Record<ArcadePage, { lines: number; extra: string[] }> = {
  // One line from 600px.
  overview: { lines: 1, extra: ["@min-[37.5rem]/lead:hidden"] },
  // Two lines from 467px.
  listing: { lines: 2, extra: ["@min-[29.1875rem]/lead:hidden"] },
  // Two lines from 426px.
  releases: { lines: 2, extra: ["@min-[26.625rem]/lead:hidden"] },
  // Two lines from 389px.
  players: { lines: 2, extra: ["@min-[24.3125rem]/lead:hidden"] },
  // Two lines from 514px, three from 357px, four below: a 375px phone's
  // column is under 357px.
  override: {
    lines: 2,
    extra: ["@min-[32.125rem]/lead:hidden", "@min-[22.3125rem]/lead:hidden"],
  },
};

const leadLine = "flex h-[1.625em] items-center";

/** A line of the heading's lead: `pageLeadClass` sets a 24px line. */
const headingLine = "flex h-6 items-center";

/**
 * `ArcadeScreen`'s header, as `PageHeaderSkeleton` draws a page's: the
 * title's line (32px, 36px from 621px), then the lead's lines (24px each,
 * at most 640px wide), so the page under them lands where the real heading
 * puts it. Every page links its guide: below the lead on a phone, a row of
 * its own; from `md` right after the title, where it is shorter than the
 * title's line and adds nothing.
 */
function Heading({ page }: { page: ArcadePage }) {
  const { lines, extra } = LEAD[page];
  return (
    <div className="@container/lead flex max-w-[720px] flex-col gap-2">
      <span className="flex h-8 items-center gap-4 sm:h-9">
        <span className="skeleton-block h-8 w-64 max-w-full sm:h-9" />
        <span className="skeleton-block hidden h-4 w-14 flex-none rounded-4 md:block" />
      </span>
      <span className="grid max-w-[640px] text-15">
        {extra.map((hidden) => (
          <span key={hidden} className={cn(headingLine, hidden)}>
            <span className="skeleton-block h-4 w-full rounded-6" />
          </span>
        ))}
        {Array.from({ length: lines }, (_, index) => (
          <span key={index} className={headingLine}>
            <span
              className={cn(
                "skeleton-block h-4 rounded-6",
                lines === 1
                  ? "w-[min(560px,100%)]"
                  : index < lines - 1
                    ? "w-full"
                    : "w-2/5",
              )}
            />
          </span>
        ))}
      </span>
      <span className="flex h-8 items-center md:hidden">
        <span className="skeleton-block h-4 w-16 rounded-4" />
      </span>
    </div>
  );
}

function Lines({ count, className }: { count: number; className?: string }) {
  return (
    <span className={cn("grid gap-2.5", className)}>
      {Array.from({ length: count }, (_, index) => (
        <span
          key={index}
          className="skeleton-block h-3.5 rounded-4"
          style={{ width: `${[86, 64, 74, 52, 68][index % 5]}%` }}
        />
      ))}
    </span>
  );
}

function Card({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn(card, "flex flex-col gap-4 p-5 sm:p-6", className)}>
      {children}
    </div>
  );
}

/**
 * The development URL page under its heading, as it stands once a URL was
 * saved (active or expired, the page's usual state after the first visit):
 * the state with its host and button, the form's two fields and its footer
 * with Remover and Salvar, then the two notes that are always there. Each
 * text row is its own line box, in the size the page sets it in. Drawn by
 * the page skeleton and by the page itself while it reads the development
 * URL, so the two land in the same place.
 */
export function ArcadeOverrideSkeleton() {
  return (
    <div className="flex max-w-[720px] flex-col gap-6" aria-hidden>
      <Card className="gap-3">
        <span className="flex h-[1.5em] items-center gap-3 text-17">
          <span className="skeleton-block h-5 w-20 rounded-6" />
          <span className="skeleton-block h-5 w-16 rounded-full" />
        </span>
        <span className="flex h-[1.625em] items-center text-13">
          <span className="skeleton-block h-3.5 w-[min(16rem,80%)] rounded-4" />
        </span>
        <span className="flex h-[1.5em] items-center gap-3 text-13">
          <span className="skeleton-block h-3.5 w-28 rounded-4" />
          <span className="skeleton-block h-3.5 w-32 rounded-4" />
        </span>
        <span className="skeleton-block mt-1 h-10 w-full rounded-10 sm:w-44" />
      </Card>
      <Card className="gap-5">
        {Array.from({ length: 2 }, (_, index) => (
          <span key={index} className="grid gap-2">
            <span className="flex h-[1.5em] items-center text-12">
              <span className="skeleton-block h-3 w-28 rounded-4" />
            </span>
            <span className="skeleton-block h-11 w-full rounded-10" />
            <span className="flex h-[1.375em] items-center text-11">
              <span className="skeleton-block h-3 w-3/4 rounded-4" />
            </span>
          </span>
        ))}
        <span className="flex flex-col gap-3 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-between">
          <span className="flex h-[1.5em] items-center text-12">
            <span className="skeleton-block h-3 w-40 rounded-4" />
          </span>
          <span className="flex flex-col gap-2 sm:flex-row">
            <span className="skeleton-block h-10 w-full rounded-10 sm:w-28" />
            <span className="skeleton-block h-10 w-full rounded-10 sm:w-28" />
          </span>
        </span>
      </Card>
      <span className="grid gap-3">
        <span className="skeleton-block h-17 rounded-10 sm:h-12" />
        <span className="skeleton-block h-17 rounded-10 sm:h-12" />
      </span>
    </div>
  );
}

export function ArcadePageSkeleton({ page }: { page: ArcadePage }) {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-hidden>
      <Heading page={page} />
      {/* The overview of a game with Arcade on, as a live game with nothing
          waiting draws it, the state a developer comes back to: the next
          step, its state, three summaries (live release, store page, player
          data) and the timeline. Only a game removed or stopped by
          moderation, a rare state no placeholder can know before the read,
          has no next step card. */}
      {page === "overview" && (
        <>
          {/* The step's label, then its sentence in the step's lines (15px,
              relaxed). The live sentence, measured in pt-BR at 15px
              semibold, is 566px: one line where its column is at least
              35.5rem, two from 18.5rem, three from 15rem and four below
              (the ~230px a tablet leaves beside the button), the column
              read by a container query, as the heading's lead is. The column is the
              card's width less its button (the guide's link, about 9rem)
              from `sm`, and all of it on a phone, with the button under. */}
          <Card className="gap-3 sm:flex-row sm:items-center sm:gap-6">
            <span className="@container/step flex min-w-0 flex-1 flex-col gap-1">
              <span className="flex h-[1.5em] items-center text-12">
                <span className="skeleton-block h-3 w-24 rounded-4" />
              </span>
              <span className="grid text-15">
                <span className={cn(leadLine, "@min-[15rem]/step:hidden")}>
                  <span className="skeleton-block h-4 w-full rounded-6" />
                </span>
                <span className={cn(leadLine, "@min-[18.5rem]/step:hidden")}>
                  <span className="skeleton-block h-4 w-full rounded-6" />
                </span>
                <span className={cn(leadLine, "@min-[35.5rem]/step:hidden")}>
                  <span className="skeleton-block h-4 w-full rounded-6" />
                </span>
                <span className={leadLine}>
                  <span className="skeleton-block h-4 w-3/5 rounded-6" />
                </span>
              </span>
            </span>
            <span className="skeleton-block h-10 w-full flex-none rounded-10 sm:w-36" />
          </Card>
          {/* The state: its title's line (17px) with the pill, and the one
              line a live game's address takes (13px, relaxed). */}
          <Card className="gap-3">
            <span className="flex h-[1.5em] items-center gap-3 text-17">
              <span className="skeleton-block h-5 w-20 rounded-6" />
              <span className="skeleton-block h-5 w-16 rounded-full" />
            </span>
            <span className="flex h-[1.625em] items-center text-13">
              <span className="skeleton-block h-3.5 w-[min(18rem,80%)] rounded-4" />
            </span>
          </Card>
          <div className="grid gap-4 lg:grid-cols-3">
            {Array.from({ length: 3 }, (_, index) => (
              <Card key={index} className="gap-3 p-5 sm:p-5">
                <span className="skeleton-block h-4.5 w-32 rounded-6" />
                <Lines count={2} />
                <span className="skeleton-block h-10 w-32 rounded-10" />
              </Card>
            ))}
          </div>
          <Card>
            <span className="skeleton-block h-5 w-28 rounded-6" />
            <Lines count={4} />
          </Card>
        </>
      )}
      {page === "listing" && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)] lg:items-start">
          <Card>
            {Array.from({ length: 5 }, (_, index) => (
              <span key={index} className="grid gap-2">
                <span className="skeleton-block h-3 w-24 rounded-4" />
                <span className="skeleton-block h-11 w-full rounded-10" />
              </span>
            ))}
          </Card>
          <Card>
            <span className="skeleton-block h-4.5 w-28 rounded-6" />
            <span className="skeleton-block aspect-video w-full rounded-10" />
            <Lines count={3} />
          </Card>
        </div>
      )}
      {page === "releases" && (
        <>
          <span className="skeleton-block h-10 w-44 rounded-10" />
          <div className={cn(card, "divide-y divide-line")}>
            {Array.from({ length: 3 }, (_, index) => (
              <span key={index} className="flex items-center gap-4 p-4">
                <span className="grid min-w-0 flex-1 gap-2">
                  <span className="skeleton-block h-4 w-40 rounded-4" />
                  <span className="skeleton-block h-3 w-[min(420px,90%)] rounded-4" />
                </span>
                <span className="skeleton-block h-5 w-20 rounded-full" />
              </span>
            ))}
          </div>
        </>
      )}
      {page === "players" && (
        <div className="grid gap-4 sm:grid-cols-2">
          {Array.from({ length: 2 }, (_, index) => (
            <Card key={index}>
              <span className="skeleton-block h-3.5 w-28 rounded-4" />
              <span className="skeleton-block h-9 w-16 rounded-8" />
              <Lines count={1} />
            </Card>
          ))}
        </div>
      )}
      {page === "override" && <ArcadeOverrideSkeleton />}
    </div>
  );
}
