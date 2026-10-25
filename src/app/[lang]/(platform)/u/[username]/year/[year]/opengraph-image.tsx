import {
  getYearShareSummary,
  parseWrappedYear,
} from "@/features/stats/server/year-wrapped";
import { resolveLocale } from "@/shared/i18n/dictionaries";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import {
  BRAND_MARK,
  plainCard,
  OG_CONTENT_TYPE,
  OG_SIZE,
  type ShareDrawing,
} from "@/server/seo/og-card";
import { shareImage } from "@/server/seo/share-image";

export const alt = "Retrospectiva anual de jogos no uloggd";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

type Props = {
  params: Promise<{ lang: string; username: string; year: string }>;
};

async function card(
  username: string,
  rawYear: string,
  lang: UiLang,
): Promise<ShareDrawing> {
  const year = parseWrappedYear(rawYear);
  const summary = year ? await getYearShareSummary(username, year) : null;
  const name = summary?.profile.display_name || `@${username}`;
  const hours = summary ? Math.floor(summary.minutes / 60) : 0;
  const stats = [
    {
      value: summary?.games ?? 0,
      label: uiText(lang).games.toUpperCase(),
    },
    {
      value: summary?.sessions ?? 0,
      label: uiText(lang).sessions.toUpperCase(),
    },
    {
      value: `${hours}h`,
      label: tri(lang, "REGISTRADAS", "LOGGED", "REGISTRADAS"),
    },
    {
      value: summary?.reviews ?? 0,
      label: uiText(lang).reviews.toUpperCase(),
    },
  ];

  // Drawn with no summary (an unknown person or year) it shows zeros: a
  // stand-in, kept for a minute like any other plain card.
  return {
    plain: !summary,
    element: (
      <div
        style={{
          position: "relative",
          display: "flex",
          flexDirection: "column",
          width: "100%",
          height: "100%",
          overflow: "hidden",
          padding: "64px 72px",
          background:
            "linear-gradient(135deg, #17151b 0%, #211d2a 58%, #191722 100%)",
          color: "#f4f2f6",
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            position: "absolute",
            top: -190,
            right: -90,
            display: "flex",
            width: 560,
            height: 560,
            borderRadius: 999,
            background:
              "radial-gradient(circle, rgba(88,101,242,.36) 0%, rgba(88,101,242,0) 68%)",
          }}
        />
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 14,
              fontSize: 26,
              fontWeight: 700,
            }}
          >
            {/* The same mark the other cards use. This layout is its own rather
              than `ogCard`'s, and it carried its own copy of the placeholder
              along with it. */}
            {/* ImageResponse renders its own image elements outside the browser. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={BRAND_MARK}
              alt=""
              width={38}
              height={38}
              style={{ borderRadius: 10 }}
            />
            uloggd
          </div>
          <span
            style={{
              display: "flex",
              padding: "10px 16px",
              border: "1px solid rgba(255,255,255,.16)",
              borderRadius: 999,
              color: "#aaa5af",
              fontSize: 18,
              letterSpacing: 2,
            }}
          >
            {tri(lang, "RETROSPECTIVA", "YEAR IN GAMES", "RETROSPECTIVA")}
          </span>
        </div>

        <div
          style={{ display: "flex", flexDirection: "column", marginTop: 58 }}
        >
          <span style={{ color: "#9da5ff", fontSize: 24, fontWeight: 600 }}>
            {name}
          </span>
          <span
            style={{
              marginTop: 5,
              fontSize: 66,
              fontWeight: 750,
              letterSpacing: -3,
            }}
          >
            {year ?? rawYear} {tri(lang, "em jogos", "in games", "en juegos")}
          </span>
        </div>

        <div
          style={{
            display: "flex",
            gap: 14,
            marginTop: "auto",
          }}
        >
          {stats.map((stat) => (
            <div
              key={stat.label}
              style={{
                display: "flex",
                flex: 1,
                flexDirection: "column",
                padding: "20px 22px",
                border: "1px solid rgba(255,255,255,.12)",
                borderRadius: 14,
                background: "rgba(255,255,255,.055)",
              }}
            >
              <strong style={{ fontSize: 32 }}>{stat.value}</strong>
              <span
                style={{
                  marginTop: 7,
                  color: "#8d8793",
                  fontSize: 14,
                  fontWeight: 650,
                  letterSpacing: 1.5,
                }}
              >
                {stat.label}
              </span>
            </div>
          ))}
        </div>
      </div>
    ),
  };
}

/**
 * The card, through `shareImage` like every other: this one draws its own
 * layout, and building its own response is exactly how it was the one card
 * left uncached and unguarded.
 */
export default async function Image(props: Props) {
  const { lang: rawLang, username, year: rawYear } = await props.params;
  // The route segment is just a string; anything unknown draws the card in
  // the default locale rather than failing the image request.
  const lang = resolveLocale(rawLang);
  return shareImage(
    { kind: "year", lang, subject: `${username.toLowerCase()}:${rawYear}` },
    () => card(username, rawYear, lang),
    plainCard(lang),
  );
}
