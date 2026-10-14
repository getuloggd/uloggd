"use client";

import { usePathname } from "next/navigation";
import {
  ArcadePageSkeleton,
  arcadePageFromPath,
} from "@/features/arcade/components/portal/arcade-skeletons";

/**
 * An Arcade page waiting, inside the portal's frame (its header and sidebar
 * stay): the heading and the shape of the page in the address, the same
 * placeholder the page draws while it reads the app's Arcade state.
 */
export default function Loading() {
  return <ArcadePageSkeleton page={arcadePageFromPath(usePathname() ?? "")} />;
}
