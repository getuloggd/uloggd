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
  const { game, kicker, fact } = spotlight;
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
        <span className="home-spotlight-kicker">{kicker}</span>
        <Link
          className="home-spotlight-name"
          href={`/${lang}/game/${game.slug}`}
        >
          {game.name}
          <ArrowRight size={15} aria-hidden />
        </Link>
        {fact && <span className="home-spotlight-fact">{fact}</span>}
      </p>
    </>
  );
}
