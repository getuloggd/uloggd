"use client";

import { useSignedInSkeleton } from "@/components/shared/skeleton-viewer";
import { JourneyPageSkeleton } from "@/features/journal/components/journey-page-skeleton";

export default function Loading() {
  // Signed in, the reader may be the owner, whose hero has a line of facts
  // and a second button; signed out, never.
  const signedIn = useSignedInSkeleton();
  return <JourneyPageSkeleton signedIn={signedIn} />;
}
