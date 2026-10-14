import Image from "next/image";
import { Gamepad2 } from "lucide-react";
import { getMediaUrl } from "@/features/media/media-url";
import { cn } from "@/shared/utils/utils";

/**
 * A game's icon: the square the developer uploaded, or a controller on a
 * plain tile until there is one. The size is set on the element itself,
 * because the base style lets an image keep its own proportions and an icon
 * uploaded at another shape would otherwise stretch the row it sits in.
 */
export function ArcadeIcon({
  src,
  size,
  className,
}: {
  src: string | null;
  size: number;
  className?: string;
}) {
  if (src)
    return (
      <Image
        className={cn(
          "flex-none rounded-[22%] border border-line object-cover",
          className,
        )}
        src={getMediaUrl(src)}
        alt=""
        width={size}
        height={size}
        style={{ width: size, height: size }}
      />
    );
  return (
    <span
      className={cn(
        "grid flex-none place-items-center rounded-[22%] border border-line bg-raised text-muted",
        className,
      )}
      style={{ width: size, height: size }}
      aria-hidden
    >
      <Gamepad2 size={Math.round(size * 0.5)} strokeWidth={1.8} />
    </span>
  );
}
