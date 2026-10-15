import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type {
  ArcadeOwnerView,
  Listing,
  Release,
  UrlCheck,
} from "@/features/arcade/contracts";
import {
  RELEASE_PATHS,
  appCanGoLive,
  fieldsRefusedMessage,
  listingFieldMessage,
  listingSource,
  rejectedListing,
  releaseCheckable,
  releaseFieldMessage,
  releaseFieldShown,
  serverFieldMarks,
  withDraftMedia,
  withReleaseCheck,
} from "@/features/arcade/components/portal/portal-rules";

/**
 * The portal's Arcade rules that are not markup: the store page editor
 * starts from the revision the developer was working on (a refused one
 * included, so its text and reasons are not lost), Verificar URL is offered
 * on every release a check takes, a refusal marks the input it is about and
 * says what is wrong there in words, and the section's state takes a check
 * or an image in place on its newest copy.
 */

const LANGS = ["pt-BR", "en", "es"] as const;
const EM_DASH = String.fromCharCode(0x2014);

function listing(status: string, number: number, extra: Partial<Listing> = {}) {
  return {
    name: `Revision ${number}`,
    tagline: "",
    description: { default_locale: "pt-BR", "pt-BR": "Um jogo." },
    tags: [],
    age_rating: "L",
    orientation: "any",
    platforms: ["desktop"],
    privacy_url: "https://studio.dev/privacy",
    terms_url: null,
    support_url: "https://studio.dev/support",
    controller_name: "Studio",
    controller_country: "BR",
    privacy_contact: "privacy@studio.dev",
    id: `listing-${number}`,
    number,
    status,
    media: [],
    submitted_at: null,
    decided_at: null,
    review: null,
    ...extra,
  } as Listing;
}

function owner(
  slots: Partial<ArcadeOwnerView["listing"]> & { rejected?: Listing | null },
  extra: Partial<ArcadeOwnerView> = {},
): ArcadeOwnerView {
  return {
    id: "app",
    slug: "neon-run",
    status: "draft",
    hidden_reason: null,
    created_at: "2026-10-01T12:00:00Z",
    listed_at: null,
    removed_at: null,
    live_release_id: null,
    previous_live_release_id: null,
    listing: { approved: null, pending: null, draft: null, ...slots },
    releases: [],
    data_events: { pending: 0, failed: 0, oldest_pending_at: null },
    events: [],
    notice: null,
    ...extra,
  } as ArcadeOwnerView;
}

test("a refused store page is where the editor starts, with its reasons, until something newer is sent", () => {
  const approved = listing("approved", 1);
  const rejected = listing("rejected", 2, {
    review: {
      decision: "rejected",
      reasons: ["rating_mismatch"],
      note_to_developer: "Raise the rating to 12.",
    },
  });
  // Only a refused page: its text, not a blank form.
  assert.equal(listingSource(owner({ rejected })), rejected);
  // Over the approved one: the refused edits, not the page players see.
  const both = owner({ approved, rejected });
  assert.equal(listingSource(both), rejected);
  assert.equal(
    rejectedListing(both)?.review?.note_to_developer,
    "Raise the rating to 12.",
  );
  // A draft made since leads; the reasons stay beside it.
  const draft = listing("draft", 3);
  assert.equal(listingSource(owner({ approved, rejected, draft })), draft);
  assert.equal(rejectedListing(owner({ approved, rejected, draft })), rejected);
  // Sent again: the review in progress leads, and the old refusal is gone.
  const pending = listing("submitted", 3);
  assert.equal(listingSource(owner({ approved, rejected, pending })), pending);
  assert.equal(rejectedListing(owner({ approved, rejected, pending })), null);
  // An owner view without the slot reads as before.
  assert.equal(listingSource(owner({ approved })), approved);
  assert.equal(listingSource(owner({})), null);
});

test("Verificar URL is offered on every release a manual check takes, and going live follows the database", async () => {
  const sql = await readFile(
    path.join(process.cwd(), "db", "migrations", "0127_arcade.sql"),
    "utf8",
  );
  const begin =
    /FUNCTION public\.begin_arcade_url_check[\s\S]*?status not in \(([^)]*)\)/.exec(
      sql,
    );
  assert.ok(begin, "begin_arcade_url_check was not found");
  const checkable = [...begin[1].matchAll(/'([a-z_]+)'/g)].map((one) => one[1]);
  assert.ok(checkable.includes("approved") && checkable.includes("in_review"));
  for (const status of [
    "draft",
    "submitted",
    "in_review",
    "approved",
    "rejected",
    "withdrawn",
    "revoked",
    "superseded",
  ])
    assert.equal(
      releaseCheckable({ status } as Pick<Release, "status">),
      checkable.includes(status),
      status,
    );

  const live =
    /FUNCTION private\.arcade_can_make_live[\s\S]*?app\.status in \(([^)]*)\)/.exec(
      sql,
    );
  assert.ok(live, "arcade_can_make_live was not found");
  const allowed = [...live[1].matchAll(/'([a-z_]+)'/g)].map((one) => one[1]);
  for (const status of [
    "draft",
    "listed",
    "hidden",
    "suspended",
    "removed",
  ] as const)
    assert.equal(appCanGoLive(status), allowed.includes(status), status);
});

