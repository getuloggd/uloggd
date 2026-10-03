"use client";

import { useState } from "react";
import { api, settle } from "@/shared/api/api-client";
import type {
  ComposerDraft,
  ComposerDraftKind,
} from "@/features/drafts/drafts";

type DraftRef = { public_id: string };

/**
 * A composer's draft, kept on the server.
 *
 * The first save makes one and every later save in the same composer updates
 * that one, so pressing "Save draft" five times while writing leaves one draft
 * rather than five. Publishing clears it: a draft that outlives the thing it
 * became is a second copy somebody will later wonder about.
 */
export function useComposerDraft<P extends object>({
  kind,
  game,
  initial,
}: {
  kind: ComposerDraftKind;
  game: { id: number; slug: string };
  initial?: ComposerDraft<P> | null;
}) {
  const [draft, setDraft] = useState<DraftRef | null>(
    initial ? { public_id: initial.public_id } : null,
  );
  const [state, setState] = useState<"idle" | "saving" | "saved" | "failed">(
    "idle",
  );

  async function save(title: string, payload: P) {
    if (state === "saving") return null;
    setState("saving");
    const { data, error } = draft
      ? await settle(
          api.patch<{ data: ComposerDraft<P> }>(`/drafts/${draft.public_id}`, {
            title,
            payload,
          }),
        )
      : await settle(
          api.post<{ data: ComposerDraft<P> }>("/drafts", {
            kind,
            title,
            igdb_id: game.id,
            game_slug: game.slug,
            payload,
          }),
        );
    if (error || !data) {
      setState("failed");
      return null;
    }
    setDraft({ public_id: data.public_id });
    setState("saved");
    return data;
  }

  /** After publishing. Best effort: a leftover draft is a nuisance, not a loss. */
  async function clear() {
    if (!draft) return;
    const target = draft.public_id;
    setDraft(null);
    setState("idle");
    await settle(api.delete(`/drafts/${target}`));
  }

  /** Typing again after a save means the saved copy is behind. */
  function touched() {
    if (state === "saved" || state === "failed") setState("idle");
  }

  return { draft, state, save, clear, touched };
}
