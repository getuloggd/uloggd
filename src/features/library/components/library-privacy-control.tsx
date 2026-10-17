"use client";

import { api, settle } from "@/shared/api/api-client";
import type { Visibility } from "@/features/privacy/visibility";

import { LoaderCircle } from "lucide-react";
import { useState } from "react";
import {
  VISIBILITY_MARKS,
  VisibilitySelect,
} from "@/components/shared/visibility-select";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

export type LibraryVisibility = Visibility;

/**
 * Who can see this library.
 *
 * The same select every composer here uses for the same question, rather than
 * a control of its own: reviews, journal entries, screenshots and lists all
 * ask it this way, and a library that asked it differently was the reason the
 * page read as inconsistent.
 *
 * It sat as a bare label beside a bare select, floating in the bar under the
 * banner with nothing tying the two together, which read as something left
 * behind rather than something designed. They are one field now, on one
 * surface, with a mark on the left that says what the answer currently is:
 * the answer is the point, and it was the one thing the control never showed
 * without being read.
 *
 * It was a two-state toggle until the read policy learned to honour
 * followers-only. Offering the middle option before that would have meant a
 * setting that did not do what it said.
 *
 * The question stays on a phone, where it used to be dropped to make room:
 * a select saying "Público" with nothing before it did not say what was
 * public. Frosted like the counters under it, since it sits on the banner.
 */
export function LibraryPrivacyControl({
  initial,
  lang,
}: {
  initial: LibraryVisibility;
  lang: UiLang;
}) {
  const [visibility, setVisibility] = useState<LibraryVisibility>(initial);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const Mark = VISIBILITY_MARKS[visibility];

  async function choose(next: LibraryVisibility) {
    if (pending || next === visibility) return;
    setPending(true);
    setError(false);
    const { error: actionError } = await settle(
      api.patch<{ data: unknown }>("/profile", { library_visibility: next }),
    );
    // Flipped only after the write lands. Showing the new state first and
    // reverting on failure would tell someone their library is private for a
    // moment when it is not.
    if (actionError) setError(true);
    else setVisibility(next);
    setPending(false);
  }

  return (
    <div className="relative min-w-0" data-visibility={visibility}>
      <label className="flex min-w-0 items-center gap-2.25 rounded-10 border border-edge bg-panel/82 py-1 pr-1 pl-2.75 backdrop-blur-md transition-colors duration-(--motion-quick) focus-within:border-brand">
        {/* The mark says what the answer is before anybody reads it. */}
        <span
          className={cn(
            "grid flex-none place-items-center",
            visibility === "PUBLIC"
              ? "text-success"
              : visibility === "PRIVATE"
                ? "text-dim"
                : "text-muted",
          )}
          aria-hidden
        >
          {pending ? (
            <LoaderCircle className="spin" size={14} />
          ) : (
            <Mark size={14} />
          )}
        </span>
        <span className="flex-none text-11 font-[560] whitespace-nowrap text-muted">
          {tri(
            lang,
            "Quem vê sua biblioteca",
            "Who sees your library",
            "Quién ve tu biblioteca",
          )}
        </span>
        <VisibilitySelect
          value={visibility}
          onChange={(value) => void choose(value)}
          lang={lang}
        />
      </label>
      {error && (
        <p
          role="alert"
          className="absolute top-full right-0 m-0 mt-1 text-10 text-danger"
        >
          {tri(
            lang,
            "Não foi possível alterar.",
            "Could not update.",
            "No se pudo cambiar.",
          )}
        </p>
      )}
    </div>
  );
}
