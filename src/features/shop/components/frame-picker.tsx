"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Ban, Check, Lock } from "lucide-react";
import type { AvatarPerson } from "@/components/shared/avatar";
import { api } from "@/shared/api/api-client";
import { useApi } from "@/shared/hooks/use-api";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { FramePreview } from "@/features/shop/frames/frame-preview";
import { say, SHOP_TEXT } from "@/features/shop/shop-catalogue";
import {
  isFrame,
  type FrameSlug,
  type ShopAnswer,
} from "@/features/shop/shop-types";
import { purchaseFailure, PriceTag } from "./shop-parts";

const tileClass =
  "group/avatar relative flex min-w-0 flex-col items-center gap-1.5 rounded-10 border p-2 pb-2.5 text-center no-underline transition-[border-color,background-color] duration-(--motion-quick) ease-(--ease-out) focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright";

/**
 * The frames to wear, on the reader's own avatar (`GET /shop`): none, each
 * owned one, and the rest locked with their price, which lead to the shop.
 * Wearing one is free and saved at once (`PATCH /profile`); the page is then
 * read again, so every avatar on it shows the choice.
 */
export function FramePicker({
  lang,
  wearer,
}: {
  lang: UiLang;
  wearer: AvatarPerson;
}) {
  const router = useRouter();
  const shop = useApi<{ data: ShopAnswer }>("/shop");
  const [chosen, setChosen] = useState<FrameSlug | null | undefined>(undefined);
  const [pending, startTransition] = useTransition();
  const [failure, setFailure] = useState<string | null>(null);
  const answer = shop.payload?.data ?? null;
  const worn = chosen === undefined ? (answer?.equipped_frame ?? null) : chosen;
  const frames = (answer?.items ?? []).flatMap((item) =>
    isFrame(item.slug) ? [{ ...item, slug: item.slug }] : [],
  );

  function wear(frame: FrameSlug | null) {
    if (frame === worn || pending) return;
    const before = worn;
    setChosen(frame);
    setFailure(null);
    startTransition(async () => {
      try {
        await api.patch("/profile", { avatar_frame: frame });
        router.refresh();
      } catch (error) {
        setChosen(before);
        setFailure(purchaseFailure(lang, error));
      }
    });
  }

  if (shop.error && !answer)
    return (
      <p role="alert" className="m-0 text-13 text-danger">
        {tri(
          lang,
          "Não deu para carregar as molduras. Tente de novo em instantes.",
          "The frames could not be loaded. Try again in a moment.",
          "No se pudieron cargar los marcos. Inténtalo de nuevo en un momento.",
        )}
      </p>
    );
  if (!answer)
    return (
      <div
        aria-hidden
        className="grid grid-cols-3 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))]"
      >
        {Array.from({ length: 6 }, (_, index) => (
          <span key={index} className="h-28 rounded-10 bg-inset" />
        ))}
      </div>
    );

  const owned = frames.filter((item) => item.held > 0);
  return (
    <div className="grid min-w-0 gap-3">
      <div
        role="radiogroup"
        aria-label={tri(
          lang,
          "Moldura do avatar",
          "Avatar frame",
          "Marco del avatar",
        )}
        aria-busy={pending || undefined}
        className="grid grid-cols-3 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))]"
        data-frame-picker
      >
        <button
          type="button"
          role="radio"
          aria-checked={worn === null}
          onClick={() => wear(null)}
          className={cn(
            tileClass,
            "cursor-pointer",
            worn === null
              ? "border-brand bg-brand/10"
              : "border-line bg-inset hover:border-line-strong",
          )}
          data-frame-choice="none"
          data-ui
        >
          <span className="grid size-18 place-items-center">
            <span className="grid size-13 place-items-center rounded-full border border-dashed border-line-strong text-muted">
              <Ban size={18} aria-hidden />
            </span>
          </span>
          <span className="text-12 font-semibold text-fg">
            {tri(lang, "Sem moldura", "No frame", "Sin marco")}
          </span>
        </button>
        {frames.map((item) => {
          const name = say(lang, SHOP_TEXT[item.slug].name);
          const art = (
            <FramePreview
              frame={item.slug}
              size={72}
              wearer={wearer}
              motion={worn === item.slug ? "ambient" : "hover"}
            />
          );
          if (item.held > 0)
            return (
              <button
                key={item.slug}
                type="button"
                role="radio"
                aria-checked={worn === item.slug}
                onClick={() => wear(item.slug)}
                className={cn(
                  tileClass,
                  "cursor-pointer",
                  worn === item.slug
                    ? "border-brand bg-brand/10"
                    : "border-line bg-inset hover:border-line-strong",
                )}
                data-frame-choice={item.slug}
                data-ui
              >
                {art}
                <span className="line-clamp-2 text-12 font-semibold text-balance text-fg">
                  {name}
                </span>
                {worn === item.slug && (
                  <span className="absolute top-1.5 right-1.5 grid size-5 place-items-center rounded-full bg-brand text-white">
                    <Check size={12} aria-hidden />
                  </span>
                )}
              </button>
            );
          return (
            <Link
              key={item.slug}
              href={`/${lang}/shop`}
              className={cn(
                tileClass,
                "border-line bg-transparent hover:border-line-strong",
              )}
              aria-label={tri(
                lang,
                `${name}: na Loja`,
                `${name}: in the shop`,
                `${name}: en la Tienda`,
              )}
              data-frame-locked={item.slug}
              data-ui
            >
              <span className="opacity-60 transition-opacity duration-(--motion-quick) group-hover/avatar:opacity-100">
                {art}
              </span>
              <span className="line-clamp-2 text-12 font-semibold text-balance text-dim">
                {name}
              </span>
              <span className="flex items-center gap-1 text-11 text-muted">
                <Lock size={11} aria-hidden />
                <PriceTag
                  lang={lang}
                  mineral={item.mineral}
                  price={item.price}
                  className="text-11 font-medium text-muted"
                />
              </span>
            </Link>
          );
        })}
      </div>
      <p className="m-0 text-12 text-muted">
        {owned.length === 0
          ? tri(
              lang,
              "Você ainda não tem molduras. Elas ficam na Loja e, compradas, são suas para sempre.",
              "You have no frames yet. They are in the shop and, once bought, are yours for good.",
              "Aún no tienes marcos. Están en la Tienda y, una vez comprados, son tuyos para siempre.",
            )
          : tri(
              lang,
              "Trocar é de graça. A moldura aparece em volta do seu avatar no perfil, nos comentários e nos avisos.",
              "Switching is free. The frame shows around your avatar on your profile, in comments and in notifications.",
              "Cambiar es gratis. El marco aparece alrededor de tu avatar en el perfil, los comentarios y los avisos.",
            )}
      </p>
      {failure && (
        <p role="alert" className="m-0 text-12 text-danger">
          {failure}
        </p>
      )}
    </div>
  );
}
