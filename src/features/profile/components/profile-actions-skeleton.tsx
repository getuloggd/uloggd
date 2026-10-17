"use client";

import { useSignedInSkeleton } from "@/components/shared/skeleton-viewer";

/**
 * The buttons in a profile's header while the profile loads.
 *
 * Every header has the more menu and the awards link. A signed-in reader then
 * gets two more (Editar perfil and Personalizar on their own profile, Seguir
 * and Enviar minérios on anybody else's), a visitor one (Seguir). Three
 * placeholders for everybody kept a phone's row on one line where the page
 * wraps its four onto two, and everything under the header dropped by about
 * 55px when the profile arrived.
 *
 * In the page's pairs (`PROFILE_ACTION_PAIR` in block-parts.tsx, the same
 * classes), so a phone's two rows wait two and two, as they land.
 */
export function ProfileActionsSkeleton() {
  return <ProfileActionsPlaceholder signedIn={useSignedInSkeleton()} />;
}

const PAIR =
  "flex min-w-0 flex-wrap items-center justify-[inherit] gap-2 empty:hidden";

/** The same row for a known viewer, for the skeleton above and its tests. */
export function ProfileActionsPlaceholder({ signedIn }: { signedIn: boolean }) {
  return (
    <div className="profile-action-cluster">
      <div className={PAIR}>
        <span className="skeleton-block size-10.5 rounded-8" />
        <span className="skeleton-block h-10.5 w-28 rounded-8" />
      </div>
      <div className={PAIR}>
        <span className="skeleton-block h-10.5 w-30 rounded-8" />
        {signedIn && <span className="skeleton-block h-10.5 w-30 rounded-8" />}
      </div>
    </div>
  );
}