test("a refused field marks its input: the same path, the reserved word's input, or every row of a refused list", () => {
  assert.ok(serverFieldMarks("name", "name"));
  assert.ok(serverFieldMarks("name_reserved", "name"));
  assert.ok(serverFieldMarks("tagline_reserved", "tagline"));
  assert.ok(!serverFieldMarks("name_reserved", "tagline"));
  assert.ok(serverFieldMarks("third_parties", "third_parties.0.purpose"));
  assert.ok(serverFieldMarks("third_parties", "third_parties.3.origin"));
  assert.ok(!serverFieldMarks("third_parties.0.origin", "third_parties"));
  assert.ok(!serverFieldMarks("description", "name"));
  assert.ok(!serverFieldMarks(null, "name"));

  assert.ok(releaseFieldShown("entry_url"));
  assert.ok(releaseFieldShown("third_parties"));
  assert.ok(releaseFieldShown("third_parties.2.purpose"));
  assert.ok(!releaseFieldShown("check_kind"));
  assert.ok(!releaseFieldShown(null));
  assert.ok(RELEASE_PATHS.includes("data_events_url"));
});

test("what is wrong with a field is said under it, in three languages", () => {
  const listingPaths = [
    "name",
    "tagline",
    "description",
    "description.en",
    "controller_name",
    "controller_country",
    "privacy_contact",
    "privacy_url",
    "support_url",
    "terms_url",
  ];
  const releasePaths = [
    "entry_url",
    "data_events_url",
    "third_parties",
    "third_parties.0.origin",
    "third_parties.0.purpose",
    "notes",
  ];
  const generic = listingFieldMessage("brand_new_field", "pt-BR");
  for (const [say, paths] of [
    [listingFieldMessage, listingPaths],
    [releaseFieldMessage, releasePaths],
  ] as const)
    for (const path of paths) {
      const said = LANGS.map((lang) => say(path, lang));
      for (const text of said) {
        assert.ok(text.length > 10, `${path}: ${text}`);
        assert.ok(!text.includes(EM_DASH), `${path} has an em dash`);
      }
      assert.equal(new Set(said).size, 3, `${path} is not translated`);
      assert.notEqual(said[0], generic, `${path} reads as the generic line`);
    }
  // The reserved word has its own sentence under the name and the tagline.
  assert.match(
    listingFieldMessage("name", "pt-BR", "name_reserved"),
    /palavra reservada/,
  );
  assert.match(
    listingFieldMessage("tagline", "en", "tagline_reserved"),
    /reserved word/,
  );
  assert.doesNotMatch(listingFieldMessage("name", "pt-BR"), /reservada/);
  // The line above the buttons points at the fields instead of claiming
  // the red marks explain themselves.
  for (const lang of LANGS)
    assert.doesNotMatch(fieldsRefusedMessage(lang), /vermelho|red|rojo/);
});

test("a check and an image land on the newest copy, so neither undoes the other", () => {
  const release = { id: "r1", entry_url: "https://b.studio.dev/" } as Release;
  const other = { id: "r2", entry_url: "https://a.studio.dev/" } as Release;
  const check = { id: "c1", passed: true } as UrlCheck;
  const app = owner({}, { releases: [release, other] });
  const checked = withReleaseCheck(app, "r1", check);
  // Only the check moves: the URL the save stored stays.
  assert.equal(checked.releases[0].last_check, check);
  assert.equal(checked.releases[0].entry_url, "https://b.studio.dev/");
  assert.equal(checked.releases[1], other);

  // Two uploads that finish in either order both stay on the page.
  const draft = listing("draft", 2);
  const start = owner({ draft });
  const one = { kind: "screenshot", position: 0, image_url: "a" } as const;
  const two = { kind: "screenshot", position: 1, image_url: "b" } as const;
  const both = withDraftMedia(withDraftMedia(start, one, one)!, two, two)!;
  assert.deepEqual(
    both.listing.draft?.media.map((media) => media.image_url).sort(),
    ["a", "b"],
  );
  const removed = withDraftMedia(both, one, null)!;
  assert.deepEqual(
    removed.listing.draft?.media.map((media) => media.image_url),
    ["b"],
  );
  // No draft on screen yet: only a read can show the one the upload made.
  assert.equal(withDraftMedia(owner({}), one, one), null);
});

test("the Arcade pages of an app share the portal's frame, so their one read is kept", async () => {
  // The Arcade section's layout holds the one read of the app's Arcade
  // state its pages share. A key on the portal's page area (the address, to
  // replay an entrance) would mount that layout again and read again on
  // every move between them; a portal page has no entrance, so nothing needs
  // one.
  const shell = await readFile(
    path.join(
      process.cwd(),
      "src/features/developers/components/portal/portal-shell.tsx",
    ),
    "utf8",
  );
  const main = shell.match(/<main\b(?:=>|[^>])*>/)?.[0];
  assert.ok(main, "the portal frame has its page area");
  assert.doesNotMatch(main, /\bkey=/);
  assert.doesNotMatch(main, /animate-/);
});
