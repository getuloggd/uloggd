import { fileURLToPath } from "node:url";
import pg from "pg";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { loadTestEnvironment } from "../testing/load-test-environment";
import { extractMentions } from "../../src/shared/text/markdown/mentions";

/**
 * How many old plain-text rows would look different once read as Markdown
 * (docs/architecture/rich-text.md, section 6, "Old plain-text rows"). Comments,
 * bios, the thought and the short descriptions were written as plain text;
 * read in their compact dialect, `*x*`, backticks, `- ` or `1. ` at the start
 * of a line, a backslash or an `&amp;` change how they look. The owner's gate:
 * accept the change if it is under about 0.5% of rows, otherwise give those
 * columns a format column first.
 *
 * Reads a local database only: the test database (`.env.test.local`), or a
 * production copy restored with `npm run db:portable:restore` into a local
 * database whose name says it is for tests (`uloggd_rehearsal`), pointed at
 * with `DIRECT_URL`. The test environment's guard refuses anything else, and
 * so does this script, which also reads inside a read-only transaction.
 *
 *   ULOGGD_ALLOW_TEST_DATABASE=1 npx tsx scripts/maintenance/audit-rich-text.mts
 *
 * It prints counts and categories per field, never a row's words or ids.
 */

/** The compact dialects of section 3, as far as reading old rows goes. */
export type CompactDialect = "comment" | "caption" | "bio" | "thought";

// What no compact dialect reads (section 6): these stay text.
const NEVER = [
  "headingAtx",
  "setextUnderline",
  "blockQuote",
  "thematicBreak",
  "htmlFlow",
  "htmlText",
  "labelStartImage",
  "labelStartLink",
  "autolink",
  "definition",
  "codeIndented",
];
// The bio and the thought are bold, italic, mentions and emoji only.
const DISABLED: Record<CompactDialect, string[]> = {
  comment: NEVER,
  caption: NEVER,
  bio: [...NEVER, "list", "codeFenced", "codeText"],
  thought: [...NEVER, "list", "codeFenced", "codeText"],
};

/** What made a row look different; a row can have several. */
export type Category =
  | "emphasis"
  | "inline code"
  | "code block"
  | "list"
  | "escape"
  | "entity"
  | "mention"
  | "whitespace";

export const CATEGORIES: readonly Category[] = [
  "emphasis",
  "inline code",
  "code block",
  "list",
  "escape",
  "entity",
  "mention",
  "whitespace",
];

type Field = {
  /** The column, as a reader of the schema knows it. */
  name: string;
  dialect: CompactDialect;
  /** Whether the plain text already linked mentions (`MentionText`). */
  mentions: boolean;
  /** One column, a row per stored text. */
  select: string;
};

const ARRAY = (column: string) =>
  `jsonb_array_elements(case when jsonb_typeof(${column})='array' then ${column} else '[]'::jsonb end)`;

/** The fields that become compact (section 3, "Where each field goes"). */
export const FIELDS: readonly Field[] = [
  {
    name: "content_comments.body",
    dialect: "comment",
    mentions: true,
    select: "select body as text from public.content_comments",
  },
  {
    name: "profile_comments.body",
    dialect: "comment",
    mentions: true,
    select: "select body as text from public.profile_comments",
  },
  {
    name: "profiles.bio",
    dialect: "bio",
    mentions: false,
    select: "select bio as text from public.profiles",
  },
  {
    name: "profiles.thought",
    dialect: "thought",
    mentions: false,
    select: "select thought as text from public.profiles",
  },
  {
    name: "screenshots.description",
    dialect: "caption",
    mentions: true,
    select: "select description as text from public.screenshots",
  },
  {
    name: "reviews.aspect_ratings[].note",
    dialect: "caption",
    mentions: true,
    select: `select aspect->>'note' as text from public.reviews, ${ARRAY("aspect_ratings")} as aspect`,
  },
  {
    name: "game_lists.description",
    dialect: "caption",
    mentions: false,
    select: "select description as text from public.game_lists",
  },
  {
    name: "game_list_items.note",
    dialect: "caption",
    mentions: false,
    select: "select note as text from public.game_list_items",
  },
  {
    name: "game_awards.rules",
    dialect: "caption",
    mentions: false,
    select: "select rules as text from public.game_awards",
  },
  {
    name: "game_awards.categories[].description",
    dialect: "caption",
    mentions: false,
    select: `select category->>'description' as text from public.game_awards, ${ARRAY("categories")} as category`,
  },
];

