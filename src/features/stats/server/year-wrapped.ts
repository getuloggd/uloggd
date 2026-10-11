import "server-only";
import { cachedCardData } from "@/server/seo/og-data";
import type {
  ProfileResponse,
  ProfileYear,
} from "@/features/profile/profile-types";

export const MIN_WRAPPED_YEAR = 2000;

export function parseWrappedYear(raw: string): number | null {
  if (!/^\d{4}$/.test(raw)) return null;
  const year = Number(raw);
  const current = new Date().getUTCFullYear();
  return year >= MIN_WRAPPED_YEAR && year <= current ? year : null;
}

export async function getYearShareSummary(username: string, year: number) {
  return cachedCardData(["year", username, String(year)], async (api) => {
    const [profileResponse, yearResponse] = await Promise.all([
      api.optional<ProfileResponse>(
        `/profiles/${encodeURIComponent(username)}`,
      ),
      api.optional<ProfileYear>(
        `/profiles/${encodeURIComponent(username)}/year/${year}`,
      ),
    ]);
    if (!profileResponse || !yearResponse) return null;
    const { sessions, reviews, library } = yearResponse.data;
    return {
      profile: profileResponse.data,
      sessions: sessions.length,
      // The same count the page shows: a game logged in the library and never
      // written about is still a game played that year, and the card said
      // zero for anybody who keeps one and no diary. Only rows the year
      // played: a wishlisted or re-rated game moved without being played.
      games: new Set([
        ...sessions.map((row) => row.igdb_id),
        ...library.filter((row) => row.played).map((row) => row.igdb_id),
      ]).size,
      minutes: sessions.reduce((sum, row) => sum + (row.minutes ?? 0), 0),
      reviews: reviews.length,
    };
  });
}
