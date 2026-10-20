import Image from "next/image";
import Link from "next/link";
import { cn } from "@/shared/utils/utils";

export function Brand({
  lang,
  compact = false,
  logoClassName,
  onNavigate,
}: {
  lang: string;
  compact?: boolean;
  /** Sizing for the mark where the context changes it (the collapsed rail). */
  logoClassName?: string;
  /** Where the mark sits in something to close on the way (the phone's menu). */
  onNavigate?: () => void;
}) {
  return (
    <Link
      href={`/${lang}`}
      onClick={onNavigate}
      className="flex w-fit items-center gap-2.5 text-[1.4375rem] font-[760] tracking-[-0.055em]"
      aria-label="uloggd, página inicial"
      data-ui
    >
      {/* The 96px copy, not the 1280px one the social cards use: images are
          served as they are here, so the sidebar was downloading 37KB of
          square logo on every page to draw it at 38 across. */}
      <Image
        className={cn(
          "rounded-9 object-cover outline outline-white/10 -outline-offset-1",
          logoClassName,
        )}
        src="/logo-mark.webp"
        alt=""
        width={38}
        height={38}
        priority
      />
      {!compact && <span>uloggd</span>}
    </Link>
  );
}
