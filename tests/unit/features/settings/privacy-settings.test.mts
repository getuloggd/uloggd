import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  PrivacySettings,
  bulkAnswerResult,
  markReading,
  mergeRows,
  nextListPage,
  offersBulkAnswer,
  waitingRequestCount,
} from "@/features/settings/components/privacy-settings";

/**
 * Follow requests and blocks are paged by the server, 50 at a time, and the
 * client used to work out page numbers from 20: after the first 50 rows it
 * asked for page 3 and rows 51 to 100 were never shown. The next page is now
 * the one holding the next unseen row, at the size the server reported.
 */
test("load more asks for the page that holds the next unseen row", () => {
  assert.equal(nextListPage(50, 50), 2);
  assert.equal(nextListPage(100, 50), 3);
  // One row answered on the first page: the server's list moved up by one,
  // so the next unseen row is the 50th, still on page 1.
  assert.equal(nextListPage(49, 50), 1);
  assert.equal(nextListPage(0, 50), 1);
});

test("a page that overlaps what is shown adds only the new rows", () => {
  const shown = [{ id: "a" }, { id: "b" }];
  assert.deepEqual(mergeRows(shown, [{ id: "b" }, { id: "c" }]), [
    { id: "a" },
    { id: "b" },
    { id: "c" },
  ]);
});

function render(overrides: Record<string, unknown> = {}) {
  return renderToStaticMarkup(
    createElement(PrivacySettings, {
      initialScope: "FOLLOWERS",
      initialContentScope: "EVERYONE",
      initialVisibility: "EVERYONE",
      initialLibraryVisibility: "PUBLIC",
      initialPrivate: false,
      initialTwitchUsername: null,
      initialTwitchLive: true,
      initialSteamConnected: false,
      initialSteamPlaying: true,
      initialXboxConnected: false,
      initialXboxPlaying: true,
      initialRequests: [],
      initialBlocked: [
        {
          id: "1",
          username: "blocked_one",
          display_name: "Blocked One",
          avatar_url: "/test/avatar.png",
          created_at: "2026-02-05T12:00:00Z",
        },
      ],
      initialRequestsFetched: 0,
      initialBlockedFetched: 1,
      requestTotal: 0,
      blockedTotal: 1,
      lang: "pt-BR",
      ...overrides,
    } as Parameters<typeof PrivacySettings>[0]),
  ).replace(/<!-- -->/g, "");
}

test("every choice on the privacy tab is a named group, in one order", () => {
  const html = render();
  // Named by its card's heading: two groups offer the same three words.
  for (const id of [
    "privacy-visibility-title",
    "privacy-library-title",
    "privacy-profile-comments-title",
    "privacy-post-comments-title",
  ])
    assert.match(
      html,
      new RegExp(`role="radiogroup"[^>]*aria-labelledby="${id}"`),
      `${id} does not name its group`,
    );
  // Both comment scopes list Todas, Somente seguidores, Ninguém, in that
  // order; they used to disagree.
  const groups = html.split('role="radiogroup"').slice(1);
  const order = (group: string) =>
    [...group.matchAll(/value="(EVERYONE|FOLLOWERS|NOBODY)"/g)].map(
      ([, value]) => value,
    );
  const comments = groups.filter((group) => /NOBODY/.test(group));
  assert.equal(comments.length, 2);
  for (const group of comments)
    assert.deepEqual(order(group).slice(0, 3), [
      "EVERYONE",
      "FOLLOWERS",
      "NOBODY",
    ]);
});

test("a blocked account shows its picture, its page and since when", () => {
  const html = render();
  assert.match(html, /href="\/pt-BR\/u\/blocked_one"/);
  assert.match(html, /<img[^>]*src="[^"]*avatar\.png"/);
  assert.match(html, /Bloqueada em /);
});

test("Twitch and Steam offer no switch when nothing is connected", () => {
  const html = render();
  assert.doesNotMatch(html, /aria-label="Mostrar a live no perfil"/);
  assert.doesNotMatch(html, /aria-label="Mostrar o que estou jogando"/);
  assert.match(html, /Nenhuma conta da Twitch conectada/);
  const connected = render({
    initialTwitchUsername: "streamer",
    initialSteamConnected: true,
  });
  assert.match(connected, /aria-label="Mostrar a live no perfil"/);
  assert.match(connected, /aria-label="Mostrar o que estou jogando"/);
});

test("a private account with an open profile says what each setting does", () => {
  assert.doesNotMatch(render(), /mas o perfil está aberto/);
  assert.match(render({ initialPrivate: true }), /mas o perfil está aberto/);
});

const waiting = (n: number) =>
  Array.from({ length: n }, (_, index) => ({
    id: `r${index}`,
    username: `asker_${index}`,
    display_name: null,
    avatar_url: null,
  }));

