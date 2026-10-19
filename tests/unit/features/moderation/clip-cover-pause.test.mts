import assert from "node:assert/strict";
import test from "node:test";
import {
  isValidElement,
  type ReactElement,
  type ReactNode,
  type SyntheticEvent,
} from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CoverDisclosure } from "@/components/shared/cover-disclosure";
import { SensitiveCover } from "@/components/shared/sensitive-cover";
import { ReportTarget } from "@/features/moderation/components/report-target";
import type { CaseTarget } from "@/features/moderation/types";

/**
 * A reported clip that comes covered plays inside the site's sensitive
 * cover, a disclosure the moderator can close again. Closing it hid the clip
 * and left it playing, and sounding, out of sight: the case now pauses what
 * the cover holds when it closes. The cover itself only passes the toggle
 * on, so it still renders on the server wherever nobody listens.
 */

const OWNER = "8f9a2c7e-1b3d-4e5f-9a8b-7c6d5e4f3a2b";
const VIDEO = "0d1c2b3a-4f5e-4a6b-8c7d-9e0f1a2b3c4d";

const clip = (extra: Partial<CaseTarget> = {}) =>
  ({
    kind: "SCREENSHOT",
    id: "5b1e2c3d-4f5a-4b6c-8d7e-9f0a1b2c3d4e",
    exists: true,
    deleted: false,
    public_id: "AbCdEf1234",
    excerpt: "Olha esse chefe",
    image_url: "/test/poster.avif",
    width: 1280,
    height: 720,
    contains_spoilers: false,
    sensitive: true,
    game_slug: "hollow-knight",
    game_name: "Hollow Knight",
    media_kind: "video",
    video_url: `clips/${OWNER}/${VIDEO}.webm`,
    duration_ms: 42_000,
    ...extra,
  }) as CaseTarget;

/** The first element of `type` in a tree a component returned. */
function find(node: ReactNode, type: unknown): ReactElement | null {
  if (Array.isArray(node)) {
    for (const one of node) {
      const hit = find(one, type);
      if (hit) return hit;
    }
    return null;
  }
  if (!isValidElement(node)) return null;
  if (node.type === type) return node;
  return find((node.props as { children?: ReactNode }).children, type);
}

type Toggle = (event: SyntheticEvent<HTMLDetailsElement>) => void;

test("closing a covered clip's cover pauses the clip, and opening it plays nothing", () => {
  const tree = ReportTarget({
    target: clip(),
    reason: "SPAM",
    lang: "pt-BR",
    full: true,
  });
  const cover = find(tree, SensitiveCover);
  assert.ok(cover, "the clip is not behind the sensitive cover");
  const onToggle = (cover.props as { onToggle?: Toggle }).onToggle;
  assert.equal(typeof onToggle, "function");

  let paused = 0;
  const asked: string[] = [];
  const toggled = (open: boolean) =>
    ({
      currentTarget: {
        open,
        querySelectorAll: (selector: string) => {
          asked.push(selector);
          return [{ pause: () => (paused += 1) }];
        },
      },
    }) as unknown as SyntheticEvent<HTMLDetailsElement>;

  // Opened: the moderator presses play when ready, nothing is touched.
  onToggle!(toggled(true));
  assert.equal(paused, 0);
  // Closed: whatever video the cover holds stops with it.
  onToggle!(toggled(false));
  assert.equal(paused, 1);
  assert.deepEqual(asked, ["video"]);
});

test("the sensitive cover passes its toggle to the disclosure, and needs none", () => {
  const onToggle: Toggle = () => {};
  const disclosure = SensitiveCover({
    sensitive: true,
    lang: "pt-BR",
    onToggle,
    children: "x",
  });
  assert.ok(isValidElement(disclosure));
  assert.equal(disclosure.type, CoverDisclosure);
  assert.equal((disclosure.props as { onToggle?: Toggle }).onToggle, onToggle);
  // Without one it renders as it did, on the server too.
  const html = renderToStaticMarkup(
    SensitiveCover({ sensitive: true, lang: "pt-BR", children: "x" }),
  );
  assert.match(html, /^<details class="mt-3 min-w-0" data-cover="sensitive">/);
  // Not covered: the content as it is, with no disclosure to toggle.
  assert.equal(
    SensitiveCover({
      sensitive: false,
      lang: "pt-BR",
      onToggle,
      children: "x",
    }),
    "x",
  );
});
