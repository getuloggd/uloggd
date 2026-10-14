import { cn } from "@/shared/utils/utils";

/**
 * The Arcade pages before their read lands, in the portal's own frame: the
 * page heading, then the shape of what that page draws. Drawn by the
 * section's `loading.tsx` and by each page while the app's Arcade state is
 * read, so the two cannot drift. Plain markup, for a server file too.
 */

export type ArcadePage = "overview" | "listing" | "releases" | "players";

/** Which page a portal address is, from the segment after `arcade`. */
export function arcadePageFromPath(pathname: string): ArcadePage {
  const rest = pathname.split("/arcade")[1] ?? "";
  if (rest.startsWith("/listing")) return "listing";
  if (rest.startsWith("/releases")) return "releases";
  if (rest.startsWith("/players")) return "players";
  return "overview";
}

const card = "rounded-16 border border-line bg-panel";

/**
 * How many lines each page's lead takes, measured in pt-BR (the longest of
 * the three; the skeleton cannot know the language) at 15px Inter: `lines`
 * where its column is wide, and one line more where the column is narrower
 * than the width `extra` hides it from. The column is read by a container
 * query on the heading itself, so the sidebar, the page's padding and a
 * scrollbar all count, and in rem, so a larger reading size moves the width
 * with the text.
 */
const LEAD: Record<ArcadePage, { lines: number; extra: string }> = {
  // One line from 600px.
  overview: { lines: 1, extra: "@min-[37.5rem]/lead:hidden" },
  // Two lines from 467px.
  listing: { lines: 2, extra: "@min-[29.1875rem]/lead:hidden" },
  // Two lines from 426px.
  releases: { lines: 2, extra: "@min-[26.625rem]/lead:hidden" },
  // Two lines from 389px.
  players: { lines: 2, extra: "@min-[24.3125rem]/lead:hidden" },
};

const leadLine = "flex h-[1.625em] items-center";

/**
 * `ArcadeScreen`'s header: the title's line box (1.1 of its size), then the
 * lead's lines (15px type, relaxed), so the page under them lands where the
 * real heading puts it.
 */
function Heading({ page }: { page: ArcadePage }) {
  const { lines, extra } = LEAD[page];
  return (
    <div className="@container/lead flex max-w-[720px] flex-col gap-2">
      <span className="flex h-[1.1em] items-center text-[clamp(1.5rem,3vw,2rem)]">
        <span className="skeleton-block h-[1em] w-64 max-w-full rounded-8" />
      </span>
      <span className="grid text-15">
        <span className={cn(leadLine, extra)}>
          <span className="skeleton-block h-4 w-full rounded-6" />
        </span>
        {Array.from({ length: lines }, (_, index) => (
          <span key={index} className={leadLine}>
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

export function ArcadePageSkeleton({ page }: { page: ArcadePage }) {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-hidden>
      <Heading page={page} />
      {/* The overview of a game with Arcade on, the common case: its state,
          three summaries (live release, store page, player data) and the
          timeline. */}
      {page === "overview" && (
        <>
          <Card className="gap-3">
            <span className="flex items-center gap-3">
              <span className="skeleton-block h-5 w-20 rounded-6" />
              <span className="skeleton-block h-5 w-16 rounded-full" />
            </span>
            <Lines count={2} />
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
    </div>
  );
}
