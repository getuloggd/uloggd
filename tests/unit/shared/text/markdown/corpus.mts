/**
 * Every text the rich text work has to keep reading as it reads today
 * (docs/architecture/rich-text.md, section 2 "Tests", item 1): the inputs of
 * the renderer's, the excerpts' and the comments' tests, the showcases the
 * browser specs seed, one long showcase that uses every tag, and the mention
 * boundaries the shared grammar settled (`shared/text/markdown/mentions.ts`).
 *
 * Phase 0 renders each one and keeps the result (`corpus-render.test.mts`), so
 * moving the pipeline is proven to change nothing. The source editors read
 * the same list: typed into a field, each text is held exactly as written
 * (`rich-text-source-editor.test.mts`), and the field's reading draws the
 * characters the page draws (`source-reading-parity.test.mts`). Phase 1's
 * codec read it too, until it was removed with the WYSIWYG editor.
 *
 * Inputs only: what each test asserts about them stays in that test. Add a
 * text here whenever a test gains one, under the file it comes from.
 */

/**
 * Which writing surface a text belongs to. `review` and `showcase` are the
 * two variants of `MarkdownContent`; `comment`, `caption`, `bio` and
 * `thought` are the compact dialects `RichText` draws: the comment since
 * phase 2, and phase 3's descriptions and notes (`caption`), the profile's
 * bio and its one-line thought.
 */
export type CorpusDialect =
  "review" | "showcase" | "comment" | "caption" | "bio" | "thought";

export type CorpusEntry = {
  /** The test, seed or case the text comes from. */
  from: string;
  dialect: CorpusDialect;
  text: string;
};

const entries = (
  from: string,
  dialect: CorpusDialect,
  texts: readonly string[],
): CorpusEntry[] => texts.map((text) => ({ from, dialect, text }));

const REVIEW_MARKDOWN = entries(
  "tests/unit/features/reviews/review-markdown.test.mts",
  "review",
  [
    "**Excelente** para @alice, mas o final é ||surpreendente||.",
    "||x||",
    "Antes ||primeiro segredo\n\nsegundo segredo\n\n\n\nterceiro segredo|| depois.",
    "Antes ||Plot:\n- Aerith dies|| depois.",
    "Antes ||Intro\n> quoted secret|| depois.",
    "Antes ||Intro\n# heading secret|| depois.",
    "||linha um\nlinha dois|| e ||outro||",
    "||linha um\nlinha dois||",
    "Use `||x||` e\n\n```\n||y||\n```",
    "||Plot twist:\n```\nboss = Aerith\n```\nShe dies.||\n\nRest of the review with **bold**.",
    "||um||\n\n```\ncódigo || aqui\n```\n\n||dois|| e depois.",
    "> quote ||secret\n> more secret||",
    "> quote ||secret\n> > deeper secret||",
    "Antes ||um <div>segredo</div> oculto|| depois.",
    "Antes ||um <p>segredo</p> oculto|| depois.",
    "Antes ||<details><summary>segredo</summary>oculto</details>|| depois.",
    "Antes ||<center>segredo</center> oculto|| depois.",
    "Antes ||<table><tr><td>segredo</td></tr></table> oculto|| depois.",
    "Antes ||<ul><li>segredo</li></ul> oculto|| depois.",
    "Antes ||<h2>segredo</h2> oculto|| depois.",
    "Antes ||<textarea>segredo</textarea> oculto|| depois.",
    "Antes ||um <em>segredo\noculto</em>|| depois.",
    "Antes ||segredo </spoiler> oculto|| depois.",
    "Antes <em>já ||segredo</em> oculto|| depois.",
    "Antes *já ||segredo</em> oculto||* depois.",
    '[Antes ||segredo <a href="https://x.com">oculto</a>||](https://y.com) depois.',
    '<a href="https://y.com">Antes ||segredo [oculto](https://x.com)||</a> depois.',
    "<div>\n||segredo <p>oculto</p>||\n</div>\n\nAntes e depois.",
    'Antes ||um <strong>segredo</strong> e <img src="https://e.com/a.png" alt="oculto"> fim|| depois.',
    'Antes ||um <ruby>segredo<rt>oculto</rt></ruby> e <input type="checkbox" disabled> fim|| depois.',
    "Antes ||um <!-- nota --> segredo|| depois.",
    "<details><summary>Título</summary>Corpo</details>\n\nUm <em>dois</em> <div>três</div>",
    "Antes `código\n||segredo` oculto|| depois.",
    "Antes ||um `segredo\noculto` fim|| depois.",
    "`a\n@bruna`",
    "Antes \\`||segredo||` depois.",
    "Antes\n\n    ||segredo||\n\ndepois.",
    "Antes\n\n~~~\n||segredo||\n~~~\n\ndepois.",
    "Antes `p\n- `a ||segredo `c` oculto|| depois.",
    'Use `</spoiler>` e ||um `<spoiler group="1">` e `</spoiler>` segredo|| depois.',
    "Antes *já ||segredo* oculto|| depois.",
    "Antes **já ||segredo** oculto|| depois.",
    "Antes ~~já ||segredo~~ oculto|| depois.",
    "Antes [já ||segredo](https://x.com) oculto|| depois.",
    "Antes ||segredo *oculto|| já* depois.",
    "| a | b |\n|---|---|\n| Antes ||segredo | oculto|| depois |",
    '![cover](https://example.com/cover.jpg)\n\n<spoilerimg src="https://example.com/ending.jpg" alt="ending" />',
    '<spoilerimg src="https://example.com/a.jpg" alt="a" />\n\nTexto depois.\n\n<spoilerimg src="https://example.com/b.jpg" alt="b" /> e mais.',
    '!game(celeste)\n\n<img src="javascript:alert(1)" alt="unsafe" />\n\nhttps://youtube.com/watch?v=dQw4w9WgXcQ',
    "Final:Aerith morre",
    "hora 10:30",
    "Veja:guia[aqui]{.x}",
    "http://x",
    ":::info\nTexto do alerta\n:::",
    "::warning[Cuidado]",
    '<center>\n<dark><img src="https://example.com/dark.gif" alt="dark" /></dark>\n<light><img src="https://example.com/light.gif" alt="light" /></light>\nTexto centralizado\n</center>',
  ],
);

