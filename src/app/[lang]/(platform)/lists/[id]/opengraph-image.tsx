import type { ProfileSummary } from "@/features/profile/profile-types";
import type {
  ListResponse,
  TierlistResponse,
} from "@/features/activity/content-types";
import {
  BINGO_CELLS,
  BINGO_FREE_CELL,
  PYRAMID_ROWS,
  type ListPreview,
} from "@/features/lists/lists-types";
import { getGamesForRows } from "@/integrations/igdb/igdb";
import { clamp, plainCard, plainOgImage } from "@/server/seo/og-card";
import {
  bingoCard,
  listCard,
  pyramidCard,
  tierlistCard,
} from "@/server/seo/og-content-cards";
import { readCardData, readCardProfile } from "@/server/seo/og-data";
import { shelfCard } from "@/server/seo/og-person-cards";
import { cardImageMetadata } from "@/server/seo/og-route";
import { shareImage } from "@/server/seo/share-image";
import { contentKey } from "@/shared/utils/public-id";
import { resolveLocale } from "@/shared/i18n/dictionaries";
import { tri } from "@/shared/i18n/ui-text";
import { markdownPlainText } from "@/shared/text/markdown/plain-text";

// Drawn on each request and kept in Redis, never prerendered by Next
// (docs/operations/share-images.md, "Never prerendered").
export const dynamic = "force-dynamic";

type Params = { lang: string; id: string };

export function generateImageMetadata({ params }: { params: Params }) {
  const lang = resolveLocale(params.lang);
  const id = params.id ?? "";
  return cardImageMetadata(
    contentKey(id)
      ? tri(
          lang,
          "Lista de jogos no uloggd: capas, nome e autor",
          "A list of games on uloggd: covers, name and author",
          "Lista de juegos en uloggd: portadas, nombre y autor",
        )
      : tri(
          lang,
          `Listas de @${id} no uloggd`,
          `@${id}'s lists on uloggd`,
          `Listas de @${id} en uloggd`,
        ),
  );
}

/**
 * The card for a list link, and for a person's shelf of lists when the
 * address holds a username.
 *
 * A private list resolves to nothing through the ordinary client, so it draws
 * the plain card rather than its name: the same rule the page follows,
 * reached the same way. A tier list draws its board (a pyramid as the
 * pyramid), a bingo card its 25 cells with nobody's marks, since the card is
 * one picture for every reader; any other list its first covers, numbered
 * when it is ranked.
 */
export default async function Image(props: { params: Promise<Params> }) {
  const { lang: rawLang, id } = await props.params;
  const lang = resolveLocale(rawLang);
  const key = contentKey(id);
  return shareImage(
    key
      ? { kind: "list", lang, subject: id }
      : { kind: "lists-shelf", lang, subject: id.toLowerCase() },
    async () => {
      if (!key) {
        const shelf = await readCardData(async (api) => {
          const profile = await readCardProfile(api, id);
          if (!profile) return null;
          const [{ data: summary }, previews] = await Promise.all([
            api.get<{ data: ProfileSummary }>(
              `/profiles/${encodeURIComponent(profile.username)}/summary`,
            ),
            api.get<{ data: ListPreview[] }>(
              `/profiles/${encodeURIComponent(profile.username)}/lists?limit=8`,
            ),
          ]);
          return { profile, count: summary.lists ?? 0, lists: previews.data };
        });
        if (!shelf) return plainOgImage(plainCard(lang));
        // A cover from each list first, then the rest: the shelf reads as
        // several lists rather than as the first one.
        const firsts = shelf.lists.map((list) => list.covers[0]?.url);
        const rest = shelf.lists.flatMap((list) =>
          list.covers.slice(1).map((cover) => cover.url),
        );
        return shelfCard({
          lang,
          kind: "lists",
          profile: shelf.profile,
          count: shelf.count,
          covers: [...firsts, ...rest].filter((url): url is string =>
            Boolean(url),
          ),
        });
      }

      const data = await readCardData(async (api) => {
        const list = (
          await api.optional<ListResponse>(`/lists/${encodeURIComponent(id)}`)
        )?.data;
        if (!list) return null;
        const items = Array.isArray(list.items) ? list.items : [];
        if (list.kind === "TIERLIST") {
          const { data: tier } = await api.get<TierlistResponse>(
            `/lists/${list.public_id}/tiers`,
          );
          return { list, tier, covers: [] as string[], cells: null };
        }
        if (list.kind === "BINGO") {
          // A card's games where they sit; the FREE centre holds none.
          const placed = items.filter(
            (item) =>
              typeof item.cell === "number" &&
              item.cell >= 0 &&
              item.cell < BINGO_CELLS &&
              item.cell !== BINGO_FREE_CELL,
          );
          const games = await getGamesForRows(placed);
          const byId = new Map(games.map((game) => [game.id, game.coverUrl]));
          const cells: (string | null)[] = Array.from(
            { length: BINGO_CELLS },
            () => null,
          );
          for (const item of placed)
            cells[item.cell!] = byId.get(Number(item.igdb_id)) ?? null;
          return { list, tier: null, covers: [] as string[], cells };
        }
        const first = [...items]
          .sort((a, b) => a.position - b.position)
          .slice(0, 6);
        const games = await getGamesForRows(first);
        const byId = new Map(games.map((game) => [game.id, game.coverUrl]));
        // A null where a game has no cover, so each cover keeps its place:
        // a ranked list's numbers are those places (wallArt).
        return {
          list,
          tier: null,
          covers: first.map((item) => byId.get(Number(item.igdb_id)) ?? null),
          cells: null,
        };
      });
      if (!data) return plainOgImage(plainCard(lang));
      const { list, tier, covers, cells } = data;
      const owner = Array.isArray(list.profiles)
        ? list.profiles[0]
        : list.profiles;
      if (!owner?.username) return plainOgImage(plainCard(lang));
      // The description's words, read before the cut so the cut never leaves
      // a marker open.
      const description = markdownPlainText(list.description, "caption");
      const count = Array.isArray(list.items) ? list.items.length : 0;
      if (cells)
        return bingoCard({
          lang,
          name: list.name,
          body: clamp(description, 105),
          count,
          cells,
          person: owner,
        });
      // A pyramid is a tier list whose five rows hold 1 to 5 games, drawn as
      // the pyramid it is; the tiers come in the order save_tierlist counts
      // them in (position, then id).
      if (tier && list.tier_shape === "PYRAMID")
        return pyramidCard({
          lang,
          name: list.name,
          body: clamp(description, 105),
          count: tier.rankedCount,
          rows: tier.tiers.slice(0, PYRAMID_ROWS).map((row) => ({
            label: row.label,
            color: row.color,
            covers: tier.items
              .filter((item) => item.tierId === row.id)
              .map((item) => item.coverUrl),
          })),
          person: owner,
        });
      if (tier)
        return tierlistCard({
          lang,
          name: list.name,
          body: clamp(description, 105),
          count: tier.rankedCount,
          rows: tier.tiers.slice(0, 4).map((row) => ({
            label: row.label,
            color: row.color,
            covers: tier.items
              .filter((item) => item.tierId === row.id)
              .slice(0, 6)
              .map((item) => item.coverUrl),
          })),
          person: owner,
        });
      return listCard({
        lang,
        name: list.name,
        body: clamp(description, 140),
        ranked: list.ranked,
        count,
        covers,
        person: owner,
      });
    },
    plainCard(lang),
  );
}
