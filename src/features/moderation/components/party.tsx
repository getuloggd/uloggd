"use client";

import { cva, type VariantProps } from "class-variance-authority";
import { getMediaUrl } from "@/features/media/media-url";
import type { ModerationParty } from "@/features/moderation/types";
import { avatarInitial } from "@/features/profile/avatar";
import { cn } from "@/shared/utils/utils";

const avatarVariants = cva(
  "grid flex-none place-items-center overflow-hidden rounded-full bg-inset font-semibold text-dim",
  {
    variants: {
      size: {
        xs: "size-4.5 text-9",
        sm: "size-6 text-10",
        md: "size-8 text-12",
        lg: "size-10 text-14",
      },
    },
    defaultVariants: { size: "sm" },
  },
);

/**
 * Somebody's picture, or their letter, at one of the console's four sizes.
 * The picture is a member's own upload in any proportion, so it fills a
 * fixed round box rather than keeping its shape.
 */
export function PartyAvatar({
  party,
  size,
  className,
}: {
  party: Pick<
    NonNullable<ModerationParty>,
    "avatar_url" | "username" | "display_name"
  > | null;
  className?: string;
} & VariantProps<typeof avatarVariants>) {
  return (
    <span className={cn(avatarVariants({ size }), className)} aria-hidden>
      {party?.avatar_url ? (
        // A member's upload at a few pixels: no optimisation to win, and
        // next/image would keep the photo's own proportions here.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={getMediaUrl(party.avatar_url)}
          alt=""
          className="size-full object-cover"
        />
      ) : (
        avatarInitial(party)
      )}
    </span>
  );
}
