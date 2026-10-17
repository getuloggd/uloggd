import Image from "next/image";
import { cva } from "class-variance-authority";
import { getMediaUrl } from "@/features/media/media-url";
import { avatarInitial } from "@/features/profile/avatar";
import { cn } from "@/shared/utils/utils";

/**
 * Somebody's picture, or their letter where they have none. Always a circle:
 * the same person's picture is one shape everywhere (decided 2026-10-16), the
 * workspace heroes included, which drew it as a rounded square.
 *
 * Three components and about thirteen stylesheet families drew this before,
 * each with its own size and fallback. The sizes here cover them:
 *
 * | size | px | where                                       |
 * | ---- | -- | ------------------------------------------- |
 * | xs   | 18 | a name in a sentence (the console's parties) |
 * | sm   | 24 | a compact row                               |
 * | md   | 32 | a comment, an activity, a member            |
 * | lg   | 40 | a notification, a person in a list          |
 * | xl   | 64 | a workspace's hero                          |
 *
 * The picture is a member's upload in any proportion. It is drawn at an
 * explicit CSS size and cropped to the circle (`object-cover`): the base
 * style lets an image keep its proportions, which squashed a tall photo into
 * an oval. A caller that needs a size between these passes `className`
 * (`size-7 text-11`); the picture follows the box.
 *
 * The avatar is decorative beside the name it belongs to, so it is hidden
 * from screen readers unless it stands alone, where `label` names it.
 */
const avatarVariants = cva(
  "relative grid flex-none place-items-center overflow-hidden rounded-full bg-inset font-semibold text-dim select-none",
  {
    variants: {
      size: {
        xs: "size-4.5 text-9",
        sm: "size-6 text-10",
        md: "size-8 text-12",
        lg: "size-10 text-14",
        xl: "size-16 text-24",
      },
    },
    defaultVariants: { size: "md" },
  },
);

export type AvatarSize = "xs" | "sm" | "md" | "lg" | "xl";

/** The picture's pixel size for each box, for the image's own attributes. */
const AVATAR_PX: Record<AvatarSize, number> = {
  xs: 18,
  sm: 24,
  md: 32,
  lg: 40,
  xl: 64,
};

export type AvatarPerson = {
  username?: string | null;
  display_name?: string | null;
  avatar_url?: string | null;
};

export function avatarClass({
  size,
  className,
}: { size?: AvatarSize; className?: string } = {}) {
  return cn(avatarVariants({ size }), className);
}

export function Avatar({
  person,
  size = "md",
  label,
  eager,
  className,
}: {
  person: AvatarPerson | null | undefined;
  size?: AvatarSize;
  /** The person's name, when the avatar is not beside it. */
  label?: string;
  /**
   * For the avatar a page opens with (a hero): loaded at once rather than
   * when it nears the screen. Next 16 retired `priority` for this.
   */
  eager?: boolean;
  className?: string;
}) {
  const src = person?.avatar_url ? getMediaUrl(person.avatar_url) : null;
  const px = AVATAR_PX[size];
  return (
    <span
      className={avatarClass({ size, className })}
      {...(label
        ? { role: "img", "aria-label": label }
        : { "aria-hidden": true })}
      data-avatar
    >
      {src ? (
        <Image
          src={src}
          alt=""
          width={px}
          height={px}
          sizes={`${px}px`}
          loading={eager ? "eager" : undefined}
          unoptimized
          className="size-full object-cover"
        />
      ) : (
        avatarInitial(person)
      )}
    </span>
  );
}
