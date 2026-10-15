import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import {
  decodePunycode,
  foldConfusables,
  idnLabelVerdict,
} from "../../src/shared/security/idn";
import { hasDatabase, withRollback } from "./harness.mts";
import {
  act,
  approve,
  arcadeApp,
  arcadeSettings,
  asSuperuser,
  check,
  draftRelease,
  listingFields,
  refusal,
  refusalHint,
  releaseFields,
  setOverride,
  submitted,
} from "./arcade-fixtures.mts";

/**
 * Internationalized hosts in the database (db/migrations/0130, arcade.md
 * 3.1): RFC 3492 decoding, the host rule the CHECKs call, the `allow_idn`
 * switch on saving, submitting and making live a release, and the
 * development URL that never takes one. The route's label rules
 * (src/shared/security/idn.ts) are stricter; what this file holds is that
 * the database reads a label as the interface does and never refuses one
 * the interface accepts, short of the switch.
 */
const skip = { skip: hasDatabase ? false : "DIRECT_URL is not set" };

const SAVE = "select * from public.save_arcade_release($1, $2, $3::jsonb)";
const SUBMIT = "select * from public.submit_arcade_release($1, $2, $3)";
const LIVE = "select * from public.set_arcade_live_release($1, $2, $3)";
const OVERRIDE = "select public.set_arcade_dev_override($1, $2, $3)";

/** The code points of a string, as hexadecimal. */
const points = (text: string | null) =>
  text === null
    ? null
    : [...text].map((character) => character.codePointAt(0)!.toString(16));

