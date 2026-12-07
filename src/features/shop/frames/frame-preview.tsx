import { Avatar, type AvatarPerson } from "@/components/shared/avatar";
import type { FrameMotion } from "@/features/shop/frames/avatar-frame";
import type { FrameSlug } from "@/features/shop/shop-types";
import { cn } from "@/shared/utils/utils";

/** Who the frames are shown on when nobody is signed in: the site's letter. */
const MANNEQUIN: AvatarPerson = { username: "uloggd" };

/**
 * A frame shown on the reader's own avatar (or on the site's letter for a
 * visitor), sized as a whole: the avatar is 72% of the box and the frame
 * fills the rest, as it spills past an avatar anywhere else.
 */
export function FramePreview({
  frame,
  size,
  wearer,
  motion = "ambient",
  className,
}: {
  frame: FrameSlug;
  /** CSS pixels, square: the frame's whole box. */
  size: number;
  wearer: AvatarPerson | null;
  motion?: FrameMotion;
  className?: string;
}) {
  return (
    <span
      className={cn("relative block flex-none", className)}
      style={{ width: size, height: size }}
      data-frame-preview={frame}
    >
      <span className="@container absolute inset-[14%] grid">
        <Avatar
          person={{ ...(wearer ?? MANNEQUIN), avatar_frame: frame }}
          size="xl"
          frameMotion={motion}
          className="size-full text-[40cqw]"
        />
      </span>
    </span>
  );
}
