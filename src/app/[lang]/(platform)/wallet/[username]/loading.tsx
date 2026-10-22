"use client";

import { usePathname } from "next/navigation";
import { WorkspaceHeroSkeleton } from "@/components/shared/workspace-hero-skeleton";
import {
  workspaceBodyClass,
  workspacePageClass,
} from "@/components/shared/workspace-hero";
import {
  useOwnPageSkeleton,
  useSignedInSkeleton,
} from "@/components/shared/skeleton-viewer";
import { WalletBodySkeleton } from "@/features/wallet/components/wallet-skeletons";
import { cn } from "@/shared/utils/utils";

/**
 * The wallet, waiting, in the page's own frames (`WalletBodySkeleton`, from
 * `wallet-classes.ts`): the collection's six slots (a wallet always has six,
 * full or empty), the next draw with its chances beside them from 1024px,
 * and for the owner the history, so nothing moves when the page arrives.
 *
 * The owner's hero says "Sua carteira" on one line, anybody else's names its
 * owner (two lines on a phone); the header's wallet button says which, and a
 * bare /wallet is the viewer's own (it redirects there). A signed-in visitor
 * has "Enviar minérios" under the words.
 */
export default function Loading() {
  const pathname = usePathname() ?? "";
  const owner =
    useOwnPageSkeleton(pathname) || /^\/[^/]+\/wallet\/?$/.test(pathname);
  const signedIn = useSignedInSkeleton();
  return (
    <main className={workspacePageClass} aria-busy="true">
      <WorkspaceHeroSkeleton named={!owner} action={!owner && signedIn} />
      <div className={cn(workspaceBodyClass, "workspace-page-body")}>
        <WalletBodySkeleton owner={owner} />
      </div>
    </main>
  );
}
