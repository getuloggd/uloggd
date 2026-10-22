"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Wallet } from "lucide-react";
import { cn } from "@/shared/utils/utils";

/** Whether the address is the wallet the link leads to. */
export function isWalletPath(pathname: string, href: string) {
  return pathname.replace(/\/+$/, "").toLowerCase() === href.toLowerCase();
}

/**
 * The header's wallet button, which says so while the reader is on their
 * own wallet (`aria-current="page"`), as the sidebar marks the page it is
 * on: the hover's fill under the icon and the icon in the text colour,
 * drawn thicker. The wallet has no item in the sidebar (this button is its
 * only door), so on its page nothing said where the reader was.
 *
 * The button's own look is `.header-wallet-link` in the header's shared
 * rule (`layout.css`), unlayered, which a utility on the link could not
 * change; the current state is drawn by what is inside it instead.
 */
export function WalletHeaderAnchor({
  href,
  label,
}: {
  href: string;
  label: string;
}) {
  const current = isWalletPath(usePathname() ?? "", href);
  return (
    <Link
      className="header-wallet-link"
      href={href}
      aria-label={label}
      aria-current={current ? "page" : undefined}
    >
      {current && (
        <span aria-hidden className="absolute inset-0 rounded-7 bg-hover" />
      )}
      <Wallet
        size={17}
        aria-hidden
        className={cn("relative", current && "text-fg [stroke-width:2.5]")}
      />
    </Link>
  );
}