// The comment the renderer test reads as plain text, under the mark.
const REVIEW_MARKDOWN_COMMENTS = entries(
  "tests/unit/features/reviews/review-markdown.test.mts",
  "comment",
  ["Antes ||um <div>segredo</div> `oculto|| depois."],
);

const SPOILER_PATTERN = entries(
  "tests/unit/shared/ui/spoiler-pattern.test.mts",
  "review",
  [
    "a ||um\ndois|| b `||código||` c\n```\n||cerca||\n```\n||fim||",
    "||a\n```\n||b\n```\nc||",
    "um\n\ndois\n\n<br />\n\ntrês",
  ],
);

const REVIEW_EXCERPT = entries(
  "tests/unit/features/reviews/review-excerpt.test.mts",
  "review",
  [
    "   \n\n ",
    "![capa](https://media.test/a.png)\n\n---\n\n!game:mini(zelda)",
    "# Um clássico\n\n> O ciclo de **três dias** é _genial_.\n\n- vale a pena\n- [o guia](https://exemplo.com/guia) ajuda\n\n`código` e ~~nada~~ mais",
    "Valeu @a_really_long_name, _sério_",
    "> [!NOTE]\n> Joguei no <b>Switch</b>, veja https://exemplo.com/x e <https://exemplo.com/y>",
    "O final é ||morre todo mundo|| incrível",
    "||Começa com\no chefe|| e depois **melhora**",
    "A ||**traição**|| e ||  || o resto",
    "Use `a || b` no console",
    "Antes\n\n```\nif (a || b) {}\n```\n\ndepois ||segredo||",
    "palavra ".repeat(60).trim(),
    "Curto ||um segredo bem comprido aqui||",
    "cinco",
    "**Ótimo** jogo. O ||vilão é o pai|| me pegou.",
    "||tudo é spoiler||",
    "<spoiler>tudo</spoiler> **",
    "||um|| ||dois|| fim",
    "palavra ".repeat(60),
    "Bom jogo <spoiler>Aerith morre</spoiler> fim",
    'Bom <SPOILER group="2">Aerith</SPOILER> fim',
    "a <spoiler>b <spoiler>c</spoiler> d</spoiler> e",
    "a <spoiler>b\n\nc",
    "a <spoiler/>b",
    "a </spoiler> b",
    'a <spoilerimg src="https://x.png" alt="x" /> b',
    "Bom jogo\n:::warning ||\nAerith morre\n||\n:::",
    "Bom jogo ||Aerith morre\n:::||",
    ":::info\nDica boa\n:::",
  ],
);

