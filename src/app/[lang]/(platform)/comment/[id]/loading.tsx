"use client";

import { useSignedInSkeleton } from "@/components/shared/skeleton-viewer";
import { CommentPageSkeleton } from "@/features/comments/components/comment-page-skeleton";

export default function Loading() {
  // Signed in, the page has the reply box's field under the comment;
  // signed out, the line saying to sign in.
  const signedIn = useSignedInSkeleton();
  return <CommentPageSkeleton signedIn={signedIn} />;
}
