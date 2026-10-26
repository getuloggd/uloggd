import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { Spotlight } from "@/features/home/home-spotlight";
import type { UiLang } from "@/shared/i18n/ui-text";
import { cssUrl } from "@/shared/utils/css-url";

/** The band at the top of the home page, drawn. */
export function HomeSpotlight({
  spotlight,
  lang,
}: {
  spotlight: Spotlight;
  lang: UiLang;
}) {
  const { game, fact } = spotlight;
  const art = cssUrl(game.heroUrl);
  return (
    <>
      {art && (
        <span
          className="home-spotlight-art"
          style={{ backgroundImage: art }}
          aria-hidden
        />
      )}
      <p className="home-spotlight">
        <Link
          className="home-spotlight-name"
          href={`/${lang}/game/${game.slug}`}
        >
          {game.name}
          <ArrowRight size={15} aria-hidden />
        </Link>
        {/* One line whatever its words, as its placeholder draws it: a date
            and a wishlist count ran onto a second line on a phone, so the
            line is cut at the end instead. */}
        <span className="home-spotlight-fact max-w-full truncate">{fact}</span>
      </p>
    </>
  );
}