// The fixed inputs of the parity test. Its seeded loop builds 400 more from
// the same pieces at run time; those are not listed here.
const REVIEW_EXCERPT_PARITY = entries(
  "tests/unit/features/reviews/review-excerpt-parity.test.mts",
  "review",
  [
    "Bom jogo <spoiler>Aerith morre</spoiler> fim",
    "Bom jogo <SPOILER>Aerith morre</SPOILER> fim",
    'Bom jogo <Spoiler group="7">Aerith morre</Spoiler> fim',
    "Bom jogo <spoiler>Aerith morre e nunca fecha",
    "Bom jogo <spoiler>Aerith morre\n\nOutro parágrafo segredo2",
    "Bom jogo <spoiler>fora <spoiler>dentro</spoiler> depois</spoiler> fim",
    "Bom jogo <spoiler/>Aerith morre",
    "Bom jogo <spoiler>Aerith **morre** [no lago](https://x.y)</spoiler> fim",
    "<spoiler>\nAerith morre\n</spoiler>",
    "Abre </spoiler> fecha <spoiler>segredo3</spoiler>",
    "- item <spoiler>segredo4</spoiler>\n- outro",
    "# Título <spoiler>segredo5</spoiler>",
    "> citação <spoiler>segredo6</spoiler>",
    "Bom jogo\n:::warning ||\nAerith morre\n||\n:::",
    "Bom jogo ||Aerith morre\n:::||",
    ":::info\n||segredo7|| e depois\n:::\nfim ||segredo8||",
    "||um\n:::\ndois|| três ||segredo9||",
    "Antes ||primeiro segredo10\n\nsegundo segredo11|| depois.",
    "Antes ||Plot:\n- Aerith dies|| depois.",
    "Antes ||Intro\n> quoted secret12|| depois.",
    "Antes ||Intro\n# heading secret13|| depois.",
    "1. um ||segredo14||\n2. dois",
    "Use `a || b` e ||segredo15|| no fim",
    "||segredo16 `código`|| fim",
    "```\n|| não é spoiler ||\n```\ndepois ||segredo17||",
    "``a || b`` ||segredo18||",
    "Isto \\|\\| não é ||segredo19||",
    "|||segredo20||| fim",
    "a | b || segredo21 || c",
    "| a | b |\n|---|---|\n| ||segredo22|| | c |",
    "[link ||segredo23|| aqui](https://x.y) fim",
    "<b>negrito ||segredo24||</b> fim",
    "<div>\n||segredo25||\n</div>",
    "texto <!-- ||oculto|| --> e ||segredo26||",
    "<details><summary>abre</summary>||segredo27||</details>",
    "Mention @ana e ||segredo28 @bia||",
    "![capa](https://x.png) ||segredo29|| !game:mini(zelda)",
    '<spoilerimg src="https://x.png" alt="segredo30" /> e ||segredo31||',
  ],
);

const COMMENT_SPOILER = entries(
  "tests/unit/features/comments/comment-spoiler.test.mts",
  "comment",
  [
    "O chefe final é o irmão dela.",
    "Spoiler: ||o chefe é @bruna|| e o resto fica.",
    "||x||",
  ],
);

const MARKDOWN_LISTS = entries(
  "tests/unit/shared/ui/markdown-lists.test.mts",
  "showcase",
  [
    "- um\n  - dois\n    - três\n      - quatro\n\n1. um\n   1. dois\n      1. três",
    "3. três\n4. quatro",
    "- ||o vilão vence||\n- o resto",
    "- [ ] fazer\n- [x] feito\n- comum",
    "- [ ] solto\n\n- [x] solto também",
    "- [ ] fazer\n- comum",
    "Texto[^1]\n\n[^1]: nota",
  ],
);

