import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import {
  arcadeConsentText,
  arcadeNoticeText,
} from "@/features/arcade/consent.ts";

/**
 * The dialogs an Arcade play opens, drawn with their portal opened up (see
 * the probe): what marks them for the specs, and which of their words a
 * screen reader reads with the title.
 */
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/features/arcade/fixtures/host-dialogs-probe.mts",
);

let probed: Promise<Record<string, string>>;
function probe() {
  probed ??= run(
    process.execPath,
    [
      "--import",
      "tsx",
      "--experimental-test-module-mocks",
      "--no-warnings",
      PROBE,
    ],
    {
      env: {
        ...process.env,
        NODE_ENV: "test",
        NEXT_PUBLIC_SITE_URL: "https://uloggd.com",
      },
      timeout: 90_000,
    },
  ).then(({ stdout }) => JSON.parse(stdout.trim().split("\n").pop()!));
  return probed;
}

async function drawn(name: string) {
  const html = (await probe())[name];
  assert.ok(html, `the probe did not draw ${name}`);
  return {
    popup: html.match(/<div [^>]*data-dialog-part="popup"[^>]*>/)?.[0] ?? "",
    descriptions: [
      ...html.matchAll(/data-dialog-part="description">([^<]*)<\/div>/g),
    ].map(([, text]) => text),
  };
}

/** Text as the server writes it into markup. */
function escaped(text: string) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#x27;");
}

test("an Arcade report dialog carries the mark the specs find it by", async () => {
  // From the player bar and from the store page alike.
  for (const placement of ["bar", "page"]) {
    const { popup } = await drawn(`arcade report, ${placement}`);
    assert.match(popup, /data-arcade-report-dialog="true"/, placement);
    assert.match(popup, /data-report-dialog="true"/, placement);
  }
  // Any other report is the same dialog, without the Arcade mark.
  const { popup } = await drawn("profile report");
  assert.match(popup, /data-report-dialog="true"/);
  assert.doesNotMatch(popup, /data-arcade-report-dialog/);
});

test("the notice and the consent are their dialogs' descriptions", async () => {
  // Read with the title when focus lands on Cancelar: Base UI links a
  // dialog only to the text its Description holds.
  const who = {
    controller_name: "Estúdio Faísca",
    controller_country: "PT",
  };
  const notice = await drawn("notice");
  assert.match(notice.popup, /data-arcade-host-dialog="true"/);
  assert.deepEqual(notice.descriptions, [
    escaped(arcadeNoticeText("pt-BR", { host: "neon.faisca.dev", ...who })),
  ]);
  const consent = await drawn("consent");
  assert.deepEqual(consent.descriptions, [
    escaped(
      arcadeConsentText("pt-BR", {
        game_name: "Neon Run",
        mode: "live",
        ...who,
      }),
    ),
  ]);
});
