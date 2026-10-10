import { expect, test, type APIRequestContext } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  issueApiKey,
  signIn,
} from "./fixtures/account";
import {
  createBlock,
  type ProfileLayout,
} from "@/features/profile/layout/layout-blocks";
import { defaultLayout } from "@/features/profile/layout/default-layout";

/**
 * Profile Studio's API answering real requests: the owner's draft and its
 * version, the refusals the editor relies on (a stale version, an invalid
 * document), and the line between the draft and what visitors see.
 *
 * Every account here is made by the test that uses it and destroyed in that
 * test's finally, so a failure halfway cannot leave one behind.
 */

const OWN = "/api/v1/profile/layout";
const PUBLISH = "/api/v1/profile/layout/publish";
const visible = (username: string) => `/api/v1/profiles/${username}/layout`;

/** The default with one heading added, so it can be told apart from it. */
function withHeading(text: string): ProfileLayout {
  const layout = defaultLayout();
  layout.sections[1].columns[0].blocks.unshift({
    ...createBlock("heading", "headingone"),
    config: { text, size: "lg" },
  });
  return layout;
}

/** Valid in every rule but size: eight text blocks of two-byte characters. */
function oversized(): ProfileLayout {
  const layout = defaultLayout();
  layout.sections.push({
    ...layout.sections[1],
    id: "textsection",
    columns: [
      {
        id: "textcolumn",
        span: 12,
        blocks: Array.from({ length: 8 }, (_, index) => ({
          ...createBlock("text", `textblock${index}`),
          config: { title: "", body: "é".repeat(4_000) },
        })),
      },
    ],
  });
  return layout;
}

async function ownState(request: APIRequestContext) {
  const response = await request.get(OWN);
  expect(response.status()).toBe(200);
  return (await response.json()).data;
}

async function visibleLayout(request: APIRequestContext, username: string) {
  const response = await request.get(visible(username));
  expect(response.status()).toBe(200);
  return (await response.json()).data;
}

