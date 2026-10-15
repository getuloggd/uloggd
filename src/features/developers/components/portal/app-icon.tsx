import Image from "next/image";
import { appInitials } from "@/features/developers/app-types";
import { getMediaUrl } from "@/features/media/media-url";
import { cn } from "@/shared/utils/utils";

/**
 * An app's icon: its image, or its initials on a plain square until it has
 * one ("Meu Projeto" is MP), the way the portal's grid shows apps nobody
 * has pictured yet. `size` is the square in pixels; a class that sizes it
 * instead (the grid's tiles fill their column) keeps the picture square and
 * the initials in proportion to `size`.
 */
export function AppIcon({
  name,
  iconUrl,
  size,
  className,
}: {
  name: string;
  iconUrl: string | null;
  size: number;
  className?: string;
}) {
  if (iconUrl)
    return (
      <Image
        className={cn("flex-none rounded-[22%] object-cover", className)}
        src={getMediaUrl(iconUrl)}
        alt=""
        width={size}
        height={size}
        // Square at its size unless a class sizes it: the base style lets an
        // image keep its own proportions.
        style={className ? undefined : { width: size, height: size }}
      />
    );
  const fontSize = Math.round(size * 0.3);
  return (
    <span
      className={cn(
        "grid flex-none place-items-center rounded-[22%] border border-line bg-raised font-semibold tracking-[0.02em] text-dim select-none",
        className,
      )}
      style={className ? { fontSize } : { width: size, height: size, fontSize }}
      aria-hidden
    >
      {appInitials(name)}
    </span>
  );
}
