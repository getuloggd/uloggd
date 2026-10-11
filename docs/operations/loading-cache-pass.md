# Loading and catalogue population pass

## Proven causes

The Redis adapter awaited optional population after a durable hit, and awaited
a durable read plus Redis population after a successful refresh write. Those
steps included compression and a remote round trip before returning usable data.
Next's installed `after` guide explicitly supports running optional work after
the response. Production now schedules population and invalidation there, while
durable writes and refresh leases still complete before a successful response.
The existing CLI preload marks command-line callers, which still await optional
population before closing their Redis clients; they have no HTTP response to
schedule work after.

Each worker retains at most four optional tasks. Read population captures at
most 128 answers and 4 MiB of serialized entries per task; entries over 4 MiB
are skipped. Refresh population reads at most 128 keys. Overflow, rejected
scheduling and Redis errors preserve the durable response. Timestamps, shared
leases, stale-copy checks, expiry and Redis memory limits are unchanged.

## Measurement

A local probe reused 32 recent public PostgreSQL answers under two temporary
Redis namespaces. Four rounds alternated blocking and deferred population, with
both namespaces cleared before each read and removed afterwards. It made zero
IGDB calls and did not read user progress.

| Population     | Response times, ms | Median, ms |
| -------------- | ------------------ | ---------- |
| Blocking       | 710, 549, 541, 474 | 545        |
| After response | 341, 388, 380, 430 | 384        |

This measures durable-hit catalogue reads that need Redis population. It is not
a claim about all page latency, warm L1 hits or production HTTP response times.
The background work was allowed to finish and verified by the same live Redis
client. The client and PostgreSQL pool were closed after the probe.

## Skeleton audit

The second pass (October 2026) compared every wait state with the page that
replaces it, in the code and side by side in screenshots at 390 and 1440. The
rules it settled, then the table of what each area draws now.

### Rules

- **The page replaces its skeleton where it stands.** The site-wide entrance
  (`motion.css`) runs on `.platform-content > [aria-busy="true"]`, that is on
  the route's wait state only. It used to run on every `main`, and the page
  that replaces a loading `main` is a new element, so the content faded in
  again from transparent after its skeleton had gone. Every loading root marks
  itself `aria-busy`. Reduced motion (the system setting and the site's
  switch) still makes the entrance instant.
- **Nothing is sent transparent.** `QuickGameCard` fades in only when it joins
  a list already on screen (inside an `AnimatePresence`, which skips the cards
  of its first render). Motion writes `initial` into the server's HTML, so
  every shelf rendered on the server used to arrive at opacity 0 and stay
  blank until the scripts ran.
- **One tab-row placeholder.** `TabBarSkeleton` (`components/ui/tabs.tsx`) is
  the only drawing of a tab row: each slot is a tab's own 42px box, the row
  takes the caller's `tabBarClass` margins and `wrap`, so the divider lands at
  the real height. Every loading state with a tab row passes the real count.
  A row of shorter tabs passes their height to the slots too (the library's
  shelves: `[&>span]:min-h-9.5`, as their 38px tabs).
- **Real frames, placeholder content.** A skeleton uses the page's own frame
  classes (`library-hero-content`, `game-stage-inner`, `screenshot-layout`,
  `workspace-hero`, `profile-header`, the profile layout's frames) so it takes
  the page's size at every width, and draws the content with `skeleton-block`
  sized by utilities. New skeleton CSS is not written; rules that only drew a
  skeleton are deleted when it moves to utilities.
- **One fill, one pulse.** Every placeholder is a `skeleton-block`, on the
  clock `SkeletonPulseSync` keeps. The notification rows, the Markdown editor's
  frame and the library hero had fills and keyframes of their own.
- **The owner's extras.** A route is given only its URL. Pages that draw
  something only for their owner (the library's "who can see it" row, the
  lists' create button and visibility filter, the awards' create button and
  status filter) ask the sidebar already on screen whether it links this exact
  path (`useOwnPageSkeleton`, `components/shared/skeleton-viewer.ts`). Unknown
  on the server and before hydration, so the extras are left out rather than
  promised to a visitor.
- **The signed-in shape.** Three pages are another shape for somebody signed
  in: the game (the five log actions, the status panel and the copies), a
  profile (four header buttons rather than three) and a list (the reader's
  progress panel and the report button). Their skeletons ask the sidebar
  whether it shows the account menu (`useSignedInSkeleton`, same file). A
  route skeleton only appears on a navigation, after the shell has hydrated,
  so the answer is the real one; on the server it is "no". What depends on
  data the route cannot see is drawn for the common case and named in the
  skeleton: a game's "Ver registros" (only with a run) is left out, a list's
  description is one line, an award edition has no rules paragraph, and a
  title that names somebody ("Avaliações de ...", "Listas de ..." for a
  visitor) takes two lines on a phone (`WorkspaceHeroSkeleton named`).
- **The page holds one shape where the route cannot know which.** When the
  difference is the page's data and not the reader, the page keeps the room
  either way instead of the skeleton guessing: a game's community card always
  has its player row ("-" where there is no count), and "Alterar capa" sits
  over the cover's corner below 961px, where the cover's column decides the
  stage's height, so neither the player count nor the number of covers moves
  the tabs. An empty reviews archive keeps the room of the three cards its
  placeholder drew, and the moderation console (page and placeholder) is at
  least a window tall, so the footer stays below the fold when an empty queue
  or archive arrives. Home's popular lists sit in a row as tall as the
  tallest card (a four-tier board, two lines of name and of description,
  `HIGHLIGHT_LIST_ROW`), whichever three lists are the most liked, and each
  card is only as tall as its own content, so the empty part of the row is
  no card's link. A named workspace title is exactly two lines on a phone
  (a `NamedTitle`: the title's own words on one, the name on the other with
  an ellipsis, the whole title still in the h1), however short or long the
  display name.
- **Every boundary on the way draws the page.** Coming from outside a
  section, Next shows the section's loading state first (the router's
  prefetch of a dynamic page stops at the first boundary), then the page's
  own. Where one section holds two kinds of page, the section's boundary
  reads the address and draws the one coming: `/lists/<id>` a list's
  header, `/awards/<id>` an edition's (`AwardDetailSkeleton`), a username
  the shelf.
