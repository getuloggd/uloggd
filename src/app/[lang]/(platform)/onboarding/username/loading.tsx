import { AuthStepSkeleton } from "@/features/auth/components/auth-step-frame";

/** The step's own card, in the frame the page draws it in, so it waits
 *  where it will land instead of in the sign-in page's wide left column. */
export default function Loading() {
  return <AuthStepSkeleton step="username" />;
}
