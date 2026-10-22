/**
 * Run by tests/unit/integrations/igdb/e2e-fixtures.test.mts with ULOGGD_E2E=1
 * and the react-server condition, which the catalogue modules' `server-only`
 * import needs. It asks the readers the pages and the API ask, so what it
 * prints is what the harness serves; nothing here reaches a database, Redis
 * or IGDB.
 */
import {
  countCompanies,
  getCatalogPublisherOptions,
  getCompanyBySlug,
  getCompanyCatalogue,
  getCompanyUpcoming,
  getPopularGames,
  searchCompanies,
} from "@/integrations/igdb/igdb";
import { e2eCoverSvg } from "@/integrations/igdb/igdb-e2e";
import { getAccessArt } from "@/features/auth/server/access-art";
import { GET as cover } from "@/app/api/e2e/cover/[id]/route";

const search = async (
  query: string,
  extra: Partial<Parameters<typeof searchCompanies>[0]> = {},
) =>
  (
    await searchCompanies({
      query,
      role: "any",
      status: "any",
      sort: "relevance",
      page: 1,
      ...extra,
    })
  ).companies.map((company) => company.slug);

const served = async (id: string) => {
  const response = await cover(new Request(`http://localhost/x/${id}`), {
    params: Promise.resolve({ id }),
  });
  return {
    status: response.status,
    type: response.headers.get("content-type"),
    body: await response.text(),
  };
};

const company = await getCompanyBySlug("uloggd-e2e");
const archive = await getCompanyBySlug("e2e-archive");
const publisher = await getCompanyBySlug("e2e-publisher");
const found = await searchCompanies({
  query: "uloggd",
  role: "any",
  status: "any",
  sort: "relevance",
  page: 1,
});
const fixtureCover = await served("900001");
const missing = await served("900999");
const malformed = await served("1e3");
process.env.ULOGGD_E2E = "0";
const outside = await served("900001");
process.env.ULOGGD_E2E = "1";

console.log(
  JSON.stringify({
    search: {
      uloggd: found,
      shouted: await search("  ULOGGD "),
      e2e: await search("e2e"),
      everything: await search(""),
      publishers: await search("", { role: "publisher" }),
      active: await search("", { status: "active" }),
      byName: await search("", { sort: "name" }),
      nothing: await search("nada"),
    },
    counts: {
      uloggd: await countCompanies("uloggd", 1000),
      everything: await countCompanies("", 1000),
      capped: await countCompanies("", 2),
    },
    company: company && {
      ...company,
      developed: company.developed.map((game) => ({
        id: game.id,
        type: game.type,
        coverUrl: game.coverUrl,
      })),
    },
    archive: archive && {
      developedCount: archive.developedCount,
      shelves: archive.developed.length + archive.published.length,
    },
    publisher: publisher && {
      id: publisher.id,
      publishedCount: publisher.publishedCount,
      shelf: publisher.published.length,
    },
    catalogue: await getCompanyCatalogue(900_100),
    unknownCatalogue: await getCompanyCatalogue(42),
    upcoming: (await getCompanyUpcoming(900_100)).map((game) => game.slug),
    chips: await getCatalogPublisherOptions([900_100, 1, 7]),
    covers: {
      first: e2eCoverSvg(900_001),
      second: e2eCoverSvg(900_002),
      unknown: e2eCoverSvg(900_999),
    },
    served: { fixtureCover, missing, malformed, outside },
    pictured: (await getPopularGames()).filter((game) => game.heroUrl).length,
    accessArt: await getAccessArt(),
  }),
);
