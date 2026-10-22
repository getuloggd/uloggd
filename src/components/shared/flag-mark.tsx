import { flagEmoji } from "@/shared/constants/countries";
import { withEmoji } from "@/shared/text/emoji";
import { cn } from "@/shared/utils/utils";

/**
 * A country's flag as an option's icon, beside a language or a rating board
 * in a select (`components/ui/select.tsx`). It goes through the same twemoji
 * pass as the rest of the site, since a Windows browser draws a flag emoji as
 * the two letters it is made of. Decorative: the name beside it says what it
 * is.
 */
export function FlagMark({
  region,
  className,
}: {
  /** The country's two letters ("BR"), or "EU". */
  region: string;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex flex-none items-center [&_.twemoji]:size-4 [&_.twemoji]:rounded-[3px]",
        className,
      )}
    >
      {withEmoji(flagEmoji(region))}
    </span>
  );
}