type MdNode = {
  type: string;
  value?: string;
  children?: MdNode[];
  position?: { start: { offset?: number }; end: { offset?: number } };
};

const parsers = new Map<CompactDialect, ReturnType<typeof parserFor>>();

function parserFor(dialect: CompactDialect) {
  // The technique `remarkBlockDirectives` uses: micromark's own switch.
  return unified()
    .use(remarkParse)
    .use(function disable(this: { data(): object }) {
      const data = this.data() as { micromarkExtensions?: object[] };
      (data.micromarkExtensions ??= []).push({
        disable: { null: DISABLED[dialect] },
      });
    });
}

// A backslash before ASCII punctuation, and a character reference: Markdown
// shows what they stand for, plain text showed them as typed.
const ESCAPE = /\\[!-/:-@[-`{-~]/;
const ENTITY = /&(?:#\d{1,7}|#x[\da-f]{1,6}|[a-z][a-z\d]{1,31});/i;

const lf = (text: string) => text.replace(/\r\n?/g, "\n");

/** What would look different in `text` read in the field's dialect. */
export function classifyRow(
  text: string,
  field: Pick<Field, "dialect" | "mentions">,
) {
  const found = new Set<Category>();
  let parser = parsers.get(field.dialect);
  if (!parser) parsers.set(field.dialect, (parser = parserFor(field.dialect)));
  const tree = parser.parse(text) as MdNode;
  const code: Array<[number, number]> = [];
  const source = (node: MdNode) =>
    text.slice(
      node.position?.start.offset ?? 0,
      node.position?.end.offset ?? 0,
    );
  const walk = (node: MdNode) => {
    if (node.type === "emphasis" || node.type === "strong")
      found.add("emphasis");
    else if (node.type === "inlineCode") found.add("inline code");
    else if (node.type === "code") found.add("code block");
    else if (node.type === "list") found.add("list");
    else if (node.type === "break" && source(node).startsWith("\\"))
      found.add("escape");
    else if (node.type === "text") {
      const written = lf(source(node));
      if (written !== lf(node.value ?? "")) {
        const escape = ESCAPE.test(written);
        const entity = ENTITY.test(written);
        if (escape) found.add("escape");
        if (entity) found.add("entity");
        // Otherwise only the indentation of a line inside the paragraph went.
        if (!escape && !entity) found.add("whitespace");
      }
    }
    if (node.type === "code" || node.type === "inlineCode")
      code.push([
        node.position?.start.offset ?? 0,
        node.position?.end.offset ?? 0,
      ]);
    node.children?.forEach(walk);
  };
  walk(tree);
  // Markdown drops the spaces a line starts with, outside code.
  for (const line of text.matchAll(/^[ \t]+\S/gm))
    if (!code.some(([from, to]) => line.index >= from && line.index < to))
      found.add("whitespace");
  if (!field.mentions && extractMentions(text).length) found.add("mention");
  return found;
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

/** The connection, if it is a local one; otherwise a refusal. */
export function localDatabase(url: string | undefined) {
  if (!url)
    throw new Error(
      "No local database: set DIRECT_URL in .env.test.local, or point it at a local restore.",
    );
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("The database URL cannot be read.");
  }
  // pg connects to a `host` query parameter rather than the URL's own host
  // (`postgres://127.0.0.1/x_test?host=remote.example.net` reaches the
  // remote one), and libpq also reads `hostaddr` and lists of hosts: every
  // host named anywhere in the URL must be this machine.
  const parameter = (name: string) =>
    [...parsed.searchParams]
      .filter(([key]) => key.toLowerCase() === name)
      .map(([, value]) => value);
  const hosts = [
    parsed.hostname,
    ...[...parameter("host"), ...parameter("hostaddr")].flatMap((value) =>
      value.split(","),
    ),
  ].map((host) => host.trim());
  const remote = hosts.find((host) => !LOOPBACK.has(host.toLowerCase()));
  if (remote !== undefined)
    throw new Error(
      `Refusing ${remote || "a database with no host"}: the audit reads a local database only.`,
    );
  // What pg uses: the last `host` or `port` parameter over the URL's own.
  const host = parameter("host").at(-1)?.trim() || parsed.hostname;
  const port = parameter("port").at(-1) || parsed.port || "5432";
  return {
    connectionString: url,
    label: `${host}:${port}${parsed.pathname}`,
  };
}

type Tally = {
  rows: number;
  changed: number;
  beyondWhitespace: number;
  categories: Map<Category, number>;
};

function tally(): Tally {
  return {
    rows: 0,
    changed: 0,
    beyondWhitespace: 0,
    categories: new Map(),
  };
}

function count(into: Tally, found: Set<Category>) {
  into.rows++;
  if (!found.size) return;
  into.changed++;
  if ([...found].some((category) => category !== "whitespace"))
    into.beyondWhitespace++;
  for (const category of found)
    into.categories.set(category, (into.categories.get(category) ?? 0) + 1);
}

const share = (part: number, whole: number) =>
  `${part} (${whole ? ((part / whole) * 100).toFixed(2) : "0.00"}%)`;

async function main() {
  // The test guard first: the flag, loopback, a test database's name and no
  // production host, for every connection the environment holds.
  loadTestEnvironment({ requireFlag: true });
  const database = localDatabase(
    process.env.DIRECT_URL || process.env.DATABASE_URL,
  );
  const client = new pg.Client({
    connectionString: database.connectionString,
    connectionTimeoutMillis: 10_000,
  });
  await client.connect();
  const results: Array<{ field: Field; tally: Tally | null }> = [];
  try {
    await client.query("begin transaction read only");
    for (const field of FIELDS) {
      const result = tally();
      await client.query("savepoint field");
      try {
        await client.query(
          `declare audit_rows no scroll cursor for select written from (${field.select}) as stored(written) where written is not null and btrim(written) <> ''`,
        );
        for (;;) {
          const { rows } = await client.query<{ written: string }>(
            "fetch 1000 from audit_rows",
          );
          if (!rows.length) break;
          for (const { written } of rows)
            count(result, classifyRow(written, field));
        }
        await client.query("close audit_rows");
        await client.query("release savepoint field");
        results.push({ field, tally: result });
      } catch (error) {
        // A copy older than the field (no such table or column) skips it.
        const code = (error as { code?: string }).code;
        if (code !== "42P01" && code !== "42703") throw error;
        await client.query("rollback to savepoint field");
        results.push({ field, tally: null });
      }
    }
    await client.query("rollback");
  } finally {
    await client.end();
  }

  console.log(`Rich text audit of ${database.label} (read only)`);
  console.log(
    "Rows whose look changes when read as their compact Markdown dialect.\n",
  );
  const all = tally();
  for (const { field, tally: result } of results) {
    const label = `${field.name} [${field.dialect}]`.padEnd(48);
    if (!result) {
      console.log(`${label} not in this database`);
      continue;
    }
    all.rows += result.rows;
    all.changed += result.changed;
    all.beyondWhitespace += result.beyondWhitespace;
    for (const [category, rows] of result.categories)
      all.categories.set(category, (all.categories.get(category) ?? 0) + rows);
    const categories = CATEGORIES.filter((category) =>
      result.categories.has(category),
    )
      .map((category) => `${category} ${result.categories.get(category)}`)
      .join(", ");
    console.log(
      `${label} rows ${String(result.rows).padStart(7)}  changed ${share(result.changed, result.rows).padEnd(16)} beyond whitespace ${share(result.beyondWhitespace, result.rows).padEnd(16)} ${categories}`,
    );
  }
  console.log(
    `\n${"All fields".padEnd(48)} rows ${String(all.rows).padStart(7)}  changed ${share(all.changed, all.rows).padEnd(16)} beyond whitespace ${share(all.beyondWhitespace, all.rows)}`,
  );
  console.log(
    `By category (a row can count in several): ${CATEGORIES.map(
      (category) => `${category} ${all.categories.get(category) ?? 0}`,
    ).join(", ")}`,
  );
  console.log(
    "The owner's gate: accept if under about 0.5% of rows change; otherwise add a format column first.",
  );
}

// Run, not imported: the unit tests import the classifier.
if (process.argv[1] === fileURLToPath(import.meta.url))
  main().catch((error) => {
    console.error(`audit-rich-text: ${(error as Error).message}`);
    process.exit(1);
  });