// What the browser specs give `giveShowcase` (tests/e2e/fixtures/account.ts).
const SHOWCASE_SEEDS = [
  ...entries("tests/e2e/profile-layout.spec.ts", "showcase", ["Minha vitrine"]),
  ...entries("tests/e2e/profile-showcase.spec.ts", "showcase", [
    "!game:grid-auto(e2e-game-1, e2e-game-2)",
    "Antes ||Plot:\n- Aerith dies|| depois.",
  ]),
  ...entries("tests/e2e/responsive-overflow.spec.ts", "showcase", [
    "## Vitrine\n\n!game:grid-auto(e2e-game-1, e2e-game-2, e2e-game-3, e2e-game-4, e2e-game-5, e2e-game-6)\n\n!game(e2e-game-7)",
  ]),
  ...entries("tests/e2e/visual-regression.spec.ts", "showcase", [
    "## Vitrine\n\n!game:grid(e2e-game-1, e2e-game-2, e2e-game-3)\n\n!game(e2e-game-4)",
  ]),
];

/**
 * One showcase with every tag and block a showcase can hold today, in the
 * forms people write them: headings, emphasis, links, quotes, code, the three
 * kinds of list, a table, a footnote, a rule, mentions, spoilers inline and
 * across blocks, blank-line spacers, pictures in Markdown and HTML (sized),
 * a spoiler picture, the four game embeds, YouTube links, alerts as
 * containers and leaves, details, the layout, theme, device and language
 * regions, emoji, escapes, an entity, an autolink and an HTML comment.
 */
const EVERY_TAG = [
  "# Minha vitrine",
  "",
  "<center>",
  '<dark><img src="https://example.com/banner-dark.gif" alt="Banner escuro" width="600" /></dark>',
  '<light><img src="https://example.com/banner-light.gif" alt="Banner claro" width="600" /></light>',
  "Bem-vindo ao meu perfil!",
  "</center>",
  "",
  "## Sobre mim",
  "",
  "Jogo de **tudo** um pouco, com *calma*, _sem_ ~~pressa~~ e ***força***.",
  "Fale com @ana_silva ou veja [meu site](https://example.com/sobre). 🎮✨",
  "",
  "> Uma citação com **ênfase** e `código`.",
  ">",
  "> > E outra dentro dela.",
  "",
  "### Listas",
  "",
  "- Item com ||spoiler|| dentro",
  "- Item com https://example.com/guia",
  "  - Subitem",
  "    1. Numerado",
  "    2. Outro",
  "",
  "1. Primeiro",
  "2. Segundo",
  "",
  "- [ ] Zerar Hollow Knight",
  "- [x] Platinar Celeste",
  "",
  "---",
  "",
  "| Jogo | Nota |",
  "|:-----|-----:|",
  "| Celeste | 10 |",
  "| ||Segredo|| | 9 |",
  "",
  "Uma nota de rodapé[^1].",
  "",
  "[^1]: A nota em si.",
  "",
  "```js",
  "const nota = 10; // || não é spoiler ||",
  "```",
  "",
  "||Plot:",
  "- Aerith morre",
  "> e uma citação||",
  "",
  "",
  "",
  "",
  "Quatro quebras acima viram espaço.",
  "",
  "![Capa](https://example.com/capa.png)",
  "",
  '<img src="https://example.com/foto.png" alt="Foto" width="320" height="180" />',
  "",
  '<spoilerimg src="https://example.com/final.png" alt="Final" width="400" />',
  "",
  "!game(celeste)",
  "",
  "!game:mini(hollow-knight)",
  "",
  "!game:grid(celeste, hollow-knight+, hades)",
  "",
  "!game:grid-auto(celeste, hades+)",
  "",
  "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  "",
  "[Trailer](https://youtu.be/dQw4w9WgXcQ)",
  "",
  ":::info",
  "Uma caixa de **informação**.",
  ":::",
  "",
  ":::warning",
  "Cuidado com ||spoilers|| aqui.",
  ":::",
  "",
  "::tip[Dica rápida]",
  "",
  "<details>",
  "<summary>Mais detalhes</summary>",
  "",
  "Texto escondido com *ênfase*.",
  "",
  "</details>",
  "",
  "<desktop>",
  "",
  "Só no computador.",
  "",
  "</desktop>",
  "",
  "<mobile>",
  "",
  "Só no celular.",
  "",
  "</mobile>",
  "",
  "<pt>Olá!</pt><en>Hello!</en><es>¡Hola!</es>",
  "",
  "Escape: \\*não itálico\\*, Tom &amp; Jerry, <https://example.com/autolink>.",
  "",
  "<!-- um comentário escondido -->",
].join("\n");

