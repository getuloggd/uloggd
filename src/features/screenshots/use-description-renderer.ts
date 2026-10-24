"use client";

import { useEffect, useState } from "react";
import {
  loadRichText,
  type RichTextStatus,
} from "@/components/shared/rich-text/lazy-rich-text";

/**
 * Where the descriptions' renderer is, for a grid that reads its items in
 * the browser (the Galeria, the home's community gallery): asked for when
 * the grid mounts, beside the grid's own read, and the grid keeps its
 * placeholder until it is there, as a comment thread waits for it with its
 * rows, so no tile shows its words as loading bars under a picture that is
 * already there (docs/architecture/rich-text.md, section 6).
 *
 * Not `useRichTextStatus`: that one answers "ready" for anything hydrated
 * from the server's drawing, and these grids are hydrated from their
 * placeholder, with no words drawn. "failed" lets the grid draw: each text
 * then says it could not load, and asks again when it mounts.
 */
export function useDescriptionRenderer(): RichTextStatus {
  const [status, setStatus] = useState<RichTextStatus>("loading");
  useEffect(() => {
    let live = true;
    loadRichText().then(
      () => {
        if (live) setStatus("ready");
      },
      () => {
        if (live) setStatus("failed");
      },
    );
    return () => {
      live = false;
    };
  }, []);
  return status;
}
