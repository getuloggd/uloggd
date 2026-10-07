import { cn } from "@/shared/utils/utils";

// A status's colour where it is shown as a dot beside its name. Dropped has
// no token of its own; it was always this muted red.
const DOT: Record<string, string> = {
  completed: "bg-success",
  playing: "bg-brand-bright",
  on_hold: "bg-gold",
  dropped: "bg-[#b66f72]",
};

/** The dot in front of a status in the status menus. */
export function StatusDot({ status }: { status?: string | null }) {
  return (
    <span
      aria-hidden
      className={cn(
        "size-2 flex-none rounded-full bg-muted",
        status ? DOT[status.toLowerCase()] : undefined,
      )}
    />
  );
}