const LONG_SHOWCASE = entries(
  "tests/unit/shared/text/markdown/corpus.mts",
  "showcase",
  [EVERY_TAG],
);

/**
 * Where a mention starts and ends, read by one grammar since phase 0: an
 * address is not a mention (in any script: `josé@`), a name of 25 to 32
 * characters is linked whole, a name the database could not hold (too short,
 * too long, a double or a trailing underscore) is not linked, a link is
 * lower-cased, an underscore touching the name (emphasis written with `_`)
 * keeps it from being one, and an emoji right before the `@` stays whole.
 */
const MENTION_BOUNDARIES = entries(
  "tests/unit/shared/text/markdown/mentions.test.mts",
  "comment",
  [
    "Escreva para ana@example.com ou fale com @ana.",
    "Valeu @abcdefghij_klmnopqrstu_vw pela dica",
    "Valeu @player_one_with_a_long_handle_32 pela dica",
    "Grande demais: @player_one_with_a_long_handle_333",
    "Oi @Ana_Silva, tudo bem?",
    "Perfil em https://twitter.com/@ana e [aqui](https://x.com/@ana).",
    "@ab é curto e @abc não é",
    "@ana__bob e @ana_ não são nomes",
    "x.@ana, (@ana) e @ana's",
    "`@ana` em código fica código",
    "_obrigado @ana_",
    "__@ana__",
    "josé@example.com",
    "😀@ana",
    // A variation selector or a keycap ends the emoji, not a word.
    "\u2764\ufe0f@ana",
    "1\ufe0f\u20e3@ana",
  ],
);

/**
 * What phase 1's codec could not open or edit at its first review
 * (docs/architecture/rich-text.md, section 2), kept in the corpus after the
 * codec was removed, as edges every reading of a text must take: pieces
 * that draw nothing (a pair of bars around nothing, a line of no-break or
 * em spaces at either end, an HTML comment, declaration, processing
 * instruction or CDATA left open) and a byte order mark that opens the
 * text, which micromark drops.
 */
const CODEC_EDGES = [
  ...entries("tests/unit/shared/text/markdown/corpus.mts", "review", [
    "|| ||",
    "||\n||",
    "\u00a0\n\na",
    "a\n\n\u00a0",
    "\u2003\n\na",
    "a\n\n\u2003",
    "<!--",
    "<!DOCTYPE html>",
    "<?php x",
    "<![CDATA[x",
    "\ufeffab\n\ncd",
    "\ufeffa",
    "\ufeff\ufeffa",
    "\ufeffum\n\ndois\n\ntrês.",
    "\ufeff\n\n\n# Título\n\n- um\n- dois",
  ]),
  ...entries("tests/unit/shared/text/markdown/corpus.mts", "comment", [
    "|| ||",
    "||\n||",
    "\ufeffa\n\n\nb",
    "\ufeff`<b>` e <i>",
  ]),
];

