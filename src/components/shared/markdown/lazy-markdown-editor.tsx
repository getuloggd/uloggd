"use client";

import dynamic from "next/dynamic";
import type { ComponentProps } from "react";
import { FullEditorLoading } from "@/components/shared/rich-text/full-editor-loading";
import type { MarkdownEditor as MarkdownEditorComponent } from "./markdown-editor";

type MarkdownEditorProps = ComponentProps<typeof MarkdownEditorComponent>;

/**
 * Keeps CodeMirror out of the route bundle until an editing surface is
 * actually mounted. The small shell reserves the editor's space while that
 * one-time chunk is downloaded, avoiding a jump in the dialog or settings.
 * The shell is the rich text editor's (`FullEditorLoading`): the two
 * editors share one frame, and this one goes in phase 6
 * (docs/architecture/rich-text.md, section 7).
 */
export const MarkdownEditor = dynamic<MarkdownEditorProps>(
  () => import("./markdown-editor").then((module) => module.MarkdownEditor),
  {
    ssr: false,
    loading: () => <FullEditorLoading />,
  },
);
