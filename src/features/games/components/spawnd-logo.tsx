import Image from "next/image";
import { cn } from "@/shared/utils/utils";

/**
 * spawnd's logo: the full wordmark, or the compact mark beside a label.
 *
 * Sized by the caller. The class names stay as hooks for the places that
 * still size it from a stylesheet (a game card's badge, search results).
 */
export function SpawndLogo({
  compact = false,
  className,
}: {
  compact?: boolean;
  className?: string;
}) {
  return (
    <Image
      src={compact ? "/spawnd-mark.svg" : "/spawnd-logo.svg"}
      alt="spawnd"
      width={compact ? 32 : 144}
      height={44}
      className={cn(
        "block w-auto object-contain",
        compact ? "spawnd-logo-mark" : "spawnd-logo-full h-7.5",
        className,
      )}
    />
  );
}
