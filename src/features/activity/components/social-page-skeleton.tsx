import { ArchiveStreamSkeleton } from "@/components/shared/workspace-body-skeletons";

/**
 * A social page waiting under its heading (the game's logs): the page's own
 * header, a title and the line under it, then the stream. The profile has its
 * own drawing (features/profile/components/profile-skeleton.tsx). No name on
 * the landmark: one in English was read to every locale, and the page names
 * itself when it arrives.
 */
export function SocialPageSkeleton() {
  return (
    <main className="social-page social-skeleton" aria-busy="true">
      <header className="social-page-header" aria-hidden>
        <div className="skeleton-block mt-2.25 h-8.5 w-[min(320px,70%)] rounded-8" />
        <div className="skeleton-block mt-2 h-3.5 w-[min(260px,60%)] rounded-4" />
      </header>
      <ArchiveStreamSkeleton />
    </main>
  );
}
