import type { ReactNode } from "react";
import { privatePageMetadata } from "@/server/seo/seo";

export const metadata = privatePageMetadata;

export default function AuthLayout({ children }: { children: ReactNode }) {
  return children;
}