/** RFC 3492 section 7.1: the Punycode of each sample and what it decodes to. */
const RFC_3492: [string, string, string][] = [
  [
    "A Arabic (Egyptian)",
    "egbpdaj6bu4bxfgehfvwxn",
    "644 64a 647 645 627 628 62a 643 644 645 648 634 639 631 628 64a 61f",
  ],
  [
    "B Chinese (simplified)",
    "ihqwcrb4cv8a8dqg056pqjye",
    "4ed6 4eec 4e3a 4ec0 4e48 4e0d 8bf4 4e2d 6587",
  ],
  [
    "C Chinese (traditional)",
    "ihqwctvzc91f659drss3x8bo0yb",
    "4ed6 5011 7232 4ec0 9ebd 4e0d 8aaa 4e2d 6587",
  ],
  [
    "D Czech",
    "Proprostnemluvesky-uyb24dma41a",
    "50 72 6f 10d 70 72 6f 73 74 11b 6e 65 6d 6c 75 76 ed 10d 65 73 6b 79",
  ],
  [
    "E Hebrew",
    "4dbcagdahymbxekheh6e0a7fei0b",
    "5dc 5de 5d4 5d4 5dd 5e4 5e9 5d5 5d8 5dc 5d0 5de 5d3 5d1 5e8 5d9 5dd 5e2 5d1 5e8 5d9 5ea",
  ],
  [
    "F Hindi (Devanagari)",
    "i1baa7eci9glrd9b2ae1bj0hfcgg6iyaf8o0a1dig0cd",
    "92f 939 932 94b 917 939 93f 928 94d 926 940 915 94d 92f 94b 902 928 939 940 902 92c 94b 932 938 915 924 947 939 948 902",
  ],
  [
    "G Japanese (kanji and hiragana)",
    "n8jok5ay5dzabd5bym9f0cm5685rrjetr6pdxa",
    "306a 305c 307f 3093 306a 65e5 672c 8a9e 3092 8a71 3057 3066 304f 308c 306a 3044 306e 304b",
  ],
  [
    "H Korean (Hangul syllables)",
    "989aomsvi5e83db1d2a355cv1e0vak1dwrv93d5xbh15a0dt30a5jpsd879ccm6fea98c",
    "c138 acc4 c758 baa8 b4e0 c0ac b78c b4e4 c774 d55c ad6d c5b4 b97c c774 d574 d55c b2e4 ba74 c5bc b9c8 b098 c88b c744 ae4c",
  ],
  [
    "I Russian (Cyrillic)",
    "b1abfaaepdrnnbgefbaDotcwatmq2g4l",
    "43f 43e 447 435 43c 443 436 435 43e 43d 438 43d 435 433 43e 432 43e 440 44f 442 43f 43e 440 443 441 441 43a 438",
  ],
  [
    "J Spanish",
    "PorqunopuedensimplementehablarenEspaol-fmd56a",
    "50 6f 72 71 75 e9 6e 6f 70 75 65 64 65 6e 73 69 6d 70 6c 65 6d 65 6e 74 65 68 61 62 6c 61 72 65 6e 45 73 70 61 f1 6f 6c",
  ],
  [
    "K Vietnamese",
    "TisaohkhngthchnitingVit-kjcr8268qyxafd2f1b9g",
    "54 1ea1 69 73 61 6f 68 1ecd 6b 68 f4 6e 67 74 68 1ec3 63 68 1ec9 6e f3 69 74 69 1ebf 6e 67 56 69 1ec7 74",
  ],
  [
    "L 3<nen>B<gumi>",
    "3B-ww4c5e180e575a65lsy2b",
    "33 5e74 42 7d44 91d1 516b 5148 751f",
  ],
  [
    "M <amuro><namie>-with-SUPER-MONKEYS",
    "-with-SUPER-MONKEYS-pc58ag80a8qai00g7n9n",
    "5b89 5ba4 5948 7f8e 6075 2d 77 69 74 68 2d 53 55 50 45 52 2d 4d 4f 4e 4b 45 59 53",
  ],
  [
    "N Hello-Another-Way-<sorezore>",
    "Hello-Another-Way--fc4qua05auwb3674vfr0b",
    "48 65 6c 6c 6f 2d 41 6e 6f 74 68 65 72 2d 57 61 79 2d 305d 308c 305e 308c 306e 5834 6240",
  ],
  [
    "O <hitotsu><yane><no><shita>2",
    "2-u9tlzr9756bt3uc0v",
    "3072 3068 3064 5c4b 6839 306e 4e0b 32",
  ],
  [
    "P Maji<de>Koi<suru>5",
    "MajiKoi5-783gue6qz075azm5e",
    "4d 61 6a 69 3067 4b 6f 69 3059 308b 35 79d2 524d",
  ],
  [
    "Q <pafii>de<runba>",
    "de-jg4avhby1noc0d",
    "30d1 30d5 30a3 30fc 64 65 30eb 30f3 30d0",
  ],
  [
    "R <sono><supiido><de>",
    "d9juau41awczczp",
    "305d 306e 30b9 30d4 30fc 30c9 3067",
  ],
];

/** Decodes each label in the database, in one round trip. */
async function decodeAll(
  tx: Parameters<typeof asSuperuser>[0],
  labels: string[],
) {
  await asSuperuser(tx);
  const rows = await tx.query<{ decoded: string | null }>(
    `select private.arcade_punycode_decode(l.label) as decoded
       from unnest($1::text[]) with ordinality as l(label, at) order by l.at`,
    [labels],
  );
  return rows.map((row) => row.decoded);
}

/** A small seeded generator, so a failing label can be found again. */
function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

