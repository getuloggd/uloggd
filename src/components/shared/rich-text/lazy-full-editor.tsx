"use client";

import dynamic from "next/dynamic";
import { FullEditorLoading } from "./full-editor-loading";
import type { FullEditorProps } from "./full-editor";

/**
 * Keeps TipTap, the codec and the editor's views out of the route bundle
 * until an editing surface is mounted (docs/architecture/rich-text.md,
 * section 8): `ssr: false`, as the editor is made on the client only
 * (`immediatelyRender: false`).
 */
export const FullEditor = dynamic<FullEditorProps>(
  () => import("./full-editor").then((module) => module.FullEditor),
  { ssr: false, loading: () => <FullEditorLoading lengthRow /> },
);
