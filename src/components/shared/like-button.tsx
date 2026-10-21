"use client";

import { api, settle } from "@/shared/api/api-client";

import { Heart } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useId, useState } from "react";
import { useStaff } from "@/features/moderation/components/staff-context";
import type { UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  REACTION_ICON,
  reactionClass,
  type ReactionSize,
} from "./reaction-classes";
import {
  likeCountLabel,
  likeLabel,
  signInToLikeLabel,
  type ReactionSubject,
} from "./reaction-labels";

/** Everything the database lets a member like. */
export type LikeTarget =
  "review" | "diary" | "list" | "screenshot" | "award" | "content_comment";

export type LikeState = { liked: boolean; count: number };

type LikeAnswer = {
  data: { liked: boolean; like_count: number } | null;
  error: unknown;
};

/**
 * Turns a like over the way the button shows it: at once, then as the
 * database answers. A refusal (signed out elsewhere, the write limit, the
 * thing gone, the network) puts back what was there, so the button never
 * holds a state nobody chose. Apart from the button so it can be tested
 * without a browser.
 */
export async function turnLikeOver(
  from: LikeState,
  send: () => Promise<LikeAnswer>,
  show: (state: LikeState) => void,
): Promise<LikeState> {
  show({
    liked: !from.liked,
    count: Math.max(0, from.count + (from.liked ? -1 : 1)),
  });
  const { data, error } = await send();
  const settled =
    error || !data ? from : { liked: data.liked, count: data.like_count };
  show(settled);
  return settled;
}

/**
 * What the reader settled in this visit, by the thing liked. Browser back
 * and forward bring a page back from the payload it was first drawn with,
 * so a heart pressed since would come back unpressed, and its next press
 * would take the like away (the database turns a like over, it does not set
 * it). A settled answer outranks those first props until the page gives a
 * new answer of its own; a full load starts over. Kept per reader, so
 * another account in this tab never inherits it.
 */
const settledLikes = new Map<string, LikeState>();

const likeKey = (viewerId: string | null, on: LikeTarget, id: string) =>
  `${viewerId ?? ""}:${on}:${id}`;

/** Records a like as a settled press does: for the tests. */
export function rememberLike(
  viewerId: string | null,
  on: LikeTarget,
  id: string,
  state: LikeState,
) {
  settledLikes.set(likeKey(viewerId, on, id), state);
}

/**
 * The site's like: the heart and its count, pressed when the reader's own,
 * in the review card's look at either size (`reaction-classes.ts`). One
 * button for every kind of thing, on its page, under a post and on a card.
 *
 * `subject` names what it likes ("Curtir a lista X"); without one it is
 * "Curtir", for an item's own page, which is the subject. It is for the
 * reader to press when signed in: `canLike` says so where the page knows,
 * and otherwise the site's frame does (`useStaff`, which carries who is
 * reading so a card never has to be told). Signed out, it is the way in to
 * sign in, back to this page.
 *
 * The press is never disabled while the answer is on its way: a disabled
 * button loses the keyboard's focus. A second press meanwhile is ignored.
 * `content-like` stays as the specs' hook.
 */
export function LikeButton({
  contentType,
  contentId,
  count,
  liked,
  canLike,
  lang,
  size = "post",
  subject,
  className,
}: {
  contentType: LikeTarget;
  contentId: string;
  count: number;
  liked: boolean;
  /** Whether the reader may press it; the site's frame says when omitted. */
  canLike?: boolean;
  lang: UiLang;
  size?: ReactionSize;
  /** What it likes, for its name. */
  subject?: ReactionSubject;
  /** Added to the shared look: a page's own size or place. */
  className?: string;
}) {
  const { viewerId } = useStaff();
  const signedIn = canLike ?? Boolean(viewerId);
  const pathname = usePathname();
  const countId = useId();
  const key = likeKey(viewerId, contentType, contentId);
  const [state, setState] = useState<LikeState>(
    () => settledLikes.get(key) ?? { liked, count },
  );
  const [pending, setPending] = useState(false);
  // A new answer from the page (a reload of the grid, a refresh) is taken
  // over, and outranks what this visit settled before it; the props of the
  // first render are not a state to keep forever.
  const [given, setGiven] = useState<LikeState>({ liked, count });
  if (given.liked !== liked || given.count !== count) {
    settledLikes.delete(key);
    setGiven({ liked, count });
    setState({ liked, count });
  }

  const look = cn(
    reactionClass({ size, kind: "like" }),
    "content-like",
    className,
  );
  const heart = (
    <Heart
      size={REACTION_ICON[size]}
      fill={state.liked && signedIn ? "currentColor" : "none"}
      aria-hidden
    />
  );
  const number = (
    <>
      <span aria-hidden>{state.count.toLocaleString(lang)}</span>
      <span id={countId} className="sr-only">
        {likeCountLabel(state.count, lang)}
      </span>
    </>
  );

  if (!signedIn)
    return (
      <Link
        prefetch={false}
        href={`/${lang}/login?next=${encodeURIComponent(pathname || `/${lang}`)}`}
        className={look}
        data-ui
        data-reaction="like"
        aria-label={signInToLikeLabel(subject, lang)}
        aria-describedby={countId}
      >
        {heart}
        {number}
      </Link>
    );

  async function toggle() {
    if (pending) return;
    setPending(true);
    const settled = await turnLikeOver(
      state,
      () =>
        settle(
          api.post<{ data: { liked: boolean; like_count: number } }>("/likes", {
            on: contentType,
            id: contentId,
          }),
        ),
      setState,
    );
    settledLikes.set(key, settled);
    setPending(false);
  }

  return (
    <button
      type="button"
      className={look}
      data-ui
      data-reaction="like"
      data-context-action="like"
      data-liked={state.liked || undefined}
      aria-pressed={state.liked}
      aria-label={likeLabel(subject, lang)}
      aria-describedby={countId}
      onClick={toggle}
    >
      {heart}
      {number}
    </button>
  );
}
