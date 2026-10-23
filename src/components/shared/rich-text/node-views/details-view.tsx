"use client";

import { NodeViewContent, NodeViewWrapper } from "@tiptap/react";
import { ChevronDown } from "lucide-react";
import { tri } from "@/shared/i18n/ui-text";
import { useRichEditor } from "./editor-context";

/**
 * A collapsible section while it is written: the page's box (`md-details`'s
 * inset, edge and 9px corners), held open so what is inside can be
 * written, its summary line set apart as the page sets it. The chevron
 * says it folds for readers.
 */
export function DetailsView() {
  const { lang } = useRichEditor();
  return (
    <NodeViewWrapper className="relative overflow-hidden rounded-9 border border-edge bg-inset">
      <span
        contentEditable={false}
        role="img"
        aria-label={tri(
          lang,
          "Seção recolhível",
          "Collapsible section",
          "Sección plegable",
        )}
        className="pointer-events-none absolute top-2.75 left-3 text-muted"
      >
        <ChevronDown size={14} aria-hidden />
      </span>
      <NodeViewContent className="min-w-0 [&>div>*]:m-0 [&>div>*]:px-3 [&>div>*]:py-2.5 [&>div>[data-type=details-summary]]:border-b [&>div>[data-type=details-summary]]:border-line [&>div>[data-type=details-summary]]:py-2.25 [&>div>[data-type=details-summary]]:pl-8 [&>div>[data-type=details-summary]]:text-12 [&>div>[data-type=details-summary]]:font-semibold [&>div>[data-type=details-summary]]:text-fg" />
    </NodeViewWrapper>
  );
}