/**
 * Somebody with a private account and forty requests answered them one tap
 * at a time. The whole list can now be accepted or declined at once.
 */
test("two or more waiting requests can be answered all at once", () => {
  const html = render({
    initialPrivate: true,
    initialRequests: waiting(3),
    initialRequestsFetched: 3,
    requestTotal: 3,
  });
  assert.match(html, />Aceitar todas</);
  assert.match(html, />Recusar todas</);
  // The result is announced from a region that is there before it arrives,
  // and only from that one element: it used to have a visible twin, so a
  // reader browsing the card heard every result twice.
  assert.match(html, /<p role="status" class="sr-only"><\/p>/);
  assert.equal(html.match(/role="status"/g)?.length, 1);
  // One request has its own buttons; a second pair would say the same.
  const one = render({
    initialPrivate: true,
    initialRequests: waiting(1),
    initialRequestsFetched: 1,
    requestTotal: 1,
  });
  assert.doesNotMatch(one, /Aceitar todas|Recusar todas/);
  // A public account has no request list at all.
  assert.doesNotMatch(
    render({ initialRequests: waiting(3), requestTotal: 3 }),
    /Aceitar todas/,
  );
});

test("the bulk answer covers everything, so a search or a failed read hides it", () => {
  const list = { count: 12, answered: "", query: "", failed: false };
  assert.equal(offersBulkAnswer(list), true);
  assert.equal(offersBulkAnswer({ ...list, count: 1 }), false);
  // The rows on screen would be the matches, the answer every request.
  assert.equal(offersBulkAnswer({ ...list, answered: "ana" }), false);
  assert.equal(offersBulkAnswer({ ...list, query: "an" }), false);
  assert.equal(offersBulkAnswer({ ...list, query: "   " }), true);
  assert.equal(offersBulkAnswer({ ...list, failed: true }), false);
});

test("the result says how many were answered, in every language", () => {
  assert.equal(
    bulkAnswerResult(true, 12, "pt-BR"),
    "12 solicitações aceitas. Essas pessoas agora seguem você.",
  );
  assert.equal(
    bulkAnswerResult(true, 1, "en"),
    "1 request accepted. That person now follows you.",
  );
  assert.equal(bulkAnswerResult(false, 3, "es"), "3 solicitudes rechazadas.");
  assert.equal(bulkAnswerResult(false, 1, "pt-BR"), "1 solicitação recusada.");
  assert.equal(
    bulkAnswerResult(true, 0, "pt-BR"),
    "Nenhuma solicitação estava esperando.",
  );
});

