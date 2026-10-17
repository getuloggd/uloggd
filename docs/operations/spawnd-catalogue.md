# The spawnd catalogue

[spawnd.gg](https://www.spawnd.gg) is Nuuvem's platform for playing PC demos
in the browser. The partnership with them is why a game page here can offer
one: a tab beside the reviews loads the demo in an iframe, so somebody reading
about a game can try it without leaving. Search offers the same demos as the
"Demos" filter (`demo=1`).

## Where it lives

The embed registry, `catalog.game_embeds` in the catalogue database, is the
list the site serves. Pages never ask spawnd anything: the game page, the
search badges, the cards and `/api/v1/games` read the registry
(`src/integrations/spawnd/spawnd.ts`, cached as `embeds:registry:v1` for five
minutes) and render from it.

A row is a spawnd demo: its spawnd id and embed URL, the IGDB game it belongs
to, the Steam app id, a status (`active`, `coming_soon`,
`temporarily_unavailable`, `removed`) and what the panel shows (name, slug,
descriptions, platforms, store links). Whether the full game is out comes
from the catalogue's own release date for the matched game, never from Steam:
the replicas do not call Steam, and a demo with no match says nothing about
it.

`src/integrations/spawnd/data/spawnd-games.json` is no longer the source. It
answers only where there is no catalogue database (a bare checkout, the
end-to-end harness), and it is a seed a person can load by hand.

## Keeping it current

The catalogue worker runs `embeds-discover` once a day, under the catalogue
jobs' Redis lease like every catalogue job
(`scripts/catalog/sync-catalog.mts`). It reads spawnd the way spawnd's own
pages do (`src/integrations/spawnd/spawnd-discovery.ts`):

| Request                 | What it gives                                                   |
| ----------------------- | --------------------------------------------------------------- |
| `/en/games/__data.json` | `publishedGames`: every demo playable now, with every field     |
| `/en/__data.json`       | `comingSoonGames`: the announced demos (and the home's shelves) |
| `/sitemap.xml`          | game page slugs, at most once a day, only to report `unlisted`  |

These are SvelteKit's data answers, flattened by devalue; the fetcher
unflattens them. Each listing carries spawnd's id, the IGDB and Steam ids,
the status and the store links, so nothing is read per game (a game page's own
`__data.json` answers with empty nodes; the recorded fixture shows it).

Polite by construction: plain `fetch`, one request at a time with a two
second pause, the User-Agent
`uloggd-spawnd-discovery/1.0 (+https://uloggd.com)`, a 20 s deadline and a
4 MB cap on each answer, two or three requests a day.

It fails safe:

- An answer that is not what those pages serve (a Cloudflare challenge, HTML,
  a body that is not JSON, a missing list, an error status, a timeout) stops
  the run before anything is written. The job records `aborted` with the
  reason and tries again in six hours. The attempt is recorded before spawnd
  is asked, so a run that dies halfway (`running`) also waits six hours
  instead of asking again every five minutes.
- A listing with fewer than half the rows the registry serves today (anything
  not `removed`) is not trusted and writes nothing either.
- A row the listing does not include is removed only when two successful
  listings in a row have missed it (`missed_listings`); a row listed again
  starts over.
- After a change the job drops `embeds:registry:v1` from Redis, so the next
  page read sees it; each replica's own memory copy expires within the five
  minutes it is kept.

A demo spawnd gives no IGDB id is matched by its Steam id to the game the
catalogue holds under that Steam id (`catalog.games.steam_app_id`, catalog
0008), a main game, remake or remaster first. On a local copy of the
catalogue that matches 12 of the 16 demos without an IGDB id, once the 0008
backfill has run.

`embeds-verify` still runs every six hours: it asks each embed URL whether it
answers, and three failures make a demo `temporarily_unavailable`, two "not
found" make it `removed`.

`npm run catalog:status` shows the discovery's last run under
`embeds_discovery`: its status, when, and the report (rows written, missed,
removed, matched by Steam, and `unlisted`, sitemap pages neither list
carries).

### If Nuuvem offers a feed

Only `spawnd-discovery.ts` changes: the registry takes `ProviderEmbed` rows,
whoever produces them, and every rule above stays.

## By hand

```bash
npm run embeds:discover                  # the daily run, now
npm run embeds:sync -- --file=<path>     # load a file: adds and updates, never removes
npm run embeds:verify                    # check every embed URL now
```

Each reads `.env.local`, so each acts on production: run them only when that
is the point.

`scripts/integrations/spawnd/spawnd-sync.py` (`npm run spawnd:sync`) still
writes `spawnd-games.json`, the fixture and seed, by walking the site with
Python and `curl_cffi`; production no longer depends on it. Plain Node `fetch`
was answered without a challenge on 2026-10-16 from the workstation; whether
Square Cloud's addresses are answered the same way is what the first
discovery run in production shows (`embeds_discovery`).

## Tests

`tests/fixtures/spawnd/` holds spawnd's own answers, recorded on 2026-10-16
(the two listings, a game page's data and the sitemap's English game pages),
and `tests/unit/integrations/spawnd/spawnd-discovery.test.mts` reads them.
Record new ones the same way when the site changes: a few GETs, one at a time,
with the same User-Agent. They are kept as recorded with one edit: the long
dash (U+2014) in spawnd's descriptions becomes a hyphen, since the repository
holds none and no parser reads it; make the same edit to a new recording.
