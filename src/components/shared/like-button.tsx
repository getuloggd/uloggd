"use client";

import { api, settle } from "@/shared/api/api-client";

import { Heart } from "lucide-react";
import { useState } from "react";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

type ContentType =
  "review" | "diary" | "list" | "screenshot" | "award" | "content_comment";

export function LikeButton({
  contentType,
  contentId,
  count,
  liked,
  canLike,
  lang,
  className,
}: {
  contentType: ContentType;
  contentId: string;
  count: number;
  liked: boolean;
  canLike: boolean;
  lang: UiLang;
  /** Added to the shared look, a page's own size or place. */
  className?: string;
}) {
  const t = uiText(lang);
  const [currentCount, setCurrentCount] = useState(count);
  const [currentLiked, setCurrentLiked] = useState(liked);
  const [pending, setPending] = useState(false);

  if (!canLike) {
    return (
      <span
        className={cn("content-like", className)}
        data-static
        aria-label={tri(lang, "Curtidas", "Likes", "Me gusta")}
      >
        <Heart size={14} fill={currentLiked ? "currentColor" : "none"} />
        <span>{currentCount.toLocaleString(lang)}</span>
      </span>
    );
  }

  async function toggle() {
    if (pending) return;
    setPending(true);
    const previous = { liked: currentLiked, count: currentCount };
    const nextLiked = !currentLiked;
    setCurrentLiked(nextLiked);
    setCurrentCount((value) => Math.max(0, value + (nextLiked ? 1 : -1)));
    const { data, error } = await settle(
      api.post<{ data: { liked: boolean; like_count: number } }>("/likes", {
        on: contentType,
        id: contentId,
      }),
    );
    if (error) {
      setCurrentLiked(previous.liked);
      setCurrentCount(previous.count);
    } else if (data) {
      setCurrentLiked(data.liked);
      setCurrentCount(data.like_count);
    }
    setPending(false);
  }

  return (
    <button
      type="button"
      className={cn("content-like", className)}
      aria-pressed={currentLiked}
      data-context-action="like"
      data-feedback="semantic"
      data-liked={currentLiked || undefined}
      disabled={pending}
      onClick={toggle}
      aria-label={
        currentLiked
          ? tri(lang, "Remover curtida", "Remove like", "Quitar me gusta")
          : t.like
      }
    >
      <Heart size={14} fill={currentLiked ? "currentColor" : "none"} />
      <span>{currentCount.toLocaleString(lang)}</span>
    </button>
  );
}