test.describe("profile layout api", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.describe.configure({ mode: "serial" });
  test.setTimeout(90_000);

  test("the owner saves under a version and is told what is wrong", async ({
    browser,
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await createAccount("layowner");
    const context = await browser.newContext();
    try {
      await signIn(context, owner);
      const api = context.request;

      // Nothing saved: the default, at the version the first save must name.
      const empty = await ownState(api);
      expect(empty.version).toBe(0);
      expect(empty.customized).toBe(false);
      expect(empty.published).toBeNull();
      expect(empty.published_version).toBeNull();
      expect(empty.draft).toEqual(defaultLayout());

      const first = withHeading("Hello");
      const saved = await api.put(OWN, { data: { layout: first, version: 0 } });
      expect(saved.status()).toBe(200);
      const savedBody = await saved.json();
      expect(savedBody.data.version).toBe(1);
      expect(typeof savedBody.data.updated_at).toBe("string");

      const after = await ownState(api);
      expect(after.version).toBe(1);
      expect(after.customized).toBe(true);
      expect(after.draft).toEqual(first);
      expect(after.published).toBeNull();

      // A stale editor, and one that invented a version: both are told the
      // current one, so they can reload.
      for (const version of [0, 5]) {
        const stale = await api.put(OWN, {
          data: { layout: withHeading("Other tab"), version },
        });
        expect(stale.status(), `version ${version}`).toBe(409);
        const error = (await stale.json()).error;
        expect(error.code).toBe("conflict");
        expect(error.version).toBe(1);
      }

      // A block type outside the registry.
      const foreign = withHeading("Foreign") as unknown as {
        sections: { columns: { blocks: Record<string, unknown>[] }[] }[];
      };
      foreign.sections[1].columns[0].blocks.push({
        id: "foreignblk",
        type: "iframe",
        visibility: { mobile: true, tablet: true, desktop: true },
        style: {
          surface: "none",
          padding: "none",
          align: "start",
          height: "auto",
        },
        config: { src: "https://example.com" },
      });
      const unknownType = await api.put(OWN, {
        data: { layout: foreign, version: 1 },
      });
      expect(unknownType.status()).toBe(400);
      const unknownError = (await unknownType.json()).error;
      expect(unknownError.code).toBe("invalid_request");
      expect(unknownError.issues.length).toBeGreaterThan(0);
      expect(unknownError.issues.length).toBeLessThanOrEqual(20);
      expect(unknownError.issues[0].code).toBe("shape");

      // A document with a rule broken across it.
      const spans = withHeading("Spans");
      spans.sections[1].columns[0].span = 9;
      const badSpans = await api.put(OWN, {
        data: { layout: spans, version: 1 },
      });
      expect(badSpans.status()).toBe(400);
      expect(
        (await badSpans.json()).error.issues.map(
          (issue: { code: string }) => issue.code,
        ),
      ).toEqual(["spans"]);

      const tooLarge = await api.put(OWN, {
        data: { layout: oversized(), version: 1 },
      });
      expect(tooLarge.status()).toBe(400);
      expect(
        (await tooLarge.json()).error.issues.map(
          (issue: { code: string }) => issue.code,
        ),
      ).toContain("too_large");

      // Not a document at all, and not JSON at all.
      const shapeless = await api.put(OWN, {
        data: { layout: { schema: 1 }, version: 1 },
      });
      expect(shapeless.status()).toBe(400);
      expect((await shapeless.json()).error.issues.length).toBeGreaterThan(0);
      const garbage = await api.put(OWN, {
        headers: { "Content-Type": "application/json" },
        data: "{not json",
      });
      expect(garbage.status()).toBe(400);
      expect((await garbage.json()).error.code).toBe("invalid_request");
      const noVersion = await api.put(OWN, { data: { layout: first } });
      expect(noVersion.status()).toBe(400);

      // None of the refusals changed anything.
      const unchanged = await ownState(api);
      expect(unchanged.version).toBe(1);
      expect(unchanged.draft).toEqual(first);

      // Saving the same draft again is not a change.
      const same = await api.put(OWN, { data: { layout: first, version: 1 } });
      expect(same.status()).toBe(200);
      expect((await same.json()).data.version).toBe(1);

      // Nobody, a cookie from another site, and a key without the scope.
      const anonymous = await request.put(OWN, {
        data: { layout: first, version: 1 },
      });
      expect(anonymous.status()).toBe(401);
      expect((await anonymous.json()).error.code).toBe("unauthorized");

      const forged = await api.put(OWN, {
        headers: { Origin: "https://not-uloggd.example" },
        data: { layout: withHeading("Forged"), version: 1 },
      });
      expect(forged.status()).toBe(401);
      expect((await forged.json()).error.code).toBe("unauthorized");

      const key = await issueApiKey(owner, ["profile.read"]);
      const headers = { Authorization: `Bearer ${key.token}` };
      const readOnly = await request.put(OWN, {
        headers,
        data: { layout: withHeading("Key"), version: 1 },
      });
      expect(readOnly.status()).toBe(403);
      expect((await readOnly.json()).error.code).toBe("insufficient_scope");
      const keyRead = await request.get(OWN, { headers });
      expect(keyRead.status()).toBe(200);
      expect((await keyRead.json()).data.draft).toEqual(first);

      // Back to the default, and the next save starts from 0 again.
      const reset = await api.delete(OWN);
      expect(reset.status()).toBe(200);
      expect((await reset.json()).data).toEqual({ reset: true });
      const cleared = await ownState(api);
      expect(cleared.version).toBe(0);
      expect(cleared.customized).toBe(false);
      expect(cleared.draft).toEqual(defaultLayout());
      expect((await api.delete(OWN)).status()).toBe(200);
    } finally {
      await context.close();
      await destroyAccount(owner);
    }
  });

  test("another account only ever writes its own layout", async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await createAccount("layfirst");
    const other = await createAccount("laysecond");
    const ownerContext = await browser.newContext();
    const otherContext = await browser.newContext();
    try {
      await signIn(ownerContext, owner);
      await signIn(otherContext, other);
      const mine = withHeading("Mine");
      expect(
        (
          await ownerContext.request.put(OWN, {
            data: { layout: mine, version: 0 },
          })
        ).status(),
      ).toBe(200);

      // The other account's saves land on its own row: version 0 is accepted
      // (it has none), which it would not be against the first account's.
      const theirs = withHeading("Theirs");
      const otherSave = await otherContext.request.put(OWN, {
        data: { layout: theirs, version: 0 },
      });
      expect(otherSave.status()).toBe(200);
      expect((await otherSave.json()).data.version).toBe(1);
      const otherAgain = await otherContext.request.put(OWN, {
        data: { layout: withHeading("Theirs again"), version: 1 },
      });
      expect(otherAgain.status()).toBe(200);
      expect((await otherAgain.json()).data.version).toBe(2);
      expect(
        (
          await otherContext.request.post(PUBLISH, { data: { version: 2 } })
        ).status(),
      ).toBe(200);
      expect((await otherContext.request.delete(OWN)).status()).toBe(200);

      const ownerState = await ownState(ownerContext.request);
      expect(ownerState.version).toBe(1);
      expect(ownerState.draft).toEqual(mine);
      expect(ownerState.published).toBeNull();
      expect((await ownState(otherContext.request)).draft).toEqual(
        defaultLayout(),
      );
    } finally {
      await ownerContext.close();
      await otherContext.close();
      await destroyAccount(owner);
      await destroyAccount(other);
    }
  });

  test("visitors see what was published and never the draft", async ({
    browser,
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await createAccount("laypublic");
    const context = await browser.newContext();
    try {
      await signIn(context, owner);
      const api = context.request;

      const unsaved = await visibleLayout(request, owner.username);
      expect(unsaved).toEqual({ layout: defaultLayout(), customized: false });

      // Publishing before anything is saved has nothing to publish.
      const nothing = await api.post(PUBLISH, { data: { version: 1 } });
      expect(nothing.status()).toBe(404);
      expect((await nothing.json()).error.code).toBe("not_found");

      const first = withHeading("Published");
      expect(
        (await api.put(OWN, { data: { layout: first, version: 0 } })).status(),
      ).toBe(200);

      // Saved but not published: still the default, for a visitor and for
      // the owner reading their own profile.
      expect(await visibleLayout(request, owner.username)).toEqual({
        layout: defaultLayout(),
        customized: false,
      });
      expect(await visibleLayout(api, owner.username)).toEqual({
        layout: defaultLayout(),
        customized: false,
      });

      expect((await api.post(PUBLISH, { data: { version: 0 } })).status()).toBe(
        400,
      );
      const stale = await api.post(PUBLISH, { data: { version: 2 } });
      expect(stale.status()).toBe(409);
      expect((await stale.json()).error).toMatchObject({
        code: "conflict",
        version: 1,
      });
      const published = await api.post(PUBLISH, { data: { version: 1 } });
      expect(published.status()).toBe(200);
      const publishedBody = (await published.json()).data;
      expect(publishedBody.version).toBe(1);
      expect(typeof publishedBody.published_at).toBe("string");

      expect(await visibleLayout(request, owner.username)).toEqual({
        layout: first,
        customized: true,
      });

      // A new draft after publishing stays the owner's until it is published.
      const second = withHeading("Draft only");
      const resaved = await api.put(OWN, {
        data: { layout: second, version: 1 },
      });
      expect((await resaved.json()).data.version).toBe(2);
      expect(await visibleLayout(request, owner.username)).toEqual({
        layout: first,
        customized: true,
      });
      expect((await visibleLayout(api, owner.username)).layout).toEqual(first);
      const state = await ownState(api);
      expect(state.draft).toEqual(second);
      expect(state.published).toEqual(first);
      expect(state.version).toBe(2);
      expect(state.published_version).toBe(1);
      expect(typeof state.published_at).toBe("string");

      // A reset takes the published copy with it.
      expect((await api.delete(OWN)).status()).toBe(200);
      expect(await visibleLayout(request, owner.username)).toEqual({
        layout: defaultLayout(),
        customized: false,
      });

      const missing = await request.get(visible("e2enobodyatall"));
      expect(missing.status()).toBe(404);
    } finally {
      await context.close();
      await destroyAccount(owner);
    }
  });
});