test("accepting all is a PUT with a body, declining all a DELETE that asks first", async () => {
  const source = await readFile(
    path.join(
      process.cwd(),
      "src/features/settings/components/privacy-settings.tsx",
    ),
    "utf8",
  );
  assert.match(
    source,
    /api\s*\.put<\{ data: \{ approved: number \} \}>\("\/social\/follow-requests", \{\s*all: true,\s*\}\)/,
  );
  assert.match(source, /"\/social\/follow-requests\?all=true"/);
  // "Recusar todas" opens the confirmation; only its own button declines.
  assert.match(source, /onClick=\{\(\) => setDecliningAll\(true\)\}/);
  assert.match(source, /onClick=\{\(\) => void answerAllRequests\(false\)\}/);
  // The list is read again afterwards, so newcomers show up.
  assert.match(
    source,
    /setRequestsResult\(bulkAnswerResult[\s\S]{0,400}await readList\("requests", "", 1\)/,
  );
});

test("a list the page could not read says so instead of looking empty", () => {
  // An empty list after a failed read claimed nobody was blocked or waiting.
  const failed = render({
    initialBlocked: [],
    initialBlockedFetched: 0,
    blockedTotal: 0,
    blockedReadFailed: true,
  });
  assert.match(failed, /Não foi possível carregar as contas bloqueadas\./);
  assert.match(failed, /role="alert"/);
  const read = render({
    initialBlocked: [],
    initialBlockedFetched: 0,
    blockedTotal: 0,
  });
  assert.doesNotMatch(read, /Não foi possível carregar as contas bloqueadas/);
});

/**
 * Opening the account accepts every request that is waiting. It asked only
 * when the count on screen was above zero, and two things left that count at
 * 0 with people waiting: a list the page could not read, and a search that
 * matched nobody (the server counts the matches). The switch then opened the
 * account and approved them all without a word.
 */
test("opening the account asks unless nobody is known to be waiting", () => {
  const read = { count: 0, answered: "", failed: false, reading: false };
  assert.equal(waitingRequestCount(read), 0);
  assert.equal(waitingRequestCount({ ...read, count: 4 }), 4);
  // Unknown: the read failed, or a search narrows the count.
  assert.equal(waitingRequestCount({ ...read, failed: true }), null);
  assert.equal(waitingRequestCount({ ...read, answered: "ana" }), null);
  assert.equal(
    waitingRequestCount({ ...read, count: 2, answered: "ana" }),
    null,
  );
  // A retry clears the failure as it starts, while the count is still the
  // failed read's 0: the switch opened the account without asking for as
  // long as the retry took. A read on its way is unknown too.
  assert.equal(waitingRequestCount({ ...read, reading: true }), null);
  assert.equal(waitingRequestCount({ ...read, count: 3, reading: true }), null);
});

/**
 * Both lists shared one "loading" slot holding the last list read. A retry of
 * the requests clears their failure as it starts; a search of the blocked
 * accounts started meanwhile took the slot, the requests then looked settled
 * at the failed read's 0, and opening the account accepted everyone waiting
 * without asking.
 */
test("a read of one list does not settle the other's", async () => {
  const none = { requests: false, blocked: false };
  // The retry of the requests starts, then a search of the blocked accounts.
  let reading = markReading(none, "requests", true);
  reading = markReading(reading, "blocked", true);
  assert.deepEqual(reading, { requests: true, blocked: true });
  // The search lands first: the requests are still on their way, unknown.
  reading = markReading(reading, "blocked", false);
  assert.deepEqual(reading, { requests: true, blocked: false });
  assert.equal(
    waitingRequestCount({
      count: 0,
      answered: "",
      failed: false,
      reading: reading.requests,
    }),
    null,
  );
  // Settled, the count is known again.
  reading = markReading(reading, "requests", false);
  assert.deepEqual(reading, none);
  // Nothing changed hands the same object back, so React skips the render.
  assert.equal(markReading(none, "blocked", false), none);
  // The component keeps one flag per list, set and cleared by the list read,
  // and each list's spinner and empty state read their own.
  const source = await readFile(
    path.join(
      process.cwd(),
      "src/features/settings/components/privacy-settings.tsx",
    ),
    "utf8",
  );
  assert.doesNotMatch(source, /loadingList/);
  assert.match(
    source,
    /const generation = \+\+generations\.current\[list\];\s*setReading\(\(current\) => markReading\(current, list, true\)\);/,
  );
  assert.match(
    source,
    /if \(generations\.current\[list\] === generation\)\s*setReading\(\(current\) => markReading\(current, list, false\)\);/,
  );
  for (const list of ["requests", "blocked"]) {
    assert.equal(
      source.match(new RegExp(`busy=\\{reading\\.${list}\\}`, "g"))?.length,
      2,
      list,
    );
    assert.match(
      source,
      new RegExp(`listErrors\\.${list} \\|\\| reading\\.${list} \\? null`),
    );
  }
});

test("the open-account question has no number when the count is unknown", async () => {
  const source = await readFile(
    path.join(
      process.cwd(),
      "src/features/settings/components/privacy-settings.tsx",
    ),
    "utf8",
  );
  // The gate is the unknown-aware count, not the number on screen, and it
  // knows when a read of the requests is still on its way.
  assert.match(source, /if \(!next && !confirmed && waiting !== 0\)/);
  assert.match(
    source,
    /const waiting = waitingRequestCount\(\{[^}]*failed: Boolean\(listErrors\.requests\),\s*reading: reading\.requests,/,
  );
  // A count that lands at 0 while the question is open keeps the wording
  // without a number, never "as 0 solicitações".
  assert.match(source, /\{waiting === null \|\| waiting === 0\s*\? tri\(/);
  assert.doesNotMatch(source, /lists\.requests\.count > 0/);
  // All three languages say it without a number.
  for (const words of [
    "as solicitações que estiverem esperando são aceitas agora",
    "any requests that are waiting are accepted now",
    "las solicitudes que estén esperando se aceptan ahora",
  ])
    assert.match(source, new RegExp(words));
});

test("a failed request read shows no count beside its error", () => {
  const failed = render({
    initialPrivate: true,
    initialRequests: [],
    initialRequestsFetched: 0,
    requestTotal: 0,
    requestsReadFailed: true,
  });
  assert.match(failed, /Não foi possível carregar as solicitações\./);
  // The heading has no count: a 0 there claimed nobody was waiting.
  assert.doesNotMatch(failed, /Solicitações para seguir<b/);
  const read = render({
    initialPrivate: true,
    initialRequests: waiting(2),
    initialRequestsFetched: 2,
    requestTotal: 2,
  });
  assert.match(read, /Solicitações para seguir<b[^>]*>2<\/b>/);
});