test(
  "RFC 3492 7.1: the database decodes every sample, and reads every label as the interface does",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const labels = RFC_3492.map(([, code]) => `xn--${code}`);
      const decoded = await decodeAll(tx, labels);
      RFC_3492.forEach(([name, , expected], index) => {
        assert.deepEqual(points(decoded[index]), expected.split(" "), name);
        assert.equal(decoded[index], decodePunycode(labels[index]), name);
      });

      // (S) is all ASCII, which no A-label may be; the rest are not labels,
      // do not decode, overflow, or decode past what a code point can be.
      const refused = [
        "xn---> $1.00 <--",
        "xn--",
        "xn--abc-",
        "xn---",
        "xn--a-",
        "xn--0",
        "xn--99999999999",
        "xn--zzzzzzzzzzzzzzz",
        "xn--ü",
        "abc",
        "ab--cd",
        // A surrogate, on its own and after a letter, and U+110000.
        "xn--ib9b",
        "xn--9ca4335i",
        "xn--en32g",
      ];
      const none = await decodeAll(tx, refused);
      refused.forEach((label, index) => {
        assert.equal(none[index], null, label);
        assert.equal(decodePunycode(label), null, label);
      });
      // The prefix in any case, a case annotation ignored, and the ends of
      // the range: U+0080 and U+10FFFF.
      const edges = ["XN--ao-siap", "xn--ao-siaP", "xn--a", "xn--dn32g"];
      const decodedEdges = await decodeAll(tx, edges);
      assert.deepEqual(decodedEdges, ["ação", "ação", "\u0080", "\u{10ffff}"]);
      edges.forEach((label, index) =>
        assert.equal(decodedEdges[index], decodePunycode(label), label),
      );

      // Labels nobody chose: whatever each decodes to, or that it does not,
      // the database and the interface agree.
      const next = seeded(130);
      const alphabet =
        "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789--";
      const random = Array.from({ length: 3000 }, () => {
        const length = 1 + Math.floor(next() * 18);
        let label = "xn--";
        for (let i = 0; i < length; i += 1)
          label += alphabet[Math.floor(next() * alphabet.length)];
        return label;
      });
      const fuzzed = await decodeAll(tx, random);
      const disagree = random.filter(
        (label, index) => fuzzed[index] !== decodePunycode(label),
      );
      assert.deepEqual(disagree, []);
      assert.ok(
        fuzzed.filter((value) => value !== null).length > 100,
        "the sample decodes often enough to compare something",
      );
    });
  },
);

test(
  "the fold and the skeleton read a name as the interface reads it",
  skip,
  async () => {
    await withRollback(async (tx) => {
      await asSuperuser(tx);
      // Every pair of 0127's fold, and text whose case does not depend on
      // the database: ASCII, letters already lowercase, and characters a
      // compatibility decomposition turns into ASCII. PostgreSQL's lower()
      // follows the database's ctype outside ASCII (the local one is C), so
      // a capital the fold does not map (Ж, Σ, Æ) is compared through the
      // skeleton below, which keeps only a-z and 0-9.
      const folded = [
        ..."АаВвЕеІіЈјКкМмНнОоРрСсТтУуХхЅѕԁԛԚӀӏɡıɩǀłŁøØđĐΑαΒΕεΙιΚκΝνΟοΡρΤτΥυΧχօսՍց",
        "Ação Rápida",
        "ULOGGD",
        "ｕｌｏｇｇｄ",
        "Ⓤⓛⓞⓖⓖⓓ",
        "ﬁnal",
        "u̶l̶o̶g̶g̶d̶",
        "ülöğğd",
        "uℓoggd",
        "ulоggd",
        "жук λόγος straße æon",
        "u1oggd 9ame",
        "",
      ];
      const [{ answers }] = await tx.query<{ answers: string[] }>(
        "select array_agg(private.arcade_fold(v.value) order by v.at) as answers from unnest($1::text[]) with ordinality as v(value, at)",
        [folded],
      );
      folded.forEach((value, index) =>
        assert.equal(
          answers[index],
          foldConfusables(value),
          JSON.stringify(value),
        ),
      );

      const skeleton = (value: string) =>
        foldConfusables(value)
          .replace(
            /[01i|9q]/g,
            (character) =>
              ({ "0": "o", "1": "l", i: "l", "|": "l", "9": "g", q: "g" })[
                character
              ]!,
          )
          .replace(/[^a-z0-9]/g, "");
      const named = [
        ...folded,
        "ЖУК",
        "ΣΟΦΙΑ uloggd",
        "Æsir",
        "ULOGGD-Ж",
        "U L O G G D",
        "uloggd́x",
        "the u|0ggd fan",
        "Uloqqd",
        "pixel quest",
      ];
      const rows = await tx.query<{ skeleton: string; names: boolean }>(
        `select private.arcade_skeleton(v.value) as skeleton, private.arcade_names_uloggd(v.value) as names
           from unnest($1::text[]) with ordinality as v(value, at) order by v.at`,
        [named],
      );
      named.forEach((value, index) => {
        assert.equal(
          rows[index].skeleton,
          skeleton(value),
          JSON.stringify(value),
        );
        assert.equal(
          rows[index].names,
          skeleton(value).includes("uloggd"),
          JSON.stringify(value),
        );
      });
    });
  },
);

