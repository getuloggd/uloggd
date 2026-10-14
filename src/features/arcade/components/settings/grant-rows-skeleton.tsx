/**
 * The Arcade grants card's rows while they load, in a grant's shape: the
 * icon and two lines, the nickname strip and the two buttons under them.
 * The route's skeleton and the card's own read draw this same placeholder,
 * so the card keeps one height from the first paint until the list comes.
 */
export function ArcadeGrantRowsSkeleton() {
  return (
    <span
      className="flex flex-col gap-1.5"
      aria-hidden
      data-arcade-grant-skeleton
    >
      {Array.from({ length: 2 }, (_, index) => (
        <span
          key={index}
          className="flex flex-col gap-3 rounded-9 border border-edge bg-raised px-3.5 py-3"
        >
          <span className="flex items-start gap-3">
            <span className="skeleton-block size-9 flex-none rounded-[22%]" />
            <span className="flex flex-1 flex-col gap-1.5">
              <span className="skeleton-block h-3.5 w-32" />
              <span className="skeleton-block h-2.5 w-48 max-w-full" />
            </span>
          </span>
          <span className="skeleton-block h-12.5 w-full rounded-8 pointer-coarse:h-14.5" />
          <span className="flex gap-1.5">
            <span className="skeleton-block h-10 w-24 rounded-8" />
            <span className="skeleton-block h-10 w-36 rounded-8" />
          </span>
        </span>
      ))}
    </span>
  );
}
