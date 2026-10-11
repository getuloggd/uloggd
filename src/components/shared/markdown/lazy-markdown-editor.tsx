"use client";

import dynamic from "next/dynamic";
import type { ComponentProps } from "react";
import { useParams } from "next/navigation";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { TabBarSkeleton } from "@/components/ui/tabs";
import type { MarkdownEditor as MarkdownEditorComponent } from "./markdown-editor";

type MarkdownEditorProps = ComponentProps<typeof MarkdownEditorComponent>;

// The editor's frame while its chunk downloads: the tabs, the toolbar and a
// few lines, in the editor's own 336px. `skeleton-block`, so the fill and the
// pulse are every other placeholder's and keep the shared clock (it had its
// own keyframes and staggered delays). `next/dynamic` passes no props, so the
// language comes from the route.
function MarkdownEditorLoading() {
  const { lang } = useParams<{ lang?: string }>();
  const ui: UiLang = lang === "en" || lang === "es" ? lang : "pt-BR";
  return (
    <div className="md-editor min-h-84" aria-busy="true">
      <span className="sr-only">
        {tri(
          ui,
          "Carregando o editor de Markdown…",
          "Loading the Markdown editor…",
          "Cargando el editor de Markdown…",
        )}
      </span>
      {/* The editor's own header and toolbar boxes, so their heights are
          the editor's; the write and preview tabs are the shared row. */}
      <div className="md-editor-tabs" aria-hidden="true">
        <TabBarSkeleton count={2} className="overflow-visible" />
      </div>
      <div className="md-editor-toolbar" aria-hidden="true">
        {Array.from({ length: 7 }, (_, index) => (
          <span
            className="skeleton-block size-7.25 flex-none rounded-6"
            key={index}
          />
        ))}
      </div>
      <div
        className="flex min-h-62.5 flex-col gap-3 px-4 py-4.5"
        aria-hidden="true"
      >
        <span className="skeleton-block h-2.25 w-[min(72%,440px)] rounded-full" />
        <span className="skeleton-block h-2.25 w-[min(55%,330px)] rounded-full" />
        <span className="skeleton-block h-2.25 w-[min(64%,380px)] rounded-full" />
      </div>
    </div>
  );
}

/**
 * Keeps CodeMirror out of the route bundle until an editing surface is
 * actually mounted. The small shell reserves the editor's space while that
 * one-time chunk is downloaded, avoiding a jump in the dialog or settings.
 */
export const MarkdownEditor = dynamic<MarkdownEditorProps>(
  () => import("./markdown-editor").then((module) => module.MarkdownEditor),
  {
    ssr: false,
    loading: MarkdownEditorLoading,
  },
);