// What the browser specs write or seed as a description, a bio or a
// thought (phase 3's fields).
const PHASE_3_SEEDS = [
  ...entries("tests/e2e/gallery-upload.spec.ts", "caption", [
    "Um shot do e2e",
    "Um clip do e2e",
  ]),
  ...entries("tests/e2e/control-feedback.spec.ts", "bio", [
    "A short bio",
    Array.from({ length: 12 }, (_, i) => `Line ${i + 1}`).join("\n"),
    "Short again",
  ]),
  ...entries("tests/e2e/profile-layout.spec.ts", "bio", ["Uma bio"]),
  ...entries("tests/e2e/responsive-overflow.spec.ts", "bio", [
    "Uma bio longa o bastante para quebrar em várias linhas no celular, com um link https://uloggd.com/um/endereco/bem/comprido/que/nao/quebra/sozinho e mais texto depois.",
  ]),
  ...entries("tests/e2e/visual-regression.spec.ts", "bio", [
    "Uma bio estável para as fotos de comparação.",
  ]),
  ...entries("tests/e2e/api-v1.spec.ts", "bio", ["written by a key"]),
  ...entries("tests/e2e/profile-thought.spec.ts", "thought", [
    "Zerando a série inteira antes do lançamento novo, sem pressa, e anotando todos os finais e segredos.",
  ]),
  ...entries("tests/e2e/rich-text-editor.spec.ts", "thought", [
    "linha um linha dois",
    `**oi** ${"b".repeat(93)}`,
    "jogando agora",
  ]),
];

/**
 * One text per phase 3 dialect with what it reads and what it leaves as
 * text, in the forms people write them. A caption reads the comment's
 * constructs but spoilers, so `||` stays text; a bio reads bold, italic and
 * mentions over lines and blank lines, so a list, code and a fence stay
 * text; a thought is the bio on one line. Each also holds what no compact
 * dialect reads (a heading's `#`, a quote, a link, HTML, an entity, an
 * escape), emoji, and a mention's edges.
 */
const PHASE_3_DIALECTS = [
  ...entries("tests/unit/shared/text/markdown/corpus.mts", "caption", [
    [
      "Chefe final do **modo difícil**, _sem_ dano e *sem* invocações 💀 com @ana_silva.",
      "",
      "- `tentativa` 12",
      "- última, com https://example.com/guia",
      "",
      "1. Fase um",
      "2. Fase dois",
      "",
      "```js",
      "const fim = true; // || não é spoiler ||",
      "```",
      "",
      "||isto fica texto|| e # nem título, > nem citação, [nem link](https://x.com).",
      "",
      "",
      "",
      "Três linhas em branco acima. Tom &amp; Jerry, \\*sem itálico\\*, <b>sem HTML</b>, ana@example.com.",
    ].join("\n"),
    "Nota do item: o **melhor** da lista, jogado em 2024 🎮",
  ]),
  ...entries("tests/unit/shared/text/markdown/corpus.mts", "bio", [
    [
      "Jogo de **tudo** um pouco, com *calma* e _sem pressa_. 🎮✨",
      "Fale com @ana_silva ou @Bruno_99, não com joao@example.com.",
      "",
      "- lista fica texto",
      "1. numerada também",
      "`código também`",
      "",
      "```",
      "e a cerca",
      "```",
      "",
      "",
      "",
      "Três linhas em branco acima. # nem título, > nem citação, ||nem spoiler||, [nem link](https://x.com), <i>nem HTML</i>, &amp;.",
    ].join("\n"),
  ]),
  ...entries("tests/unit/shared/text/markdown/corpus.mts", "thought", [
    "Zerando **Celeste** de _novo_ com @ana 🍓 - sem `código`, ||spoiler|| ou [link](https://x.com)",
    "1. não é lista, # nem título",
  ]),
];

/** The corpus, in the order above. A text listed twice is kept once. */
export const RICH_TEXT_CORPUS: readonly CorpusEntry[] = [
  ...REVIEW_MARKDOWN,
  ...REVIEW_MARKDOWN_COMMENTS,
  ...SPOILER_PATTERN,
  ...REVIEW_EXCERPT,
  ...REVIEW_EXCERPT_PARITY,
  ...COMMENT_SPOILER,
  ...MARKDOWN_LISTS,
  ...SHOWCASE_SEEDS,
  ...LONG_SHOWCASE,
  ...MENTION_BOUNDARIES,
  ...CODEC_EDGES,
  ...PHASE_3_SEEDS,
  ...PHASE_3_DIALECTS,
].filter(
  (entry, index, all) =>
    all.findIndex(
      (other) => other.text === entry.text && other.dialect === entry.dialect,
    ) === index,
);
