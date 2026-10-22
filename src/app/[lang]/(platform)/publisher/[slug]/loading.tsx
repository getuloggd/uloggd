"use client";

import { useSignedInSkeleton } from "@/components/shared/skeleton-viewer";
import { CompanyPageSkeleton } from "@/features/catalog/components/publisher-skeleton";

export default function Loading() {
  // Signed in, the hero also counts what of the company is in the reader's
  // library: a third counter.
  const signedIn = useSignedInSkeleton();
  return <CompanyPageSkeleton signedIn={signedIn} />;
}