- **No names.** Loading landmarks carry `aria-busy` and no `aria-label`: the
  names were English on every locale. A placeholder that is a live region says
  so once, translated (the notification inbox). The profile's block
  placeholders are hidden and none of them is a `status`; their frames are
  busy and their titles stay readable, and the layout says once, translated,
  that it is loading (`LayoutLoadingStatus`, a polite status that watches for
  busy block frames).

### What each area draws

| Area                 | Wait state                                                                                                                                                                                                              |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Home                 | The band (the spotlight's kicker and name lines, the two 40px links), the highlights grid (three list cards in the tallest card's row, beside the 2x2 screenshots with name, byline and counts), then four reviews.     |
| Library              | The hero in its own frame (owner: the visibility row above the counters, and the three views), the ten shelf tabs at 38px, the toolbar and the grid, each cover with the card's two caption lines.                      |
| Series and copies    | The route reads the requested shelf and view, instead of promising games before opening Series.                                                                                                                         |
| Search               | Seven scope tabs in the shared row, the heading on two lines on a phone, then the scope's own results (covers, cards, rows or reviews).                                                                                 |
| Profile              | The default layout with the page's frames: banner at 8:3, the header (three buttons, four signed in), the round shortcuts, then each block's placeholder (games: whole cards in the page's columns, cover and caption). |
| Connections          | The subpage header, the followers and following tabs, the search field, then the people grid the client also shows.                                                                                                     |
| Numbers, year recap  | The subpage header (numbers: and its line), the year toolbar for a recap, then the headline card, figures and panels in the `year-*` classes.                                                                           |
| Reviews              | The workspace hero (the named title on two lines on a phone), the four archive tabs and the stream. No workbench: the archive no longer has one.                                                                        |
| Screenshots          | The hero, the three filter tabs, the filter workbench, the results heading and the gallery grid, as `ShotsGallery` lands.                                                                                               |
| Lists                | The hero (owner: create button, three counters; a visitor's named title on two lines on a phone), the search and its pickers, the own and shared tabs, the owner's folder chips, the cards.                             |
| Awards shelf         | The hero, the shelf heading and its pickers, then four cards. An edition's id waits in the edition's header rows (eyebrow, title, author, meta, like and share), then its categories.                                   |
| List URLs            | Usernames: the list workspace placeholder. Content ids: the header in its own rows; signed in, with the reader's progress and the report button.                                                                        |
| Game                 | The stage in the page's classes (signed in: actions, panel, copies; else the sign-in line; the community card with its player row), the tabs in a block like the page's, then the about, media and details panels.      |
| Game series          | A series strip reserves its heading, counters, progress track and cover slots while the second catalogue read streams.                                                                                                  |
| Companies            | The route uses the real catalogue and facts columns; upcoming games, trailers, events and rail cards have stream placeholders.                                                                                          |
| Review, entry, run   | Their detail cards, unnamed.                                                                                                                                                                                            |
| Screenshot           | The screenshot page's frame: the picture across the width, the body beside it from 1100px and under it below.                                                                                                           |
| Drafts               | The header (real text), the kind tabs in the shared row with the page's margins, then the rows.                                                                                                                         |
| Sign-in steps        | Reset password and username: the card in `login-shell auth-single`; MFA: in `mfa-challenge-page`. Forgot password only redirects and has none.                                                                          |
| Onboarding library   | The last step's column: eyebrow, title, paragraph, the import card and the two ways out.                                                                                                                                |
| Legal documents      | Inside the docs frame with its 'On this page' row below 1280px: a title, the introduction, the date line and sections of paragraphs.                                                                                    |
| Developer portal     | `PortalShell`'s frame (header, sidebar, heading, app cards), above the portal's layout so it shows while the session is checked.                                                                                        |
| Profile Studio       | The editor's frame, with the side panels the owner folded or opened on this device (it drew the defaults).                                                                                                              |
| Settings, moderation | Owned by their own passes (`settings-skeleton.tsx`, `moderation/loading.tsx`). Settings has nine flat tabs and a grid on General; moderation a three-view switcher, a window tall like the console.                     |

The generic locale fallback (`PageSkeleton`) remains for pages without a
dedicated wait state: about, branding, the company index, the developers
landing, qirvox, safety and verification. The legacy profile paths
(`/u/<name>/activity`, `lists`, `library`, `shots`) have no loading file: the
proxy redirects them before anything renders. Unknown item counts and text
wrapping still depend on the actual response; these placeholders reserve the
known structure rather than inventing content.

Home feed and viewer shelves keep successful payloads during background reads;
the first read remains the point at which a skeleton is shown. Access-denial
invalidation remains in `useApi` and no private data is stored in Redis.

Opening Series directly deliberately avoids loading the game collection. Its
hero therefore does not show collection counter placeholders that would never
receive an answer. Counts already loaded before switching tabs remain usable.

### Beside the skeletons

The same pass moved the phone's create button from a floating circle over the
bottom-right corner into the top bar, first among the wallet and the bell, as
the desktop header has it. Every page had something in that corner (a card's
time, the game page's Compartilhar, a list's title, a settings choice), and no
page can make room for a button floating over all of them. The bar hides on the
way down and returns on the way up, as the button did. The footer then stopped
keeping 86px for that button, and so stopped keeping room for the play bar,
which floats over the bottom edge at every width while a session is open; it
keeps that room again, only while the bar is there
(`[body:has(.play-bar)_&]` in `platform-footer.tsx`).

## Verification

The `loading-states` browser spec holds API responses explicitly. It checks the
shape for four search scopes, that a Series load does not insert game collection
placeholders, and the library's actual cover widths, heights, horizontal gaps
and vertical position
before and after loading, on desktop and mobile. Screenshots are saved locally.
It selects the loaded page frame so a streamed route fallback being removed
cannot be mistaken for the client skeleton under test.

It also measures the hand-over from each route skeleton to its page, at 390
and 1440: home, a game (visitor and signed in, one nobody here has, and one
with alternative covers on a phone), a profile, its reviews and lists (and an
empty archive), a list read by somebody else, settings and moderation (five
open reports, and an empty queue). A route skeleton
only exists on a navigation inside the site (a full load gets the page in the
server's HTML), so each case starts on `/about`, has the router prefetch the
address (the prefetch carries the loading state), holds the navigation's own
RSC request and every browser API read, navigates with `router.push`, waits
(with a limit) for the skeleton, and lets everything go. It asserts that the
layout shift the browser reports stays under 0.1, and that the first block
under the hero lands within 8px of where the skeleton drew it: the browser
reports no shift for that move, because the page's elements are new nodes
rather than the skeleton's moved. Home is also measured at its recent reviews,
under the community highlights, and the empty archive at the footer, with the
same 8px; on the moderation console the footer has to stay below the window
under the skeleton and under the page. Its
fixture gives the owner three reviews and a public list of six games, and a
second reader with a library opens the list and a game; a third account posts
the four screenshots the home page shows. `tests/unit/shared/ui/loading-handover.test.mts`
holds the rules above in the code.

Unit tests additionally hold Redis population unresolved while checking that
durable reads and committed refresh writes return, and check the bounded task
count and a rejected scheduler. Existing freshness and partial-outage tests
continue exercising the same shared lease authority.

Final checks of the first pass:

- Typecheck and complete ESLint passed. Unit suite: 395 passed, zero failed,
  one existing skip for the private NSFW operator fixture.
- Built browser specs ran separately, clearing port 3100 before each and using
  one worker: `loading-states` 12, `series-workspace` 22, `library-series` 12,
  and `api-only-browser` 8 passed, across desktop and mobile.
- One initial desktop Series retry scenario reached page two without showing
  the intercepted 429 error. An isolated rerun and the complete 22-case rerun
  both passed; the first failure's cause remains unconfirmed.
- The standard Turbopack production build passed with the existing Atkinson
  Hyperlegible Next fallback-font warning. The final loading and API navigation
  checks were also run on that compiled production build.