test(
  "the host rule takes an internationalized label that decodes and does not read as uloggd, and never one fewer than the interface",
  skip,
  async () => {
    await withRollback(async (tx) => {
      await asSuperuser(tx);
      const valid = async (host: string) => {
        const [row] = await tx.query<{ valid: boolean }>(
          "select private.arcade_host_valid($1) as valid",
          [host],
        );
        return row.valid;
      };
      assert.equal(await valid("jogo.xn--ao-siap.br"), true);
      assert.equal(await valid("xn--wgv71a119e.jp"), true);
      for (const host of [
        // ulоggd with a Cyrillic о; ülöggd; uloggd with a combining accent.
        "xn--ulggd-kye.com",
        "jogo.xn--lggd-5qa8a.com",
        "xn--uloggdx-yge.example.com",
        // All ASCII once decoded, no decoding at all, an overflow.
        "xn--abc-.com",
        "xn--zzzzzzzzzzzzzzz.com",
        // A C1 control, a right-to-left override, a zero-width space.
        "xn--a.example.com",
        "xn--jogoexe-376c.example.com",
        "xn--ab-g1t.example.com",
        // The rules of 0127 still hold around it.
        "XN--ao-siap.br",
        "xn--ao-siap.localhost",
        "xn--ao-siap.squareweb.app",
      ])
        assert.equal(await valid(host), false, host);

      // Every label the interface accepts, the database accepts: the route's
      // rules are the stricter ones, so the database never answers
      // url_invalid for a host the form let through.
      const words = [
        "ação",
        "日本語",
        "пример",
        "ελληνικά",
        "जोगो",
        "ゲーム",
        "jogo-ação",
        "münchen",
        "bücher",
        "straße",
        "한국어",
        "δοκιμή",
        "例え",
        "mañana",
        "çay",
        "привет",
        "שלום",
        "مثال",
        "ไทย",
        "jogo日本",
        "تست",
        "gamé",
      ];
      for (const word of words) {
        const label = new URL(`https://${word}.invalid/`).hostname.replace(
          /\.invalid$/,
          "",
        );
        assert.equal(idnLabelVerdict(label).ok, true, word);
        assert.equal(await valid(`${label}.com.br`), true, word);
      }

      // The CHECK on a release's origin calls the same rule.
      const { owner, app } = await arcadeApp(tx);
      await asSuperuser(tx);
      const insert =
        "insert into public.arcade_releases (app_id, number, entry_url, entry_origin, entry_path, platforms) values ($1, $2, $3, $4, '/', '{desktop}')";
      assert.equal(
        await refusal(tx, insert, [
          app,
          1,
          "https://jogo.xn--ao-siap.br/",
          "https://jogo.xn--ao-siap.br",
        ]),
        null,
      );
      assert.equal(
        (
          await refusal(tx, insert, [
            app,
            2,
            "https://xn--ulggd-kye.com/",
            "https://xn--ulggd-kye.com",
          ])
        )?.slice(0, 5),
        "23514",
      );
      // The development URL's origin rule keeps refusing every xn-- host.
      const [override] = await tx.query<{ https: boolean; ascii: boolean }>(
        `select private.arcade_override_origin_valid('https://jogo.xn--ao-siap.br') as https,
                private.arcade_override_origin_valid('https://jogo.example.com') as ascii`,
      );
      assert.deepEqual(override, { https: false, ascii: true });

      // Nobody but the definers calls the helpers.
      for (const role of ["authenticated", "anon", "backend"] as const) {
        await act(tx, role, role === "authenticated" ? owner : null);
        for (const sql of [
          "select private.arcade_punycode_decode('xn--ao-siap')",
          "select private.arcade_idn_unicode('xn--ao-siap.br')",
          "select private.arcade_has_idn('xn--ao-siap.br')",
          "select private.arcade_release_idn_field('https://a.example.com', null, '[]')",
          "select private.arcade_idn_gate('https://a.example.com', null, '[]')",
        ])
          assert.equal(
            (await refusal(tx, sql))?.slice(0, 5),
            "42501",
            `${role}: ${sql}`,
          );
      }
    });
  },
);

