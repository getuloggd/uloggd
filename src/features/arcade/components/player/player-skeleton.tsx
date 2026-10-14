/**
 * A player page while it loads, in the player's own shape: the bar (icon,
 * its lines, three controls; the warning row under it below 1024px) and the
 * stage with the cover's mark, title and line where the cover lands. The
 * page itself is a full load, so this shows only for the moment the server
 * takes to read the game.
 */
export function PlayerSkeleton() {
  return (
    <div
      className="flex min-h-0 flex-1 flex-col bg-page"
      aria-busy="true"
      aria-hidden
    >
      <div className="flex-none border-b-2 border-line-strong bg-panel">
        <div className="flex min-h-13 items-center gap-2.5 px-2.5 py-1.5 sm:gap-3 sm:px-4">
          <span className="skeleton-block size-8 flex-none rounded-[22%]" />
          {/* The name, then "Jogo da comunidade" and the host: one line
              from 621px, two on a phone, where the host has its own. */}
          <span className="grid min-w-0 flex-1 gap-1.5">
            <span className="skeleton-block h-3.5 w-32 max-w-full" />
            <span className="skeleton-block h-2.5 w-24 max-w-full sm:w-44" />
            <span className="skeleton-block h-2.5 w-36 max-w-full sm:hidden" />
          </span>
          <span className="skeleton-block hidden h-3.5 w-72 flex-none lg:block" />
          <span className="flex flex-none items-center gap-0.5 sm:gap-1">
            <span className="skeleton-block size-9 rounded-8 pointer-coarse:size-11 md:w-28" />
            <span className="skeleton-block size-9 rounded-8 pointer-coarse:size-11 md:w-24" />
            <span className="skeleton-block size-9 rounded-8 pointer-coarse:size-11 sm:w-22" />
          </span>
        </div>
        <span className="flex border-t border-line px-3 py-1.5 sm:px-4 lg:hidden">
          <span className="skeleton-block h-3 w-64 max-w-full" />
        </span>
      </div>
      <div className="grid min-h-0 flex-1 place-items-center px-5 py-8">
        <span className="flex w-full max-w-[420px] flex-col items-center gap-3">
          <span className="skeleton-block size-14 rounded-16" />
          <span className="skeleton-block h-5.5 w-48 max-w-full" />
          <span className="skeleton-block h-3.5 w-60 max-w-full" />
        </span>
      </div>
    </div>
  );
}
