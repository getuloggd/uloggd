import assert from "node:assert/strict";
import { access, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import ts from "typescript";

/**
 * No levels on the site.
 *
 * The owner's decision (2026-10-21): "remove o sistema de niveis, nao vamos
 * mais ter isso, vamos investir nos minerios". Activities still score points
 * behind the scenes and each threshold still draws one mineral, in the
 * database (`private.grant_level_minerals`), but nothing on the site is
 * called a level or XP any more: no badge beside a name, no breakdown, no
 * dialog on reaching one. The public API keeps its level fields until v2,
 * deprecated (docs/architecture/public-api.md), so the API's own code and
 * reference are not this test's business.
 */

const ROOT = process.cwd();

/** The words, in the three languages. "XP" only in capitals: `xp-feedback`
 * and the like are names in code, not words on screen. */
const LEVEL_WORDS = /\bn[íi]v(?:el|eis|eles)\b|\blevel(?:s|led|ling)?\b/i;
const XP_WORD = /\bXP\b/;
const isLevelText = (text: string) =>
  LEVEL_WORDS.test(text) || XP_WORD.test(text);

/**
 * Where the words may stay. The API answers and documents its deprecated
 * fields; the server and the database still score and pay; the position
 * maths is what the database's thresholds mean.
 */
const OUT_OF_SCOPE = [
  "src/app/api/",
  "src/features/docs/",
  "src/features/profile/profile-level.ts",
];
const isServer = (file: string) => file.split("/").includes("server");

/**
 * Not this system: other things that are honestly called a level.
 * Each is the exact string, so the next mention has to argue for itself.
 */
const OTHER_LEVELS: Record<string, string[]> = {
  // A game's own difficulty, as an example of what a run can be played on.
  "src/features/journal/components/journey-details.tsx": [
    "Difícil, Nightmare, Nível 3",
    "Hard, Nightmare, Level 3",
    "Difícil, Nightmare, Nivel 3",
  ],
  // A rating scale of five steps.
  "src/features/reviews/components/review-studio-form.tsx": [
    "Níveis · 1 a 5",
    "Levels · 1 to 5",
    "Niveles · 1 a 5",
  ],
  // An MP4 box's place in the file, in an encoder's error.
  "src/features/media/clip-encoder/clip-mp4.ts": [" at the top level"],
};

/**
 * Still to go, in the next step of the same change: the wallet (which
 * counts the draws by level) and the XP notice with its setting, which are
 * being reworded around the minerals. Each entry must still hold a level
 * word, so it is taken out of here as soon as its file is done.
 */
const PENDING = [
  "src/features/wallet/",
  "src/app/[lang]/(platform)/wallet/",
  "src/features/profile/components/xp-feedback-provider.tsx",
  "src/features/profile/components/level-progress.tsx",
  "src/features/settings/components/appearance-settings.tsx",
];

/** The code and the interface dictionaries. Other JSON is data: the
 * catalogue's own game descriptions say "levels" about their games. */
async function sourceFiles() {
  const found: string[] = [];
  for (const entry of await readdir(path.join(ROOT, "src"), {
    recursive: true,
  })) {
    const file = path.join("src", entry).split(path.sep).join("/");
    if (/\.tsx?$/.test(file)) found.push(file);
    else if (/^src\/shared\/i18n\/dictionaries\/[\w-]+\.json$/.test(file))
      found.push(file);
  }
  return found;
}

/** Every piece of text in a file: string literals, template chunks, JSX. */
function texts(file: string, source: string) {
  const found: { line: number; text: string }[] = [];
  if (file.endsWith(".json")) {
    const walk = (value: unknown) => {
      if (typeof value === "string") found.push({ line: 0, text: value });
      else if (value && typeof value === "object")
        Object.values(value).forEach(walk);
    };
    walk(JSON.parse(source));
    return found;
  }
  const parsed = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const visit = (node: ts.Node) => {
    // A module's path ("@/features/profile/profile-level") is not text.
    if (
      ts.isImportDeclaration(node) ||
      ts.isExportDeclaration(node) ||
      ts.isImportTypeNode(node)
    )
      return;
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node) ||
      ts.isJsxText(node)
    )
      found.push({
        line: parsed.getLineAndCharacterOfPosition(node.getStart()).line + 1,
        text: node.text,
      });
    ts.forEachChild(node, visit);
  };
  visit(parsed);
  return found;
}

test("nothing on the site says level or XP, in any of the three languages", async () => {
  const files = await sourceFiles();
  assert.ok(files.length > 500, `only ${files.length} files scanned`);
  const found: string[] = [];
  const pendingHit = new Set<string>();
  for (const file of files) {
    if (OUT_OF_SCOPE.some((prefix) => file.startsWith(prefix))) continue;
    if (isServer(file)) continue;
    const source = await readFile(path.join(ROOT, file), "utf8");
    for (const { line, text } of texts(file, source)) {
      if (!isLevelText(text)) continue;
      if (OTHER_LEVELS[file]?.includes(text)) continue;
      const pending = PENDING.find((prefix) => file.startsWith(prefix));
      if (pending) {
        pendingHit.add(pending);
        continue;
      }
      found.push(`${file}:${line} ${JSON.stringify(text).slice(0, 100)}`);
    }
  }
  assert.deepEqual(found, [], `level text on the site:\n${found.join("\n")}`);
  // A pending entry with nothing left to say is done: take it out above.
  assert.deepEqual(
    PENDING.filter((prefix) => !pendingHit.has(prefix)),
    [],
    "these no longer mention a level; remove them from PENDING",
  );
});

test("the level's badge, ring and dialogs are gone, with their rules", async () => {
  for (const file of [
    "src/features/profile/components/profile-level-badge.tsx",
    "src/features/profile/components/level-up-dialog.tsx",
    "src/features/profile/components/stream-levels.tsx",
    "src/features/profile/use-profile-levels.ts",
  ])
    await assert.rejects(access(path.join(ROOT, file)), file);

  const components =
    /\b(ProfileLevelBadge|LevelRing|LevelMark|LevelDialog|LevelDialogHeader|LevelBreakdown|LevelUpDialog|LevelProgress|StreamLevelBadge|StreamLevelProvider|useProfileLevels)\b/;
  const classes = /\blevel-(badge|ring|dialog|up-dialog)\b/;
  const found: string[] = [];
  for (const entry of await readdir(path.join(ROOT, "src"), {
    recursive: true,
  })) {
    if (!/\.(tsx?|css)$/.test(entry)) continue;
    const file = path.join("src", entry).split(path.sep).join("/");
    const source = await readFile(path.join(ROOT, file), "utf8");
    if (components.test(source)) found.push(`${file}: ${components}`);
    if (classes.test(source)) found.push(`${file}: ${classes}`);
  }
  assert.deepEqual(found, []);
});