test(
  "while allow_idn is off a release names no internationalized host; the development URL never does",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const IDN = "https://jogo.xn--ao-siap.br/play/";
      const { owner, app } = await arcadeApp(tx);
      await act(tx, "authenticated", owner);
      await tx.query(
        "select id from public.save_arcade_listing($1, $2::jsonb)",
        [app, JSON.stringify(listingFields())],
      );
      const save = (
        over: Record<string, unknown>,
        release: string | null = null,
      ) =>
        refusalHint(tx, SAVE, [
          app,
          release,
          JSON.stringify(releaseFields(over)),
        ]);

      // Off (the default): url_denied, DETAIL idn, the input in HINT.
      assert.equal(
        await save({ entry_url: IDN }),
        "22023 url_denied idn entry_url",
      );
      assert.equal(
        await save({
          data_events_url: "https://api.xn--ao-siap.br/uloggd/events",
        }),
        "22023 url_denied idn data_events_url",
      );
      assert.equal(
        await save({
          third_parties: [
            { origin: "https://fonts.example.net", purpose: "Fonts" },
            { origin: "https://cdn.xn--ao-siap.br", purpose: "Sprites" },
          ],
        }),
        "22023 url_denied idn third_parties.1.origin",
      );
      // A look-alike is not a host at all, whatever the switch.
      assert.equal(
        await save({ entry_url: "https://xn--ulggd-kye.com/" }),
        "22023 url_invalid entry_url",
      );

      // On: saved, checked and submitted like any other.
      await arcadeSettings(tx, { allow_idn: true });
      const release = await draftRelease(tx, owner, app, { entry_url: IDN });
      await submitted(tx, owner, app, release);
      const second = await draftRelease(tx, owner, app, {
        entry_url: "https://jogo.xn--ao-siap.br/v2/",
      });
      const secondCheck = await check(tx, owner, app, second, "submit");

      // Off again: what was saved under it is neither submitted nor made
      // live, and nothing new is saved; withdrawing still works.
      await approve(tx, release);
      await act(tx, "authenticated", owner);
      const liveCheck = await check(tx, owner, app, release, "make_live");
      await arcadeSettings(tx, { allow_idn: false });
      await act(tx, "authenticated", owner);
      assert.equal(
        await refusalHint(tx, SUBMIT, [app, second, secondCheck.id]),
        "22023 url_denied idn entry_url",
      );
      assert.equal(
        await refusalHint(tx, LIVE, [app, release, liveCheck.id]),
        "22023 url_denied idn entry_url",
      );
      assert.equal(
        await save({ entry_url: "https://jogo.xn--ao-siap.br/v3/" }, second),
        "22023 url_denied idn entry_url",
      );
      assert.equal(
        await refusal(
          tx,
          "select * from public.withdraw_arcade_release($1, $2)",
          [app, second],
        ),
        null,
      );
      await arcadeSettings(tx, { allow_idn: true });
      await act(tx, "authenticated", owner);
      assert.equal(await refusal(tx, LIVE, [app, release, liveCheck.id]), null);

      // A development URL never takes one, on or off, https or loopback.
      for (const url of [
        "https://jogo.xn--ao-siap.br/",
        "http://xn--ao-siap.localhost:5173/",
      ])
        assert.equal(
          await refusalHint(tx, OVERRIDE, [app, release, url]),
          "22023 url_denied idn url",
          url,
        );
      assert.ok(
        (await setOverride(tx, owner, app, release, "http://localhost:5173/"))
          .url,
        "an ASCII one still saves",
      );
    });
  },
);
