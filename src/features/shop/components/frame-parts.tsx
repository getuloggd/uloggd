"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Check, Sparkles } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { statusPillClass } from "@/components/ui/status-pill";
import { api } from "@/shared/api/api-client";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { FRAME_TIER, say, TIER_TEXT } from "@/features/shop/shop-catalogue";
import { MINERAL_TINT, type MineralKind } from "@/features/wallet/minerals";
import type { FrameSlug } from "@/features/shop/shop-types";
import { purchaseFailure } from "./shop-parts";

/**
 * "Rara", "Lendária": how rare a frame is, in words, with a dot in the
 * colour of the mineral that buys it (the wallet's own tint, the same in
 * every theme). The words carry the meaning; the dot only echoes the price.
 */
export function TierPill({
  lang,
  frame,
  mineral,
  className,
}: {
  lang: UiLang;
  frame: FrameSlug;
  mineral: MineralKind;
  className?: string;
}) {
  const tier = FRAME_TIER[frame];
  return (
    <span className={statusPillClass({ className })} data-frame-tier={tier}>
      <span
        aria-hidden
        className="size-1.5 flex-none rounded-full"
        style={{ background: MINERAL_TINT[mineral] }}
      />
      {say(lang, TIER_TEXT[tier])}
    </span>
  );
}

/**
 * Wear a frame, or take it off (`PATCH /profile` with `avatar_frame`),
 * then read the page again, so every avatar drawn shows what was saved.
 */
export function EquipFrameButton({
  lang,
  frame,
  equipped,
  tone = "primary",
  size = "md",
  className,
}: {
  lang: UiLang;
  frame: FrameSlug;
  equipped: boolean;
  tone?: "primary" | "neutral";
  size?: "md" | "lg";
  className?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [failure, setFailure] = useState<string | null>(null);
  function toggle() {
    setFailure(null);
    startTransition(async () => {
      try {
        await api.patch("/profile", { avatar_frame: equipped ? null : frame });
        router.refresh();
      } catch (error) {
        setFailure(purchaseFailure(lang, error));
      }
    });
  }
  return (
    <span className={cn("inline-grid gap-1.5", className)}>
      <button
        type="button"
        onClick={toggle}
        disabled={pending}
        aria-pressed={equipped}
        data-frame-equip={frame}
        className={buttonClass({
          tone: equipped ? "neutral" : tone,
          size,
          className: "w-full",
        })}
        data-ui
      >
        {equipped ? (
          <Check size={15} aria-hidden />
        ) : (
          <Sparkles size={15} aria-hidden />
        )}
        {equipped
          ? tri(lang, "Tirar moldura", "Take it off", "Quitar marco")
          : tri(lang, "Equipar", "Wear it", "Equipar")}
      </button>
      {failure && (
        <span role="alert" className="text-12 text-danger">
          {failure}
        </span>
      )}
    </span>
  );
}
