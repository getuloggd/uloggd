import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { RATE_CEILINGS } from "@/server/api/api-rate-policy";
import {
  CATALOG_MAX_PAGE,
  CATALOG_PAGE_SIZE,
  CATALOG_SORTS,
} from "@/features/catalog/catalog-policy";
import { catalogFilterParameters } from "@/features/catalog/catalog-filter-definitions";
import {
  CONTACT_BODY_MAX_BYTES,
  CONTACT_EMAIL_MAX,
  CONTACT_MESSAGE_MAX,
  CONTACT_MESSAGE_MIN,
  CONTACT_NAME_MAX,
} from "@/features/contact/contact-message";
import { COMMENT_MAX_CHARACTERS } from "@/features/comments/comments";
import { dialectLimit } from "@/shared/text/markdown/dialects";

/** Order is [pt-BR, en, es], the same as everywhere else here. */
export type Text = readonly [string, string, string];

export function say(lang: UiLang, text: Text) {
  return tri(lang, text[0], text[1], text[2]);
}

export type Param = {
  name: string;
  type: string;
  required?: boolean;
  note: Text;
};

export type Endpoint = {
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  path: string;
  scope: string | null;
  bucket: "read" | "write" | "catalog";
  summary: Text;
  query?: Param[];
  body?: Param[];
  example?: string;
};

export type Resource = {
  slug: string;
  title: Text;
  blurb: Text;
  endpoints: Endpoint[];
};

const VISIBILITY: Text = [
  "PUBLIC, FOLLOWERS ou PRIVATE.",
  "PUBLIC, FOLLOWERS or PRIVATE.",
  "PUBLIC, FOLLOWERS o PRIVATE.",
];

const GAME_ID: Text = [
  "O id do jogo no catálogo.",
  "The game's catalog id.",
  "El id del juego en el catálogo.",
];

const GAME_SLUG: Text = [
  "O slug do jogo.",
  "The game's slug.",
  "El slug del juego.",
];

const PAGE_1000: Text = ["De 1 a 1000.", "1 to 1000.", "De 1 a 1000."];

const upTo = (n: number): Text => [
  `Até ${n} caracteres.`,
  `Up to ${n} characters.`,
  `Hasta ${n} caracteres.`,
];

const QUICK_FLAG: Text = [
  "Marcador rápido.",
  "Quick flag.",
  "Marcador rápido.",
];

const PLAYING_FLAG: Text = [
  "Se você está jogando agora. É independente do status: um replay de um jogo já zerado é as duas coisas ao mesmo tempo.",
  "Whether you are playing it right now. Independent of the status: a replay of a finished game is both at once.",
  "Si lo estás jugando ahora. Es independiente del estado: una repetición de un juego terminado es ambas cosas a la vez.",
];

const DATE: Text = ["AAAA-MM-DD.", "YYYY-MM-DD.", "AAAA-MM-DD."];

const SWITCH: Text = [
  "Verdadeiro para receber, falso para não.",
  "True to be told, false not to be.",
  "Verdadero para recibir, falso para no.",
];

/** One sentence per language, from several. */
const join = (...parts: Text[]): Text => [
  parts.map((part) => part[0]).join(" "),
  parts.map((part) => part[1]).join(" "),
  parts.map((part) => part[2]).join(" "),
];

// A session is not dated before its game came out (docs/architecture/
// playthroughs.md). Said on every route that dates one, naming the field the
// refusal names there, because a reader lands on one.
const beforeRelease = (field: Text): Text => [
  `Uma sessão não pode ser datada antes de o jogo sair: o primeiro dia aceito é a véspera do dia do lançamento em UTC, um dia de folga para os fusos a leste de UTC. Um dia anterior responde 400 invalid_request com reason before_release, field ${field[0]} e release_date, o dia do lançamento em UTC como AAAA-MM-DD. Quando o catálogo não sabe quando o jogo saiu, nada é recusado.`,
  `A session cannot be dated before its game came out: the first day accepted is the day before the release's UTC day, one day of grace for the time zones east of UTC. An earlier day answers 400 invalid_request with reason before_release, field ${field[1]} and release_date, the release's UTC day as YYYY-MM-DD. When the catalog does not know when the game came out, nothing is refused.`,
  `Una sesión no puede tener fecha anterior a la salida del juego: el primer día aceptado es la víspera del día del lanzamiento en UTC, un día de margen para los husos al este de UTC. Un día anterior responde 400 invalid_request con reason before_release, field ${field[2]} y release_date, el día del lanzamiento en UTC como AAAA-MM-DD. Cuando el catálogo no sabe cuándo salió el juego, no se rechaza nada.`,
];

const SESSION_DATE_FIELDS: Text = [
  "played_on ou ended_on",
  "played_on or ended_on",
  "played_on o ended_on",
];

// One column holds every journal note, whether written on the entry or when a
// play session is closed, so one sentence states its limit everywhere. A note
// is drawn as a review's text is (the note dialect of
// docs/architecture/rich-text.md), and the routes count it in UTF-16 units as
// sent, which never lets through what the column's code points refuse.
const JOURNAL_NOTE_MAX = dialectLimit("note", "entry");
const JOURNAL_NOTE: Text = [
  `Markdown, mostrado como o texto de uma avaliação (GitHub Flavored Markdown, com ||spoilers|| e @menções). Até ${JOURNAL_NOTE_MAX} unidades UTF-16 como enviado, em que um emoji conta dois; acima disso, 400 invalid_request.`,
  `Markdown, drawn as a review's text is (GitHub Flavored Markdown, with ||spoilers|| and @mentions). Up to ${JOURNAL_NOTE_MAX} UTF-16 units as sent, where an emoji counts two; over that, 400 invalid_request.`,
  `Markdown, mostrado como el texto de una reseña (GitHub Flavored Markdown, con ||spoilers|| y @menciones). Hasta ${JOURNAL_NOTE_MAX} unidades UTF-16 tal como se envía, en que un emoji cuenta dos; por encima, 400 invalid_request.`,
];

// What phase 3 of docs/architecture/rich-text.md made Markdown, said on each
// field that takes it, because a reader lands on one: a caption (a shot's or
// a clip's description, a list's description and an item's note, an award's
// rules and a category's description, a review aspect's note), the bio and
// the thought. No stored text was rewritten; how it is read changed. Each
// limit is the field's in `DIALECTS`, as the database counts it, and the
// routes count it the same way
// (tests/unit/features/docs/rich-text-fields-reference.test.mts).
// Strikethrough joined these and the comment on 2026-10-24 (owner decision),
// read with two tildes only, so the docs also say what a single one does:
// GitHub Flavored Markdown, as a client may draw it, strikes `~x~` too, and
// these fields show it as written.
const CAPTION_MARKDOWN: Text = [
  "Markdown, só com o que uma legenda tem: negrito, itálico, ~~riscado~~ (dois tis de cada lado; um só fica como texto), código em linha, blocos de código delimitados, listas com marcadores e numeradas e @menções. Todo o resto, ||spoilers|| e HTML incluídos, aparece como texto literal.",
  "Markdown, limited to what a caption has: bold, italic, ~~strikethrough~~ (two tildes on each side; a single one stays text), inline code, fenced code blocks, bullet and numbered lists, and @mentions. Everything else, ||spoilers|| and HTML included, is shown as literal text.",
  "Markdown, solo con lo que tiene una leyenda: negrita, cursiva, ~~tachado~~ (dos virgulillas a cada lado; una sola queda como texto), código en línea, bloques de código delimitados, listas con viñetas y numeradas, y @menciones. Todo lo demás, ||spoilers|| y HTML incluidos, se muestra como texto literal.",
];

const BIO_MARKDOWN: Text = [
  "Markdown, só com o que uma bio tem: negrito, itálico, ~~riscado~~ (dois tis de cada lado; um só fica como texto) e @menções. Todo o resto, HTML incluído, aparece como texto literal.",
  "Markdown, limited to what a bio has: bold, italic, ~~strikethrough~~ (two tildes on each side; a single one stays text) and @mentions. Everything else, HTML included, is shown as literal text.",
  "Markdown, solo con lo que tiene una bio: negrita, cursiva, ~~tachado~~ (dos virgulillas a cada lado; una sola queda como texto) y @menciones. Todo lo demás, HTML incluido, se muestra como texto literal.",
];

const THOUGHT_MARKDOWN: Text = [
  "Markdown, só com o que um pensamento tem: negrito, itálico, ~~riscado~~ (dois tis de cada lado; um só fica como texto) e @menções, numa linha só: uma quebra de linha é recusada. Todo o resto, HTML incluído, aparece como texto literal.",
  "Markdown, limited to what a thought has: bold, italic, ~~strikethrough~~ (two tildes on each side; a single one stays text) and @mentions, on one line: a line break is refused. Everything else, HTML included, is shown as literal text.",
  "Markdown, solo con lo que tiene un pensamiento: negrita, cursiva, ~~tachado~~ (dos virgulillas a cada lado; una sola queda como texto) y @menciones, en una sola línea: un salto de línea se rechaza. Todo lo demás, HTML incluido, se muestra como texto literal.",
];

/** A limit in code points without the whitespace around, as stored. */
const trimmedUpTo = (max: number | null): Text => [
  `Até ${max} caracteres, contados como pontos de código depois de tirados os espaços e quebras de linha das pontas, e guardado assim aparado; acima disso, 400 invalid_request.`,
  `Up to ${max} characters, counted as code points once the spaces and line breaks at either end are trimmed, and stored trimmed that way; over that, 400 invalid_request.`,
  `Hasta ${max} caracteres, contados como puntos de código después de quitar los espacios y saltos de línea de los extremos, y se guarda así recortado; por encima, 400 invalid_request.`,
];

/** The profile route's count, which says nothing about how it stores. */
const profileUpTo = (max: number | null): Text => [
  `Até ${max} caracteres, contados como pontos de código depois de tirados os espaços e quebras de linha das pontas; acima disso, 400 invalid_request.`,
  `Up to ${max} characters, counted as code points once the spaces and line breaks at either end are trimmed; over that, 400 invalid_request.`,
  `Hasta ${max} caracteres, contados como puntos de código después de quitar los espacios y saltos de línea de los extremos; por encima, 400 invalid_request.`,
];

/** A caption field: what it holds and its own limit. */
const caption = (field: string) =>
  join(CAPTION_MARKDOWN, trimmedUpTo(dialectLimit("caption", field)));

// The plain words beside a rich field, for what a client draws without
// Markdown (docs/architecture/rich-text.md, section 6). Said on each read
// that answers one.
const DESCRIPTION_TEXT: Text = [
  "description é Markdown, só com o que uma legenda tem (veja POST /api/v1/screenshots), e description_text são as palavras dela como texto simples, para um texto alternativo ou um rótulo, ou null quando não sobra nenhuma.",
  "description is Markdown, limited to what a caption has (see POST /api/v1/screenshots), and description_text is its words as plain text, for an alt text or a label, or null when none are left.",
  "description es Markdown, solo con lo que tiene una leyenda (ver POST /api/v1/screenshots), y description_text son sus palabras como texto plano, para un texto alternativo o una etiqueta, o null cuando no queda ninguna.",
];

const CONTENT_TEXT: Text = [
  "Um shot ou clip traz também contentText, a sua descrição (content, Markdown só com o que uma legenda tem) como texto simples, para um texto alternativo, ou null quando não sobra nenhuma palavra.",
  "A shot or clip also carries contentText, its description (content, Markdown limited to what a caption has) as plain text, for an alt text, or null when no words are left.",
  "Un shot o clip trae también contentText, su descripción (content, Markdown solo con lo que tiene una leyenda) como texto plano, para un texto alternativo, o null cuando no queda ninguna palabra.",
];

const BIO_TEXT: Text = [
  "bio é Markdown, só com o que uma bio tem (veja PATCH /api/v1/profile), e bio_text são as palavras dela como texto simples, para um cartão que é um link inteiro, onde o link de uma @menção não cabe, ou null quando não sobra nenhuma.",
  "bio is Markdown, limited to what a bio has (see PATCH /api/v1/profile), and bio_text is its words as plain text, for a card that is a link as a whole, where a @mention's own link cannot go, or null when none are left.",
  "bio es Markdown, solo con lo que tiene una bio (ver PATCH /api/v1/profile), y bio_text son sus palabras como texto plano, para una tarjeta que es un enlace entero, donde el enlace de una @mención no cabe, o null cuando no queda ninguna.",
];

const AWARD_RULES_MAX = dialectLimit("caption", "awardRules");
const AWARD_CATEGORY_MAX = dialectLimit("caption", "awardCategory");
const AWARD_TEXTS: Text = join(
  [
    "rules e a description de cada categoria são",
    "rules and each category's description are",
    "rules y la description de cada categoría son",
  ],
  CAPTION_MARKDOWN,
  [
    `rules vai até ${AWARD_RULES_MAX} caracteres e a description de uma categoria até ${AWARD_CATEGORY_MAX}, contados como pontos de código depois de tirados os espaços e quebras de linha das pontas, e guardados assim aparados; acima disso, 400 invalid_request.`,
    `rules holds up to ${AWARD_RULES_MAX} characters and a category's description up to ${AWARD_CATEGORY_MAX}, counted as code points once the spaces and line breaks at either end are trimmed, and stored trimmed that way; over that, 400 invalid_request.`,
    `rules llega hasta ${AWARD_RULES_MAX} caracteres y la description de una categoría hasta ${AWARD_CATEGORY_MAX}, contados como puntos de código después de quitar los espacios y saltos de línea de los extremos, y se guardan así recortados; por encima, 400 invalid_request.`,
  ],
);

// A comment's body is Markdown in the comment dialect since phase 2 of
// docs/architecture/rich-text.md: the stored text did not change, how it is
// read did. Said wherever a body is answered or sent, because a reader lands
// on one of them.
const COMMENT_MARKDOWN: Text = [
  "body é Markdown, só com o que um comentário tem: negrito, itálico, ~~riscado~~ (dois tis de cada lado; um só fica como texto), código em linha, blocos de código delimitados, listas com marcadores e numeradas, ||spoilers||, que cobrem só o trecho entre as barras, e @menções. Todo o resto, HTML incluído, aparece como texto literal. Mostre-o da mesma forma, ou como texto simples.",
  "body is Markdown, limited to what a comment has: bold, italic, ~~strikethrough~~ (two tildes on each side; a single one stays text), inline code, fenced code blocks, bullet and numbered lists, ||spoilers||, which cover only the words between the bars, and @mentions. Everything else, HTML included, is shown as literal text. Draw it the same way, or show it as plain text.",
  "body es Markdown, solo con lo que tiene un comentario: negrita, cursiva, ~~tachado~~ (dos virgulillas a cada lado; una sola queda como texto), código en línea, bloques de código delimitados, listas con viñetas y numeradas, ||spoilers||, que cubren solo el tramo entre las barras, y @menciones. Todo lo demás, HTML incluido, se muestra como texto literal. Muéstralo de la misma forma, o como texto plano.",
];

// The routes read at most 2000 UTF-16 units and leave the rest to
// normalize_comment_body, which keeps 1 to COMMENT_MAX_CHARACTERS code points
// after trimming (tests/unit/features/comments/comment-limit.test.mts).
const COMMENT_BODY: Text = [
  `Markdown, só com o que um comentário tem (veja o GET). De 1 a ${COMMENT_MAX_CHARACTERS} caracteres, contados como pontos de código depois de tirados os espaços, tabulações e quebras de linha das pontas, e sem caracteres de controle além da tabulação e da quebra de linha; fora disso, a resposta é 400 invalid_request, como também para mais de 2000 unidades UTF-16 enviadas. Guarda-se o texto assim aparado, com as quebras de linha como \\n.`,
  `Markdown, limited to what a comment has (see the GET). 1 to ${COMMENT_MAX_CHARACTERS} characters, counted as code points once the spaces, tabs and line breaks at either end are trimmed, with no control characters other than tab and line break; anything else answers 400 invalid_request, as do more than 2000 UTF-16 units sent. The text is stored trimmed that way, with its line breaks as \\n.`,
  `Markdown, solo con lo que tiene un comentario (ver el GET). De 1 a ${COMMENT_MAX_CHARACTERS} caracteres, contados como puntos de código después de quitar los espacios, tabulaciones y saltos de línea de los extremos, y sin caracteres de control aparte de la tabulación y el salto de línea; fuera de eso, la respuesta es 400 invalid_request, como también para más de 2000 unidades UTF-16 enviadas. Se guarda el texto así recortado, con los saltos de línea como \\n.`,
];

// A comment may carry one GIF from KLIPY since migration 0140, and may then
// be the GIF alone (the owner's decision of 2026-10-25). Said wherever a
// comment is answered, because the empty body it allows used to mean
// "removed".
const COMMENT_GIF: Text = [
  "gif é o GIF da resposta, do KLIPY, ou null: um objeto com provider (sempre klipy), slug, title, width e height em pixels, e três endereços, mp4, webp e poster, sempre https em static.klipy.com, static1.klipy.com ou static2.klipy.com. Mostre a mídia direto desses endereços, como vieram. Uma resposta tem no máximo um, e uma removida nunca tem. Uma resposta pode ser só o GIF, e então body vem vazio: antes dos GIFs, body vazio queria dizer resposta removida, e agora quem diz isso é deleted_at.",
  "gif is the reply's GIF, from KLIPY, or null: an object with provider (always klipy), slug, title, width and height in pixels, and three addresses, mp4, webp and poster, always https on static.klipy.com, static1.klipy.com or static2.klipy.com. Show the media straight from those addresses, as they came. A reply has at most one, and a removed reply never has one. A reply may be the GIF alone, and its body is then empty: before GIFs, an empty body meant a removed reply, and deleted_at is now what says so.",
  "gif es el GIF de la respuesta, de KLIPY, o null: un objeto con provider (siempre klipy), slug, title, width y height en píxeles, y tres direcciones, mp4, webp y poster, siempre https en static.klipy.com, static1.klipy.com o static2.klipy.com. Muestra el contenido directo desde esas direcciones, tal como llegaron. Una respuesta tiene como máximo uno, y una eliminada nunca tiene. Una respuesta puede ser solo el GIF, y entonces body viene vacío: antes de los GIF, body vacío quería decir respuesta eliminada, y ahora lo dice deleted_at.",
];

const COMMENT_GIF_SHAPE: Text = [
  "Um GIF do KLIPY, no formato em que o GET o devolve e nenhum outro: exatamente provider (klipy), slug (letras, dígitos, _ e -, até 100), title (até 200 caracteres), width e height (inteiros de 1 a 4096) e mp4, webp e poster, cada um uma URL https em static.klipy.com, static1.klipy.com ou static2.klipy.com, com até 500 caracteres depois do host; nem title nem as URLs podem ter caracteres de controle. Qualquer outra coisa, uma chave a mais ou a menos incluída, é 400 invalid_request.",
  "A GIF from KLIPY, in the shape the GET answers it and no other: exactly provider (klipy), slug (letters, digits, _ and -, up to 100), title (up to 200 characters), width and height (whole numbers from 1 to 4096) and mp4, webp and poster, each an https URL on static.klipy.com, static1.klipy.com or static2.klipy.com, with up to 500 characters after the host; neither title nor the URLs may hold control characters. Anything else, a key more or a key less included, is 400 invalid_request.",
  "Un GIF de KLIPY, en el formato en que el GET lo devuelve y ningún otro: exactamente provider (klipy), slug (letras, dígitos, _ y -, hasta 100), title (hasta 200 caracteres), width y height (enteros de 1 a 4096) y mp4, webp y poster, cada uno una URL https en static.klipy.com, static1.klipy.com o static2.klipy.com, con hasta 500 caracteres después del host; ni title ni las URL pueden tener caracteres de control. Cualquier otra cosa, una clave de más o de menos incluida, es 400 invalid_request.",
];

// What a list is since migration 0142, said on each read that answers one,
// because a reader lands on one of them (docs/architecture/public-api.md,
// "Lists, pyramids and bingo cards"). A new kind is an additive change
// (content/docs/(start)/versioning*.mdx): a client draws the kinds it knows.
const LIST_KIND: Text = [
  "kind é COLLECTION, TIERLIST ou BINGO, e nunca muda depois que a lista existe; trate um kind que você não conhece como uma lista que não sabe desenhar. tier_shape é ROWS, ou PYRAMID numa TIERLIST em pirâmide: cinco faixas, a k-ésima de cima com no máximo k jogos.",
  "kind is COLLECTION, TIERLIST or BINGO, and never changes once the list exists; treat a kind you do not know as a list you cannot draw. tier_shape is ROWS, or PYRAMID on a TIERLIST laid out as a pyramid: five rows, the k-th from the top holding at most k games.",
  "kind es COLLECTION, TIERLIST o BINGO, y nunca cambia una vez que la lista existe; trata un kind que no conoces como una lista que no sabes dibujar. tier_shape es ROWS, o PYRAMID en una TIERLIST en pirámide: cinco filas, la k-ésima desde arriba con como máximo k juegos.",
];

const BINGO_CELLS: Text = [
  "Uma cartela de bingo tem 25 casas, de 0 a 24, lidas linha por linha; a do meio, 12, é LIVRE: nunca recebe jogo e está sempre marcada. Por isso uma cartela tem no máximo 24 jogos.",
  "A bingo card has 25 cells, 0 to 24, read row by row; the centre one, 12, is FREE: it never holds a game and is always marked. So a card holds at most 24 games.",
  "Un cartón de bingo tiene 25 casillas, de 0 a 24, leídas fila por fila; la del centro, 12, es LIBRE: nunca recibe juego y siempre está marcada. Por eso un cartón tiene como máximo 24 juegos.",
];

const LIST_PREVIEW_SHAPES: Text = [
  "Cada prévia traz kind (COLLECTION, TIERLIST ou BINGO) e tierShape (ROWS, ou PYRAMID numa pirâmide). Numa tierlist, tierRows são as faixas em miniatura: em faixas, as que têm jogos, até quatro; numa pirâmide, as cinco, vazias incluídas, a k-ésima com no máximo k capas. Numa cartela de bingo, bingoCells são as 25 casas em ordem, cada uma com a capa do jogo (url, fallbackUrl, name) ou null quando vazia; a 12, LIVRE, é sempre null.",
  "Each preview carries kind (COLLECTION, TIERLIST or BINGO) and tierShape (ROWS, or PYRAMID on a pyramid). On a tier list, tierRows are the miniature rows: on rows, the ones holding games, up to four; on a pyramid, all five, empty ones included, the k-th with at most k covers. On a bingo card, bingoCells are the 25 cells in order, each its game's cover (url, fallbackUrl, name) or null when empty; 12, the FREE centre, is always null.",
  "Cada vista previa trae kind (COLLECTION, TIERLIST o BINGO) y tierShape (ROWS, o PYRAMID en una pirámide). En una tierlist, tierRows son las filas en miniatura: en filas, las que tienen juegos, hasta cuatro; en una pirámide, las cinco, vacías incluidas, la k-ésima con como máximo k portadas. En un cartón de bingo, bingoCells son las 25 casillas en orden, cada una con la portada del juego (url, fallbackUrl, name) o null cuando está vacía; la 12, LIBRE, siempre es null.",
];

export const RESOURCES: Resource[] = [
  {
    slug: "awards",
    title: ["Premiações", "Awards", "Premios"],
    blurb: [
      "Edições personalizadas com regras, indicados e vencedores. A elegibilidade acompanha a lista base atual.",
      "Custom editions with rules, nominees and winners. Eligibility follows the current source list.",
      "Ediciones personalizadas con reglas, nominados y ganadores. La elegibilidad sigue la lista base actual.",
    ],
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/awards",
        scope: "lists.read",
        bucket: "read",
        summary: [
          "24 edições visíveis por página. view=mine ou community; username filtra o autor; page=1..1000. Rascunhos aparecem somente ao dono. Com username, totals traz os números dessa pessoa que você pode ler: total, published, public (publicadas e públicas), drafts (só os seus) e categories (nas publicadas).",
          "24 visible editions per page. view=mine or community; username filters the author; page=1..1000. Drafts are owner-only. With username, totals holds that person's numbers you can read: total, published, public (published and public), drafts (your own only) and categories (in published editions).",
          "24 ediciones visibles por página. view=mine o community; username filtra el autor; page=1..1000. Borradores solo para el dueño. Con username, totals trae los números de esa persona que puedes leer: total, published, public (publicadas y públicas), drafts (solo los tuyos) y categories (en las publicadas).",
        ],
      },
      {
        method: "POST",
        path: "/api/v1/awards",
        scope: "lists.write",
        bucket: "write",
        summary: join(
          [
            `Cria uma edição. name (1..100), year (1970..9999), mode (PERSONAL/PREDICTIONS), rules (até ${AWARD_RULES_MAX}), source (CATALOG/LIST/PLAYED_YEAR), source_list_id (UUID da sua lista se LIST), visibility, status (DRAFT/PUBLISHED), categories (1..30). Cada categoria: id UUID, name, description (até ${AWARD_CATEGORY_MAX}), max_nominees (1..20), nominees (IDs únicos), winner (ID indicado ou null). Publicar exige ao menos um indicado por categoria.`,
            `Creates an edition. name (1..100), year (1970..9999), mode (PERSONAL/PREDICTIONS), rules (up to ${AWARD_RULES_MAX}), source (CATALOG/LIST/PLAYED_YEAR), source_list_id (owned list UUID for LIST), visibility, status (DRAFT/PUBLISHED), categories (1..30). Each category: UUID id, name, description (up to ${AWARD_CATEGORY_MAX}), max_nominees (1..20), nominees (unique IDs), winner (nominated ID or null). Publishing requires a nominee per category.`,
            `Crea una edición. name (1..100), year (1970..9999), mode (PERSONAL/PREDICTIONS), rules (hasta ${AWARD_RULES_MAX}), source (CATALOG/LIST/PLAYED_YEAR), source_list_id (UUID de tu lista si LIST), visibility, status (DRAFT/PUBLISHED), categories (1..30). Cada categoría: id UUID, name, description (hasta ${AWARD_CATEGORY_MAX}), max_nominees (1..20), nominees (IDs únicos), winner (ID nominado o null). Publicar exige un nominado por categoría.`,
          ],
          AWARD_TEXTS,
        ),
      },
      {
        method: "GET",
        path: "/api/v1/awards/{id}",
        scope: "lists.read",
        bucket: "read",
        summary: [
          "Edição visível com jogos e categorias filtrados pela elegibilidade atual. invalid_ids é exclusivo do dono. Aceita UUID ou public_id. standing (o nível do autor: level, xp e de onde ele veio) está descontinuado: o uloggd não mostra mais níveis desde 21 de outubro de 2026, e o campo continua só por compatibilidade até sair na v2.",
          "Visible edition with games and categories filtered by current eligibility. invalid_ids is owner-only. Accepts UUID or public_id. standing (the author's level: level, xp and where it came from) is deprecated: uloggd has not shown levels since 21 October 2026, and the field remains only for compatibility until it is removed in v2.",
          "Edición visible con juegos y categorías filtrados por la elegibilidad actual. invalid_ids solo para el dueño. Acepta UUID o public_id. standing (el nivel del autor: level, xp y de dónde vino) está obsoleto: uloggd ya no muestra niveles desde el 21 de octubre de 2026, y el campo sigue solo por compatibilidad hasta salir en la v2.",
        ],
      },
      {
        method: "PATCH",
        path: "/api/v1/awards/{id}",
        scope: "lists.write",
        bucket: "write",
        summary: [
          "Substitui o documento inteiro usando os campos de POST e version da última leitura. Conflito de versão retorna 409; jogos fora da base são recusados.",
          "Replaces the complete document using POST fields and version from the last read. Version conflicts return 409; games outside the eligible pool are refused.",
          "Reemplaza el documento completo con los campos de POST y version de la última lectura. Conflictos devuelven 409; juegos fuera de la base son rechazados.",
        ],
      },
      {
        method: "DELETE",
        path: "/api/v1/awards/{id}",
        scope: "lists.write",
        bucket: "write",
        summary: [
          "Exclui uma edição do próprio usuário.",
          "Deletes an edition owned by the caller.",
          "Elimina una edición del usuario actual.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/awards/{id}/eligible",
        scope: "lists.read",
        bucket: "read",
        summary: [
          "Somente o dono: 48 jogos elegíveis por página, q busca pelo slug, page=1..1000. CATALOG sugere a biblioteca; a busca geral usa a API de catálogo.",
          "Owner-only: 48 eligible games per page, q searches by slug, page=1..1000. CATALOG suggests library games; general search uses the catalogue API.",
          "Solo el dueño: 48 juegos elegibles por página, q busca por slug, page=1..1000. CATALOG sugiere la biblioteca; la búsqueda general usa la API de catálogo.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/awards/sources",
        scope: "lists.read",
        bucket: "read",
        summary: [
          "Listas do próprio usuário para selecionar a base. 48 por página; q busca pelo nome e page=1..1000.",
          "The caller's lists for choosing a source. 48 per page; q searches names and page=1..1000.",
          "Listas del usuario actual para elegir la base. 48 por página; q busca nombres y page=1..1000.",
        ],
      },
    ],
  },
  {
    slug: "identity",
    title: ["Identidade", "Identity", "Identidad"],
    blurb: [
      "O que uma chave é e a quem pertence. Responder isso não exige escopo nenhum, então uma integração sempre consegue descobrir o que está segurando.",
      "What a key is and who it belongs to. Answering this needs no scope, so an integration can always find out what it is holding.",
      "Qué es una llave y a quién pertenece. Responder esto no exige ningún permiso, así que una integración siempre puede averiguar qué tiene en la mano.",
    ],
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/me",
        scope: null,
        bucket: "read",
        summary: [
          "O id e os escopos da própria chave, e a conta por quem ela age. key vem null quando quem chama é uma sessão do site, e não uma chave.",
          "The key's own id and scopes, and the account it acts as. key is null when the caller is a signed-in session on the website rather than a key.",
          "El id y los permisos de la propia llave, y la cuenta por la que actúa. key viene null cuando quien llama es una sesión del sitio y no una llave.",
        ],
        example: `{
  "key": { "id": "...", "scopes": ["catalog.read", "library.read"] },
  "owner": {
    "id": "...",
    "username": "ada",
    "display_name": "Ada",
    "created_at": "2026-01-04T12:00:00.000Z"
  }
}`,
      },
    ],
  },
  {
    slug: "catalog",
    title: ["Catálogo", "Catalog", "Catálogo"],
    blurb: [
      "Jogos, do mesmo catálogo que o site lê. É o único escopo que não toca o dado de ninguém, e funciona numa chave que não tem mais nada.",
      "Games, from the same catalog the site reads. This is the only scope that touches nobody's data, and it works on a key that holds nothing else.",
      "Juegos, del mismo catálogo que lee el sitio. Es el único permiso que no toca los datos de nadie, y funciona en una llave que no tiene nada más.",
    ],
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/games/{slug}/activity",
        scope: "profile.read",
        bucket: "read",
        summary: join(
          [
            "Atividade visível do jogo e totais de sessões. Aceita os filtros de atividade. sessions e minutes contam as sessões fechadas; days conta os dias do calendário em que houve sessão, cada dia uma vez só, mesmo com duas sessões nele ou sessões que se sobrepõem. A sessão ao vivo ainda aberta não entra em nenhum dos três.",
            "Visible game activity and session totals. Accepts activity filters. sessions and minutes count closed sessions; days counts the calendar days with a session in them, each day once, even with two sessions on it or sessions that overlap. A live session still open is in none of the three.",
            "Actividad visible del juego y totales de sesiones. Acepta filtros de actividad. sessions y minutes cuentan las sesiones cerradas; days cuenta los días del calendario con alguna sesión, cada día una sola vez, aunque tenga dos sesiones o sesiones que se solapan. La sesión en vivo todavía abierta no entra en ninguno de los tres.",
          ],
          CONTENT_TEXT,
        ),
      },
      {
        method: "GET",
        path: "/api/v1/games/ratings",
        scope: "catalog.read",
        bucket: "read",
        summary: [
          "Médias da comunidade por jogo. Responde rating (a média, para mostrar), rating_count e weighted_rating (a média puxada para a média do site por quantos votaram, para ordenar). ids: 1 a 200 ids separados por vírgula. Público.",
          "Community averages by game. Answers rating (the average, to show), rating_count and weighted_rating (the average pulled towards the site mean by how many voted, to rank by). ids: 1 to 200 comma-separated ids. Public.",
          "Promedios de la comunidad por juego. Responde rating (el promedio, para mostrar), rating_count y weighted_rating (el promedio acercado a la media del sitio según cuántos votaron, para ordenar). ids: 1 a 200 ids separados por comas. Público.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/games/stats",
        scope: "catalog.read",
        bucket: "read",
        summary: [
          "O que a comunidade do uloggd faz com cada jogo: pessoas distintas com o jogo na biblioteca, jogando, que terminaram, na lista de desejos, favoritos, análises, jornadas e sessões, mais popularidade e tendência do uloggd, e completion_minutes, a mediana do tempo jogado por quem zerou (completion_players pessoas), só a partir de 5 bibliotecas públicas e null abaixo disso. Recalculado a cada poucos minutos a partir da atividade do site; nenhum número do IGDB entra. ids: 1 a 200 ids separados por vírgula. Público.",
          "What uloggd's community does with each game: distinct people with it in their library, playing, finished, wishlisted, favorited, reviewing, on journeys and logging sessions, plus uloggd popularity and trending, and completion_minutes, the median playtime of the people who finished it (completion_players of them), from 5 public libraries on and null below that. Recomputed every few minutes from this site's activity; no IGDB number takes part. ids: 1 to 200 comma-separated ids. Public.",
          "Lo que la comunidad de uloggd hace con cada juego: personas distintas con el juego en su biblioteca, jugándolo, que lo terminaron, en su lista de deseos, favoritos, reseñas, jornadas y sesiones, más popularidad y tendencia de uloggd, y completion_minutes, la mediana del tiempo jugado por quienes lo terminaron (completion_players personas), solo a partir de 5 bibliotecas públicas y null por debajo. Se recalcula cada pocos minutos a partir de la actividad del sitio; ningún número de IGDB entra. ids: 1 a 200 ids separados por comas. Público.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/games",
        scope: "catalog.read",
        bucket: "catalog",
        summary: [
          "Busca no catálogo, com os mesmos filtros da busca do site. Pública: responde sem chave nem sessão. Cada jogo traz type, o tipo do IGDB (0 jogo principal, 1 DLC, 2 expansão, 3 pacote, 4 expansão independente, 8 remake, 9 remaster, 10 edição expandida, 11 port; os mesmos ids do filtro types), ou null quando o catálogo não diz. Traz também primary_company, a empresa que um card credita sob o nome (o primeiro desenvolvedor, ou então a primeira publicadora), como { name, slug }, em que slug é o da página dela no site (/pt-BR/company/{slug}); null quando o catálogo não credita ninguém ou não tem slug para a creditada. Os filtros sobre os seus próprios jogos (played, library, unplayed, wishlist, hideIgnored) são a exceção: leem a biblioteca de quem pergunta, então pedem uma sessão ou uma chave que tenha também library.read, e a resposta vem com Cache-Control: private, no-store.",
          "Search the catalog, with the same filters as the site's own search. Public: answers without a key or a session. Each game carries type, IGDB's game type (0 main game, 1 DLC, 2 expansion, 3 bundle, 4 standalone expansion, 8 remake, 9 remaster, 10 expanded edition, 11 port; the same ids the types filter takes), or null when the catalog does not say. It also carries primary_company, the company a card credits under the name (the first developer, else the first publisher), as { name, slug }, where slug names its page on the site (/en/company/{slug}); null when the catalog credits nobody or has no slug for the one it credits. The filters on your own games (played, library, unplayed, wishlist, hideIgnored) are the exception: they read the asking account's library, so they need a session or a key that also holds library.read, and the answer comes with Cache-Control: private, no-store.",
          "Busca en el catálogo, con los mismos filtros que la búsqueda del sitio. Pública: responde sin llave ni sesión. Cada juego trae type, el tipo de IGDB (0 juego principal, 1 DLC, 2 expansión, 3 paquete, 4 expansión independiente, 8 remake, 9 remaster, 10 edición expandida, 11 port; los mismos ids que el filtro types), o null cuando el catálogo no lo dice. Trae también primary_company, la empresa que una tarjeta acredita bajo el nombre (el primer desarrollador, o si no la primera editora), como { name, slug }, donde slug es el de su página en el sitio (/es/company/{slug}); null cuando el catálogo no acredita a nadie o no tiene slug para la acreditada. Los filtros sobre tus propios juegos (played, library, unplayed, wishlist, hideIgnored) son la excepción: leen la biblioteca de quien pregunta, así que piden una sesión o una llave que tenga también library.read, y la respuesta viene con Cache-Control: private, no-store.",
        ],
        query: [
          {
            name: "q",
            type: "string",
            note: [
              "Texto livre, até 80 caracteres.",
              "Free text, up to 80 characters.",
              "Texto libre, hasta 80 caracteres.",
            ],
          },
          ...catalogFilterParameters(),
          {
            name: "sort",
            type: "string",
            note: [
              `${CATALOG_SORTS.join(", ")}. trending segue a tendência da comunidade do uloggd, e votes, quantas notas o jogo tem no uloggd. Padrão: popular.`,
              `${CATALOG_SORTS.join(", ")}. trending follows uloggd's community trend, and votes how many uloggd ratings a game has. Defaults to popular.`,
              `${CATALOG_SORTS.join(", ")}. trending sigue la tendencia de la comunidad de uloggd, y votes, cuántas notas tiene el juego en uloggd. Por defecto: popular.`,
            ],
          },
          {
            name: "page",
            type: "integer",
            note: [
              `De 1 a ${CATALOG_MAX_PAGE}. Padrão: 1.`,
              `1 to ${CATALOG_MAX_PAGE}. Defaults to 1.`,
              `De 1 a ${CATALOG_MAX_PAGE}. Por defecto: 1.`,
            ],
          },
        ],
        example: `{
  "data": [
    {
      "id": 14593,
      "slug": "hollow-knight",
      "name": "Hollow Knight",
      "release_year": 2017,
      "type": 0,
      "rating": 92,
      "genres": ["Platform", "Adventure"],
      "primary_company": { "name": "Team Cherry", "slug": "team-cherry" },
      "spawnd_available": false
    }
  ],
  "page": { "number": 1, "size": ${CATALOG_PAGE_SIZE}, "total_items": 812,
            "total_pages": ${Math.min(CATALOG_MAX_PAGE, Math.ceil(812 / CATALOG_PAGE_SIZE))}, "has_more": true }
}`,
      },
      {
        method: "GET",
        path: "/api/v1/games/{slug}",
        scope: "catalog.read",
        bucket: "catalog",
        summary: [
          "Um jogo pelo slug, no mesmo formato da busca (com type e primary_company).",
          "One game by its slug, in the same shape as the search (type and primary_company included).",
          "Un juego por su slug, con la misma forma que la búsqueda (type y primary_company incluidos).",
        ],
      },
    ],
  },
  {
    slug: "profile",
    title: ["Perfil", "Profile", "Perfil"],
    blurb: [
      "O perfil do próprio dono. Nenhum escopo aqui alcança o de outra pessoa.",
      "The owner's own profile. No scope here reaches anybody else's.",
      "El perfil del propio dueño. Ningún permiso aquí alcanza el de otra persona.",
    ],
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/drafts",
        scope: "profile.read",
        bucket: "read",
        summary: [
          "Lista os rascunhos do dono. Num rascunho de lista, list_kind (COLLECTION, TIERLIST ou BINGO) e list_tier_shape (ROWS ou PYRAMID) dizem o que ela vai ser; nos outros, os dois vêm null.",
          "Lists the owner’s drafts. On a list draft, list_kind (COLLECTION, TIERLIST or BINGO) and list_tier_shape (ROWS or PYRAMID) say what it will be; on the others, both are null.",
          "Lista los borradores del dueño. En un borrador de lista, list_kind (COLLECTION, TIERLIST o BINGO) y list_tier_shape (ROWS o PYRAMID) dicen lo que será; en los demás, los dos vienen null.",
        ],
      },
      {
        method: "POST",
        path: "/api/v1/drafts",
        scope: "profile.write",
        bucket: "write",
        summary: [
          "Salva um rascunho.",
          "Saves a draft.",
          "Guarda un borrador.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/drafts/{id}",
        scope: "profile.read",
        bucket: "read",
        summary: [
          "Lê um rascunho do dono.",
          "Reads an owner’s draft.",
          "Lee un borrador del dueño.",
        ],
      },
      {
        method: "PATCH",
        path: "/api/v1/drafts/{id}",
        scope: "profile.write",
        bucket: "write",
        summary: [
          "Atualiza um rascunho do dono.",
          "Updates an owner’s draft.",
          "Actualiza un borrador del dueño.",
        ],
      },
      {
        method: "DELETE",
        path: "/api/v1/drafts/{id}",
        scope: "profile.write",
        bucket: "write",
        summary: [
          "Remove um rascunho do dono.",
          "Deletes an owner’s draft.",
          "Elimina un borrador del dueño.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/profile",
        scope: "profile.read",
        bucket: "read",
        summary: [
          "O perfil do dono.",
          "The owner's profile.",
          "El perfil del dueño.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/profile/images",
        scope: "profile.read",
        bucket: "read",
        summary: [
          "As fotos que a conta já usou, para poder voltar a uma sem procurar o arquivo de novo. Subir uma nova é trabalho do pipeline de imagens, não daqui.",
          "The pictures the account has used before, so one can be gone back to without finding the file again. Putting a new one up is the image pipeline's job, not this one's.",
          "Las fotos que la cuenta ya usó, para poder volver a una sin buscar el archivo otra vez. Subir una nueva es trabajo del pipeline de imágenes, no de aquí.",
        ],
        query: [
          {
            name: "kind",
            type: "string",
            required: true,
            note: [
              "AVATAR ou BANNER.",
              "AVATAR or BANNER.",
              "AVATAR o BANNER.",
            ],
          },
        ],
      },
      {
        method: "DELETE",
        path: "/api/v1/profile/images/{id}",
        scope: "profile.write",
        bucket: "write",
        summary: [
          "Esquece uma foto antiga. A que está no perfil agora continua onde está.",
          "Forgets an old picture. The one on the profile right now stays where it is.",
          "Olvida una foto antigua. La que está en el perfil ahora se queda donde está.",
        ],
      },
      {
        method: "PATCH",
        path: "/api/v1/profile",
        scope: "profile.write",
        bucket: "write",
        summary: [
          "Altera os campos de exibição. Mande só o que muda; o resto fica como está.",
          "Change the display fields. Send only what changes; the rest is left as it stands.",
          "Cambia los campos visibles. Envía solo lo que cambia; el resto queda como está.",
        ],
        body: [
          { name: "display_name", type: "string", note: upTo(60) },
          {
            name: "bio",
            type: "string",
            note: join(BIO_MARKDOWN, profileUpTo(dialectLimit("bio"))),
          },
          { name: "pronouns", type: "string", note: upTo(30) },
          {
            name: "thought",
            type: "string",
            note: join(THOUGHT_MARKDOWN, profileUpTo(dialectLimit("thought"))),
          },
          { name: "youtube_username", type: "string", note: upTo(60) },
          { name: "instagram_username", type: "string", note: upTo(30) },
          { name: "twitter_username", type: "string", note: upTo(15) },
          {
            name: "library_visibility",
            type: "string",
            note: [
              "Quem vê a biblioteca: PUBLIC, FOLLOWERS ou PRIVATE. É do perfil, e não de cada jogo.",
              "Who sees the library: PUBLIC, FOLLOWERS or PRIVATE. It belongs to the profile, not to each game.",
              "Quién ve la biblioteca: PUBLIC, FOLLOWERS o PRIVATE. Es del perfil, no de cada juego.",
            ],
          },
          {
            name: "mission_streak_visible",
            type: "boolean",
            note: [
              "Verdadeiro (o padrão) mostra a sequência de missões no perfil e no ranking de quem segue você; falso tira dos dois.",
              "True (the default) shows the mission streak on the profile and in the ranking of the people who follow you; false takes it off both.",
              "Verdadero (por defecto) muestra la racha de misiones en el perfil y en el ranking de quienes te siguen; falso la quita de los dos.",
            ],
          },
          {
            name: "avatar_frame",
            type: "string",
            note: [
              "A moldura da Loja em volta do avatar, pelo slug (frame-neon), ou null para tirar. Só uma que a conta tem; trocar é de graça. Recusa com reason frame_not_owned.",
              "The shop frame around the avatar, by slug (frame-neon), or null to take it off. Only one the account owns; switching is free. Refused with reason frame_not_owned.",
              "El marco de la Tienda alrededor del avatar, por slug (frame-neon), o null para quitarlo. Solo uno que la cuenta tiene; cambiar es gratis. Rechazo con reason frame_not_owned.",
            ],
          },
        ],
      },
      {
        method: "GET",
        path: "/api/v1/profile/layout",
        scope: "profile.read",
        bucket: "read",
        summary: [
          "O layout do Profile Studio do dono: draft (o rascunho em edição), published (o que os visitantes veem, ou null), version (a versão que o próximo salvamento deve citar), published_version, published_at, updated_at, customized e draft_incomplete (o rascunho guardado tinha algo que esta versão do site não sabe ler e veio sem isso). Sem layout salvo, draft é o layout padrão, version é 0 e customized é false. Um documento salvo que esta versão do site não consegue ler aparece como o padrão, mas com a version real, para o próximo salvamento funcionar. media resolve cada imagem enviada para o layout, pelo id, em url, width, height e animated: todas as do dono, porque o rascunho pode citar qualquer uma.",
          "The owner's Profile Studio layout: draft (the copy being edited), published (what visitors see, or null), version (the version the next save must name), published_version, published_at, updated_at, customized and draft_incomplete (the stored draft held something this build cannot read and comes without it). With nothing saved, draft is the default layout, version is 0 and customized is false. A stored document this build cannot read is shown as the default but under its real version, so the next save succeeds. media resolves every image uploaded for the layout, by id, to url, width, height and animated: all of the owner's, since the draft may name any of them.",
          "El layout de Profile Studio del dueño: draft (el borrador en edición), published (lo que ven los visitantes, o null), version (la versión que el próximo guardado debe citar), published_version, published_at, updated_at, customized y draft_incomplete (el borrador guardado tenía algo que esta versión del sitio no sabe leer y llega sin eso). Sin layout guardado, draft es el layout por defecto, version es 0 y customized es false. Un documento guardado que esta versión del sitio no puede leer aparece como el de por defecto, pero con su version real, para que el próximo guardado funcione. media resuelve cada imagen subida para el layout, por id, en url, width, height y animated: todas las del dueño, porque el borrador puede citar cualquiera.",
        ],
        example: `{
  "data": {
    "draft": { "schema": 2, "page": { ... }, "sections": [ ... ] },
    "published": null,
    "version": 3,
    "published_version": null,
    "published_at": null,
    "updated_at": "2026-10-09T18:20:00.000Z",
    "customized": true,
    "draft_incomplete": false,
    "media": {
      "k3Jd8Qp2Lm": {
        "url": "https://media.uloggd.com/layout/.../....avif",
        "width": 1600, "height": 900, "animated": false
      }
    }
  }
}`,
      },
      {
        method: "PUT",
        path: "/api/v1/profile/layout",
        scope: "profile.write",
        bucket: "write",
        summary: [
          "Salva o rascunho. Os visitantes continuam vendo o publicado até POST /api/v1/profile/layout/publish. version é a versão que o editor carregou; se outra aba salvou antes, a resposta é 409 conflict com a version atual em error.version, para recarregar em vez de sobrescrever. Um documento inválido é 400 invalid_request com error.issues (até 20, cada um com code, message e, quando houver, path e type). Responde version e updated_at; salvar um rascunho igual ao atual não muda a version.",
          "Saves the draft. Visitors keep seeing the published copy until POST /api/v1/profile/layout/publish. version is the version the editor loaded; if another tab saved first, the answer is 409 conflict with the current version in error.version, so the editor reloads rather than overwrites. An invalid document is 400 invalid_request with error.issues (up to 20, each with code, message and, where it applies, path and type). Answers version and updated_at; saving a draft identical to the current one does not change the version.",
          "Guarda el borrador. Los visitantes siguen viendo el publicado hasta POST /api/v1/profile/layout/publish. version es la versión que cargó el editor; si otra pestaña guardó antes, la respuesta es 409 conflict con la version actual en error.version, para recargar en lugar de sobrescribir. Un documento inválido es 400 invalid_request con error.issues (hasta 20, cada uno con code, message y, cuando corresponde, path y type). Responde version y updated_at; guardar un borrador idéntico al actual no cambia la version.",
        ],
        body: [
          {
            name: "layout",
            type: "object",
            required: true,
            note: [
              "O documento: schema 2, page (width e density) e de 1 a 12 sections, todas de kind flow. Uma seção tem de 1 a 3 columns cujos span somam 12, e cada coluna até 12 blocks. Cada bloco tem id, type, visibility (mobile, tablet, desktop), style e config. type é um destes, e nenhum outro: identity, shortcuts, social, stats, showcase, games, reviews, activity, lists, screenshots, image, comments, heatmap, genres, badges, text, heading, divider, spacer. background, numa seção ou no style de um bloco, é uma imagem: media (ou null, que não desenha nada), fit, position, dim (0 a 80, o quanto ela escurece) e tone (auto, light ou dark: o tema que as cores do próprio site seguem por cima da imagem; light e dark o fixam, e auto conta como dark uma imagem com dim de 50 ou mais e deixa o tema do visitante abaixo disso; sem imagem desenhada, tone não muda nada). Não existe cor de fundo nem cor de texto: o texto segue o tema. Uma imagem é sempre uma referência, nunca uma URL: { kind: media, id } (enviada em /api/v1/profile/layout/media), { kind: screenshot, id } (um shot do dono) ou { kind: cover, slug } (a capa de um jogo). identity é obrigatório e sempre visível. No máximo 40 blocos e 48000 bytes em UTF-8. Um documento schema 1 (sem background) continua aceito: é convertido para o 2 e guardado assim. Em qualquer schema, o que o layout já não tem é descartado, e não recusado: as cores (color num background, e um background que só tinha cor, sem media, vira null; textColor no style de um bloco), as seções de kind canvas, inteiras, e o background de page. Nenhuma resposta traz essas chaves.",
              "The document: schema 2, page (width and density) and 1 to 12 sections, all of kind flow. A section has 1 to 3 columns whose spans add up to 12, and each column up to 12 blocks. Every block has id, type, visibility (mobile, tablet, desktop), style and config. type is one of these and nothing else: identity, shortcuts, social, stats, showcase, games, reviews, activity, lists, screenshots, image, comments, heatmap, genres, badges, text, heading, divider, spacer. background, on a section or a block's style, is an image: media (or null, which draws nothing), fit, position, dim (0 to 80, how much it is darkened) and tone (auto, light or dark: the theme the site's own colours take over the image; light and dark fix it, and auto counts an image with a dim of 50 or more as dark and leaves the visitor's theme alone below that; with no image drawn, tone changes nothing). There is no background colour and no text colour: text follows the theme. An image is always a reference, never a URL: { kind: media, id } (uploaded through /api/v1/profile/layout/media), { kind: screenshot, id } (one of the owner's shots) or { kind: cover, slug } (a game's cover). identity is required and always visible. At most 40 blocks and 48000 bytes of UTF-8. A schema 1 document (no backgrounds) is still accepted: it is upgraded to 2 and stored that way. Under either schema, what the layout no longer has is dropped rather than refused: the colours (color on a background, where a background that only had a colour, with no media, becomes null; textColor on a block's style), sections of kind canvas, whole, and the background of page. No answer carries those keys.",
              "El documento: schema 2, page (width y density) y de 1 a 12 sections, todas de kind flow. Una sección tiene de 1 a 3 columns cuyos span suman 12, y cada columna hasta 12 blocks. Cada bloque tiene id, type, visibility (mobile, tablet, desktop), style y config. type es uno de estos y ningún otro: identity, shortcuts, social, stats, showcase, games, reviews, activity, lists, screenshots, image, comments, heatmap, genres, badges, text, heading, divider, spacer. background, en una sección o el style de un bloque, es una imagen: media (o null, que no dibuja nada), fit, position, dim (0 a 80, cuánto se oscurece) y tone (auto, light o dark: el tema que siguen los colores del propio sitio encima de la imagen; light y dark lo fijan, y auto cuenta como dark una imagen con dim de 50 o más y deja el tema del visitante por debajo de eso; sin imagen dibujada, tone no cambia nada). No existe color de fondo ni color de texto: el texto sigue el tema. Una imagen es siempre una referencia, nunca una URL: { kind: media, id } (subida en /api/v1/profile/layout/media), { kind: screenshot, id } (un shot del dueño) o { kind: cover, slug } (la portada de un juego). identity es obligatorio y siempre visible. Como máximo 40 bloques y 48000 bytes en UTF-8. Un documento schema 1 (sin background) se sigue aceptando: se convierte al 2 y se guarda así. En cualquier schema, lo que el layout ya no tiene se descarta, no se rechaza: los colores (color en un background, y un background que solo tenía color, sin media, pasa a null; textColor en el style de un bloque), las secciones de kind canvas, enteras, y el background de page. Ninguna respuesta trae esas claves.",
            ],
          },
          {
            name: "version",
            type: "integer",
            required: true,
            note: [
              "A version que o editor carregou: 0 quando ainda não há nada salvo (também depois de um DELETE).",
              "The version the editor loaded: 0 when nothing is saved yet (also after a DELETE).",
              "La version que cargó el editor: 0 cuando aún no hay nada guardado (también después de un DELETE).",
            ],
          },
        ],
        example: `{ "data": { "version": 4, "updated_at": "2026-10-09T18:21:02.000Z" } }`,
      },
      {
        method: "DELETE",
        path: "/api/v1/profile/layout",
        scope: "profile.write",
        bucket: "write",
        summary: [
          "Volta ao layout padrão: apaga o rascunho e o publicado, para o dono e para todos. Repetir não é erro. Depois disso o próximo salvamento cita version 0.",
          "Goes back to the default layout: removes the draft and the published copy, for the owner and for everyone. Doing it twice is not an error. After it, the next save names version 0.",
          "Vuelve al layout por defecto: borra el borrador y el publicado, para el dueño y para todos. Repetirlo no es un error. Después, el próximo guardado cita version 0.",
        ],
        example: `{ "data": { "reset": true } }`,
      },
      {
        method: "POST",
        path: "/api/v1/profile/layout/publish",
        scope: "profile.write",
        bucket: "write",
        summary: [
          "Publica o rascunho salvo na version indicada, que passa a ser o que os visitantes veem. Se o rascunho mudou desde então, 409 conflict com a version atual em error.version; sem layout salvo, 404 not_found. Publicar não muda a version.",
          "Publishes the saved draft at the given version, which becomes what visitors see. If the draft has changed since, 409 conflict with the current version in error.version; with no saved layout, 404 not_found. Publishing does not change the version.",
          "Publica el borrador guardado en la version indicada, que pasa a ser lo que ven los visitantes. Si el borrador cambió desde entonces, 409 conflict con la version actual en error.version; sin layout guardado, 404 not_found. Publicar no cambia la version.",
        ],
        body: [
          {
            name: "version",
            type: "integer",
            required: true,
            note: [
              "A version do rascunho que o editor mostra, 1 ou mais.",
              "The version of the draft the editor is showing, 1 or more.",
              "La version del borrador que muestra el editor, 1 o más.",
            ],
          },
        ],
        example: `{ "data": { "version": 4, "published_at": "2026-10-09T18:22:10.000Z" } }`,
      },
      {
        method: "POST",
        path: "/api/v1/profile/discoveries",
        scope: "profile.write",
        bucket: "write",
        summary: [
          "Registra algo que quem chama encontrou no navegador, para uma insígnia secreta: uma página que não existe (not_found), o código Konami (konami) ou a página da marca (branding). Cada uma conta uma vez por pessoa e dá a sua insígnia na hora; responde 200 com kind e new (true na primeira vez, false depois). Outro kind é 400 invalid_request.",
          "Records something the caller found in the browser, for a secret badge: a page that does not exist (not_found), the Konami code (konami) or the brand page (branding). Each counts once per person and awards its badge at once; answers 200 with kind and new (true the first time, false after). Any other kind is 400 invalid_request.",
          "Registra algo que quien llama encontró en el navegador, para una insignia secreta: una página que no existe (not_found), el código Konami (konami) o la página de la marca (branding). Cada una cuenta una vez por persona y da su insignia al momento; responde 200 con kind y new (true la primera vez, false después). Otro kind es 400 invalid_request.",
        ],
        body: [
          {
            name: "kind",
            type: "string",
            required: true,
            note: [
              "not_found, konami ou branding.",
              "not_found, konami or branding.",
              "not_found, konami o branding.",
            ],
          },
        ],
        example: `{ "data": { "kind": "konami", "new": true } }`,
      },
      {
        method: "GET",
        path: "/api/v1/profile/layout/media",
        scope: "profile.read",
        bucket: "read",
        summary: [
          "As imagens que o dono enviou para o layout, da mais nova para a mais antiga: id, url, width, height, bytes, animated, created_at e in_use (o rascunho ou o publicado cita o id). quota traz limit (15), count, bytes_limit (10485760, 10 MB) e bytes. Só com a sessão do site; uma chave recebe 403.",
          "The images the owner uploaded for the layout, newest first: id, url, width, height, bytes, animated, created_at and in_use (the draft or the published layout names the id). quota carries limit (15), count, bytes_limit (10485760, 10 MB) and bytes. Session only; a key gets 403.",
          "Las imágenes que el dueño subió para el layout, de la más nueva a la más antigua: id, url, width, height, bytes, animated, created_at e in_use (el borrador o el publicado cita el id). quota trae limit (15), count, bytes_limit (10485760, 10 MB) y bytes. Solo con la sesión del sitio; una clave recibe 403.",
        ],
        example: `{
  "data": [
    {
      "id": "k3Jd8Qp2Lm", "url": "https://media.uloggd.com/layout/.../....avif",
      "width": 1600, "height": 900, "bytes": 184320, "animated": false,
      "created_at": "2026-10-11T19:02:00.000Z", "in_use": true
    }
  ],
  "quota": { "limit": 15, "count": 1, "bytes_limit": 10485760, "bytes": 184320 }
}`,
      },
      {
        method: "POST",
        path: "/api/v1/profile/layout/media",
        scope: "profile.write",
        bucket: "write",
        summary: [
          "Envia uma imagem para usar no layout, como multipart/form-data com o arquivo em image (JPEG, PNG, WebP, GIF ou AVIF, até 15 MB; um GIF ou WebP animado continua animado). Ela é reduzida para caber em 1600x1600, nunca ampliada, e otimizada: uma imagem parada vira um AVIF de cerca de 300 KB e nunca mais de 1 MB, e uma animação um WebP de no máximo 3 MB e 10 segundos. Passa pela mesma verificação de conteúdo de um avatar, vai para a hospedagem de imagens e recebe um id, que é o que o documento do layout cita. Responde 201 com id, url, width, height, bytes, animated e created_at. Uma imagem recusada é 400 invalid_request com reason: invalid_format (não é JPEG, PNG, WebP, GIF nem AVIF, ou o conteúdo não é do tipo enviado), too_large (mais de 15 MB), invalid_image (não deu para ler), too_many_frames (mais de 300 quadros), too_many_pixels (mais de 40 milhões de pixels, somando os quadros), animation_too_long (mais de 10 segundos), unsupported_animation (um PNG ou AVIF animado, ou uma animação sem a duração de cada quadro), too_heavy (continua acima de 1 MB, ou de 3 MB animada, mesmo depois de otimizada) ou sensitive_image (a verificação de conteúdo a recusou). 409 com reason quota_exceeded (e limit, count, bytes_limit, bytes) quando a conta já tem 15 imagens ou 10 MB, ou quando esta, já otimizada, passaria dos 10 MB; 429 pela cota de 30 envios a cada 10 minutos ou com reason busy quando o processamento está cheio; 403 com reason mfa_required numa sessão que ainda deve o segundo fator; 500 internal com reason upload_unavailable, screening_unavailable ou upload_failed quando a hospedagem ou a verificação falham. Só com a sessão do site.",
          "Uploads an image to use in the layout, as multipart/form-data with the file in image (JPEG, PNG, WebP, GIF or AVIF, up to 15 MB; an animated GIF or WebP stays animated). It is shrunk to fit 1600x1600, never enlarged, and optimized: a still image becomes an AVIF of about 300 KB and never over 1 MB, an animation a WebP of at most 3 MB and 10 seconds. It goes through the same content check as an avatar, is stored on the image host and gets an id, which is what the layout document names. Answers 201 with id, url, width, height, bytes, animated and created_at. A refused image is 400 invalid_request with a reason: invalid_format (not a JPEG, PNG, WebP, GIF or AVIF, or the content is not the type sent), too_large (over 15 MB), invalid_image (it could not be read), too_many_frames (over 300 frames), too_many_pixels (over 40 million pixels, counting every frame), animation_too_long (over 10 seconds), unsupported_animation (an animated PNG or AVIF, or an animation without each frame's duration), too_heavy (still over 1 MB, or 3 MB animated, after optimization) or sensitive_image (the content check refused it). 409 with reason quota_exceeded (and limit, count, bytes_limit, bytes) when the account already holds 15 images or 10 MB, or this one, once optimized, would take it past 10 MB; 429 from the allowance of 30 uploads per 10 minutes, or with reason busy when processing is full; 403 with reason mfa_required on a session that still owes its second factor; 500 internal with reason upload_unavailable, screening_unavailable or upload_failed when the image host or the content check fails. Session only.",
          "Sube una imagen para usar en el layout, como multipart/form-data con el archivo en image (JPEG, PNG, WebP, GIF o AVIF, hasta 15 MB; un GIF o WebP animado sigue animado). Se reduce para caber en 1600x1600, nunca se amplía, y se optimiza: una imagen fija pasa a un AVIF de unos 300 KB y nunca más de 1 MB, y una animación a un WebP de como máximo 3 MB y 10 segundos. Pasa por la misma verificación de contenido que un avatar, va al alojamiento de imágenes y recibe un id, que es lo que cita el documento del layout. Responde 201 con id, url, width, height, bytes, animated y created_at. Una imagen rechazada es 400 invalid_request con reason: invalid_format (no es JPEG, PNG, WebP, GIF ni AVIF, o el contenido no es del tipo enviado), too_large (más de 15 MB), invalid_image (no se pudo leer), too_many_frames (más de 300 fotogramas), too_many_pixels (más de 40 millones de píxeles, sumando los fotogramas), animation_too_long (más de 10 segundos), unsupported_animation (un PNG o AVIF animado, o una animación sin la duración de cada fotograma), too_heavy (sigue por encima de 1 MB, o de 3 MB animada, incluso después de optimizarla) o sensitive_image (la verificación de contenido la rechazó). 409 con reason quota_exceeded (y limit, count, bytes_limit, bytes) cuando la cuenta ya tiene 15 imágenes o 10 MB, o cuando esta, ya optimizada, la llevaría por encima de 10 MB; 429 por el cupo de 30 subidas cada 10 minutos o con reason busy cuando el procesamiento está lleno; 403 con reason mfa_required en una sesión que aún debe el segundo factor; 500 internal con reason upload_unavailable, screening_unavailable o upload_failed cuando el alojamiento o la verificación fallan. Solo con la sesión del sitio.",
        ],
        body: [
          {
            name: "image",
            type: "file",
            required: true,
            note: [
              "O arquivo, num campo de formulário multipart.",
              "The file, as a multipart form field.",
              "El archivo, en un campo de formulario multipart.",
            ],
          },
        ],
        example: `{
  "data": {
    "id": "k3Jd8Qp2Lm", "url": "https://media.uloggd.com/layout/.../....avif",
    "width": 1600, "height": 900, "bytes": 184320, "animated": false,
    "created_at": "2026-10-11T19:02:00.000Z"
  }
}`,
      },
      {
        method: "DELETE",
        path: "/api/v1/profile/layout/media/{id}",
        scope: "profile.write",
        bucket: "write",
        summary: [
          "Apaga uma imagem do layout. Enquanto o rascunho ou o publicado ainda a citam, a resposta é 409 conflict com reason in_use, a não ser com force=true, que apaga assim mesmo (o layout fica com um espaço vazio onde ela estava). 404 quando não há imagem sua com esse id; 403 com reason mfa_required numa sessão que ainda deve o segundo fator. Só com a sessão do site.",
          "Deletes a layout image. While the draft or the published layout still names it, the answer is 409 conflict with reason in_use, unless force=true, which deletes it anyway (the layout keeps a gap where it was). 404 when there is no image of yours with that id; 403 with reason mfa_required on a session that still owes its second factor. Session only.",
          "Borra una imagen del layout. Mientras el borrador o el publicado aún la citan, la respuesta es 409 conflict con reason in_use, salvo con force=true, que la borra igual (el layout queda con un hueco donde estaba). 404 cuando no hay una imagen tuya con ese id; 403 con reason mfa_required en una sesión que aún debe el segundo factor. Solo con la sesión del sitio.",
        ],
        query: [
          {
            name: "force",
            type: "boolean",
            note: [
              "true para apagar mesmo que um layout ainda a cite.",
              "true to delete even while a layout still names it.",
              "true para borrar aunque un layout todavía la cite.",
            ],
          },
        ],
        example: `{ "data": { "id": "k3Jd8Qp2Lm", "deleted": true } }`,
      },
    ],
  },
  {
    slug: "library",
    title: ["Biblioteca", "Library", "Biblioteca"],
    blurb: [
      "O que o dono está jogando, já jogou e quer jogar.",
      "What the owner is playing, has played, and wants to play.",
      "Lo que el dueño está jugando, ya jugó y quiere jugar.",
    ],
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/library/series",
        scope: "library.read",
        bucket: "read",
        summary: [
          "Progresso de todas as séries do solicitante. Índice compacto global e detalhes de uma página. Ignore altera o denominador; variantes explícitas contam pelo jogo original. Não aceita outro dono.",
          "Progress for every series belonging to the caller. Compact global index and one page of details. Ignore changes the denominator; explicit variants count for the original game. No other owner can be requested.",
          "Progreso de todas las series del solicitante. Índice compacto global y detalles de una página. Ignorar cambia el denominador; variantes explícitas cuentan por el juego original. No acepta otro dueño.",
        ],
        query: [
          {
            name: "summary",
            type: "integer",
            note: [
              "1: resumo de até seis séries com duas partes na biblioteca.",
              "1: summary of up to six series with two held parts.",
              "1: resumen de hasta seis series con dos partes en biblioteca.",
            ],
          },
          {
            name: "keys",
            type: "string",
            note: [
              "Até seis chaves collection:id ou franchise:id, separadas por vírgulas, para carregar detalhes.",
              "Up to six comma-separated collection:id or franchise:id keys to load details.",
              "Hasta seis claves collection:id o franchise:id separadas por comas para cargar detalles.",
            ],
          },
          {
            name: "filter",
            type: "string",
            note: [
              "all, progress ou completed; contagens são globais.",
              "all, progress or completed; counts are global.",
              "all, progress o completed; contadores globales.",
            ],
          },
          {
            name: "q",
            type: "string",
            note: [
              "Nome da série, até 200 caracteres.",
              "Series name, up to 200 characters.",
              "Nombre de serie, hasta 200 caracteres.",
            ],
          },
          {
            name: "sort",
            type: "string",
            note: [
              "progress (padrão) ou name.",
              "progress (default) or name.",
              "progress (predeterminado) o name.",
            ],
          },
          {
            name: "page",
            type: "integer",
            note: [
              "Página a partir de 1, seis séries por página.",
              "Page starting at 1, six series per page.",
              "Página desde 1, seis series por página.",
            ],
          },
        ],
      },
      {
        method: "GET",
        path: "/api/v1/library/releases",
        scope: "library.read",
        bucket: "read",
        summary: [
          "Os jogos da sua lista de desejos que ainda não saíram, com a data de lançamento do catálogo: igdb_id, name, slug, cover_url, release_date (segundos, meia-noite UTC, ou null) e exact_day, falso quando a data é só o fim do ano ou do trimestre que o IGDB usa para um lançamento ainda sem dia. Traz também state, o seu estado do jogo como um card o desenha (status, playing, backlog, wishlist, liked, quick_rating, custom_cover_url). Um jogo que já saiu fica de fora. Lê até os 500 adicionados por último. Só a sua.",
          "The games on your wishlist that are not out yet, with the catalogue's release date: igdb_id, name, slug, cover_url, release_date (seconds, UTC midnight, or null) and exact_day, false when the date is only the end of the year or quarter IGDB uses for a release with no day yet. It also carries state, your own state for the game as a card draws it (status, playing, backlog, wishlist, liked, quick_rating, custom_cover_url). A game already out is left off. Reads up to the 500 added last. Yours only.",
          "Los juegos de tu lista de deseos que todavía no salieron, con la fecha de lanzamiento del catálogo: igdb_id, name, slug, cover_url, release_date (segundos, medianoche UTC, o null) y exact_day, falso cuando la fecha es solo el fin del año o del trimestre que IGDB usa para un lanzamiento todavía sin día. Trae también state, tu estado del juego como lo dibuja una tarjeta (status, playing, backlog, wishlist, liked, quick_rating, custom_cover_url). Un juego que ya salió queda fuera. Lee hasta los 500 añadidos por último. Solo la tuya.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/library/ignored",
        scope: "library.read",
        bucket: "read",
        query: [
          {
            name: "games",
            type: "string",
            note: [
              "Até 200 ids separados por vírgula, para uma página que vai desenhar justamente esses. Sem isso, responde a lista toda.",
              "Up to 200 comma-separated ids, for a page about to draw exactly those. Without it, the whole list answers.",
              "Hasta 200 ids separados por comas, para una página que va a dibujar justamente esos. Sin eso, responde la lista entera.",
            ],
          },
        ],
        summary: [
          "Os jogos que o dono decidiu não jogar. Eles saem da conta das séries e continuam aparecendo na fileira: uma transmissão via satélite de 1997 que não existe mais é um fato sobre a série, e contá-la para sempre diria que a pessoa está atrasada em algo que ninguém alcança. Não é DROPPED, que é sobre um jogo que foi jogado, e não é lista de desejos ao contrário. Só do solicitante: não há como ler a de outra pessoa.",
          "The games the owner decided not to play. They leave the series counts and stay in the row: a 1997 satellite broadcast that no longer exists is a fact about the series, and counting it for ever would say somebody is behind on something nobody can reach. It is not DROPPED, which is about a game that was played, and it is not a wishlist upside down. The caller's own: there is no way to read another person's.",
          "Los juegos que el dueño decidió no jugar. Salen de la cuenta de las series y siguen en la fila: una transmisión por satélite de 1997 que ya no existe es un hecho sobre la serie, y contarla para siempre diría que alguien está atrasado en algo que nadie alcanza. No es DROPPED, que trata de un juego que se jugó, ni una lista de deseos al revés. Solo la del solicitante: no hay forma de leer la de otra persona.",
        ],
      },
      {
        method: "POST",
        path: "/api/v1/library/ignored",
        scope: "library.write",
        bucket: "write",
        summary: [
          "Ignora um jogo, ou muda a nota de um já ignorado. Apertar duas vezes quer dizer a mesma coisa nas duas, então é um upsert e não uma segunda linha.",
          "Ignores a game, or changes the note on one already ignored. Pressing it twice means the same thing both times, so it is an upsert rather than a second row.",
          "Ignora un juego, o cambia la nota de uno ya ignorado. Apretarlo dos veces significa lo mismo las dos, así que es un upsert y no una segunda fila.",
        ],
        body: [
          { name: "igdb_id", type: "integer", required: true, note: GAME_ID },
          {
            name: "game_slug",
            type: "string",
            required: true,
            note: GAME_SLUG,
          },
          {
            name: "note",
            type: "string",
            note: [
              "Por quê, nas palavras de quem escreve, até 140 caracteres. O site não oferece uma lista de motivos porque estaria errado sobre o terceiro.",
              "Why, in the writer's own words, up to 140 characters. The site offers no list of reasons because it would be wrong about the third one.",
              "Por qué, en las palabras de quien escribe, hasta 140 caracteres. El sitio no ofrece una lista de motivos porque se equivocaría con el tercero.",
            ],
          },
        ],
      },
      {
        method: "DELETE",
        path: "/api/v1/library/ignored/{id}",
        scope: "library.write",
        bucket: "write",
        summary: [
          "Volta a contar o jogo. Nada mais sobre ele muda, porque nada mais tinha mudado: ignorar é uma frase sobre a barra de progresso, não sobre a biblioteca.",
          "Counts the game again. Nothing else about it changes, because nothing else ever did: ignoring is a sentence about the progress bar, not about the library.",
          "Vuelve a contar el juego. Nada más sobre él cambia, porque nada más había cambiado: ignorar es una frase sobre la barra de progreso, no sobre la biblioteca.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/library/pool",
        scope: "library.read",
        bucket: "read",
        summary: [
          "Biblioteca do solicitante com capas e nomes para seleção de jogos.",
          "The caller's library with covers and names for game selection.",
          "Biblioteca del solicitante con portadas y nombres para seleccionar juegos.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/library/cards",
        scope: "library.read",
        bucket: "read",
        summary: [
          "Estado dos jogos na biblioteca do solicitante e contagens da biblioteca. ids: 1 a 200 ids; sem ids, responde só as contagens; all=1 responde a biblioteca inteira, até três mil linhas, para as leituras que são sobre a estante e não sobre uma tela dela.",
          "Game states in the caller's library and library counts. ids: 1 to 200 ids; with no ids, answers the counts alone; all=1 answers the whole library, up to three thousand rows, for the reads that are about the shelf rather than about a screenful of it.",
          "Estado de los juegos en la biblioteca del solicitante y conteos. ids: 1 a 200 ids; sin ids, responde solo los conteos; all=1 responde la biblioteca entera, hasta tres mil filas, para las lecturas que tratan del estante y no de una pantalla de él.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/discovery/library",
        scope: "library.read",
        bucket: "read",
        summary: [
          "Jogos em andamento e na fila da biblioteca do solicitante.",
          "Games in progress and queued in the caller's library.",
          "Juegos en curso y en la cola de la biblioteca del solicitante.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/library",
        scope: "library.read",
        bucket: "read",
        summary: [
          "A biblioteca do dono, alteração mais recente primeiro.",
          "The owner's library, newest change first.",
          "La biblioteca del dueño, con el cambio más reciente primero.",
        ],
        query: [{ name: "page", type: "integer", note: PAGE_1000 }],
      },
      {
        method: "POST",
        path: "/api/v1/library",
        scope: "library.write",
        bucket: "write",
        summary: [
          "Adiciona ou altera um jogo. Pelo menos um entre status, clear_status, nota, capa ou marcador é obrigatório. clear_status desliga aquele status e devolve o jogo ao que ele era antes.",
          "Add or change one game. At least one of status, clear_status, rating, cover or a flag is required. clear_status turns that status off and gives the game back what it was before.",
          "Agrega o cambia un juego. Se exige al menos uno entre status, clear_status, nota, portada o marcador. clear_status apaga ese status y devuelve el juego a lo que era antes.",
        ],
        body: [
          { name: "igdb_id", type: "integer", required: true, note: GAME_ID },
          {
            name: "game_slug",
            type: "string",
            required: true,
            note: GAME_SLUG,
          },
          {
            name: "status",
            type: "string",
            note: [
              "BACKLOG, PLAYING, ON_HOLD, COMPLETED, DROPPED ou WISHLIST.",
              "BACKLOG, PLAYING, ON_HOLD, COMPLETED, DROPPED or WISHLIST.",
              "BACKLOG, PLAYING, ON_HOLD, COMPLETED, DROPPED o WISHLIST.",
            ],
          },
          {
            name: "rating",
            type: "integer",
            note: [
              "A nota rápida, de 10 a 100 em passos de 10. É a escala de um a dez que os cards mostram, guardada dez vezes maior. Envie null para apagar a nota.",
              "The quick rating, 10 to 100 in steps of 10. It is the one-to-ten scale the cards show, stored ten times larger. Send null to clear it.",
              "La nota rápida, de 10 a 100 en pasos de 10. Es la escala de uno a diez que muestran las tarjetas, guardada diez veces mayor. Envía null para borrarla.",
            ],
          },
          {
            name: "cover_url",
            type: "string",
            note: [
              "A capa que este jogo mostra para você: um endereço de imagem do IGDB como o site monta, https://images.igdb.com/igdb/image/upload/t_{size}/{image_id}.jpg, em que size é cover_big, 1080p, logo_med, thumb ou original, image_id tem de 1 a 64 letras, algarismos, - ou _, e o fim é .jpg ou .png. Espaços nas pontas são ignorados; qualquer outro endereço, ou um com caractere de controle, responde 400 com reason invalid_cover_url. É mais estreito do que antes, quando valia qualquer endereço em https://images.igdb.com/ de até 2048 caracteres; as capas já salvas continuam, menos as que tinham um caractere de controle, que voltaram para a capa do catálogo. O jogo não precisa estar na biblioteca ainda.",
              "The cover this game shows you: an IGDB image address as the site builds one, https://images.igdb.com/igdb/image/upload/t_{size}/{image_id}.jpg, where size is cover_big, 1080p, logo_med, thumb or original, image_id is 1 to 64 letters, digits, - or _, and the end is .jpg or .png. Spaces at either end are ignored; any other address, or one with a control character, answers 400 with reason invalid_cover_url. This is narrower than before, when any address under https://images.igdb.com/ of up to 2048 characters was accepted; covers already saved stay, except those that held a control character, which went back to the catalog cover. The game does not have to be in the library yet.",
              "La portada que este juego te muestra: una dirección de imagen de IGDB como la arma el sitio, https://images.igdb.com/igdb/image/upload/t_{size}/{image_id}.jpg, donde size es cover_big, 1080p, logo_med, thumb u original, image_id tiene de 1 a 64 letras, dígitos, - o _, y el final es .jpg o .png. Los espacios en los extremos se ignoran; cualquier otra dirección, o una con un carácter de control, responde 400 con reason invalid_cover_url. Es más estrecho que antes, cuando valía cualquier dirección bajo https://images.igdb.com/ de hasta 2048 caracteres; las portadas ya guardadas siguen, salvo las que tenían un carácter de control, que volvieron a la portada del catálogo. El juego no necesita estar en la biblioteca todavía.",
            ],
          },
          { name: "playing", type: "boolean", note: PLAYING_FLAG },
          { name: "backlog", type: "boolean", note: QUICK_FLAG },
          { name: "wishlist", type: "boolean", note: QUICK_FLAG },
          { name: "liked", type: "boolean", note: QUICK_FLAG },
        ],
        example: `{
  "data": {
    "igdb_id": 14593,
    "game_slug": "hollow-knight",
    "status": "PLAYING",
    "quick_rating": 90
  }
}`,
      },
      {
        method: "PATCH",
        path: "/api/v1/library/{igdb_id}",
        scope: "library.write",
        bucket: "write",
        summary: [
          "Altera um jogo que já está na biblioteca. Aceita os mesmos campos do POST, sem game_slug: a linha já diz qual jogo é. Um jogo que ainda não está lá responde 404, e entra pelo POST.",
          "Change a game already in the library. It takes the same fields as the POST, without game_slug: the row already says which game it is. A game that is not there yet answers 404, and goes in through the POST.",
          "Cambia un juego que ya está en la biblioteca. Acepta los mismos campos que el POST, sin game_slug: la fila ya dice qué juego es. Un juego que aún no está responde 404, y entra por el POST.",
        ],
        body: [
          {
            name: "cover_url",
            type: "string",
            note: [
              "A capa escolhida para este jogo, com a regra do POST: só um endereço de imagem do IGDB como o site monta (https://images.igdb.com/igdb/image/upload/t_cover_big/{image_id}.jpg); qualquer outro responde 400 com reason invalid_cover_url, uma regra mais estreita do que a de antes (veja o POST). A capa vem do catálogo, não de qualquer lugar. Os outros só a veem se escolheram ver as capas dos outros jogadores (custom_cover_scope EVERYONE no próprio perfil).",
              "The cover chosen for this game, under the POST's rule: only an IGDB image address as the site builds one (https://images.igdb.com/igdb/image/upload/t_cover_big/{image_id}.jpg); anything else answers 400 with reason invalid_cover_url, a narrower rule than before (see the POST). A cover comes from the catalog rather than from anywhere. Others see it only if they chose to see other players' covers (custom_cover_scope EVERYONE on their own profile).",
              "La portada elegida para este juego, con la regla del POST: solo una dirección de imagen de IGDB como la arma el sitio (https://images.igdb.com/igdb/image/upload/t_cover_big/{image_id}.jpg); cualquier otra responde 400 con reason invalid_cover_url, una regla más estrecha que la de antes (ver el POST). La portada viene del catálogo, no de cualquier sitio. Los demás solo la ven si eligieron ver las portadas de otros jugadores (custom_cover_scope EVERYONE en su propio perfil).",
            ],
          },
        ],
      },
      {
        method: "DELETE",
        path: "/api/v1/library/{igdb_id}",
        scope: "library.write",
        bucket: "write",
        summary: [
          "Tira um jogo da biblioteca, com a nota e os marcadores dele.",
          "Take a game out of the library, with its rating and its flags.",
          "Saca un juego de la biblioteca, con su nota y sus marcadores.",
        ],
      },
      {
        method: "PATCH",
        path: "/api/v1/library/copies/{id}",
        scope: "library.write",
        bucket: "write",
        summary: [
          "Altera uma cópia. O que não vier no corpo fica como está. A coleção também aceita id no POST, e continua aceitando.",
          "Changes one copy. What the body leaves out stays as it is. The collection also takes an id on POST, and keeps taking it.",
          "Cambia una copia. Lo que el cuerpo omite queda como está. La colección también acepta id en POST, y lo sigue aceptando.",
        ],
        body: [
          {
            name: "platform_id",
            type: "integer",
            note: [
              "O id da plataforma no catálogo.",
              "The platform's catalog id.",
              "El id de la plataforma en el catálogo.",
            ],
          },
          { name: "platform_name", type: "string", note: upTo(120) },
          {
            name: "storefront",
            type: "string",
            note: [
              "Mesma lista do POST da coleção.",
              "The same list the collection's POST takes.",
              "La misma lista del POST de la colección.",
            ],
          },
          {
            name: "ownership",
            type: "string",
            note: [
              "OWNED, SUBSCRIPTION, BORROWED, RENTED, SHARED ou PREVIOUSLY_OWNED.",
              "OWNED, SUBSCRIPTION, BORROWED, RENTED, SHARED or PREVIOUSLY_OWNED.",
              "OWNED, SUBSCRIPTION, BORROWED, RENTED, SHARED o PREVIOUSLY_OWNED.",
            ],
          },
          {
            name: "medium",
            type: "string",
            note: [
              "PHYSICAL ou DIGITAL.",
              "PHYSICAL or DIGITAL.",
              "PHYSICAL o DIGITAL.",
            ],
          },
          { name: "edition", type: "string", note: upTo(120) },
          { name: "region", type: "string", note: upTo(60) },
          { name: "note", type: "string", note: upTo(300) },
          { name: "acquired_on", type: "string", note: DATE },
        ],
      },
      {
        method: "DELETE",
        path: "/api/v1/library/copies/{id}",
        scope: "library.write",
        bucket: "write",
        summary: [
          "Esquece uma cópia. As jornadas jogadas nela ficam sem plataforma registrada e mantêm as sessões: apagar a cópia não apaga o que foi jogado.",
          "Forgets a copy. The runs played on it lose the recorded platform and keep their sessions: deleting the copy is not deleting the playing.",
          "Olvida una copia. Los recorridos jugados en ella quedan sin plataforma registrada y conservan sus sesiones: borrar la copia no borra lo jugado.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/library/copies",
        scope: "library.read",
        bucket: "read",
        query: [
          {
            name: "game",
            type: "integer",
            note: [
              "Só as cópias desse jogo.",
              "Only that game's copies.",
              "Solo las copias de ese juego.",
            ],
          },
          {
            name: "games",
            type: "integer",
            note: [
              "games=1 traz também os jogos do catálogo, no formato de /api/v1/games (com type), para quem desenha cópias de vários jogos de uma vez.",
              "games=1 brings the catalog rows along, in the shape of /api/v1/games (type included), for anything drawing copies of several games at once.",
              "games=1 trae también los juegos del catálogo, con la forma de /api/v1/games (type incluido), para quien dibuja copias de varios juegos a la vez.",
            ],
          },
          {
            name: "limit",
            type: "integer",
            note: [
              "Quantas cópias por página: 1 a 100, 24 por padrão. Não vale com game, que responde as cópias daquele jogo inteiras.",
              "Copies per page: 1 to 100, 24 by default. It does not apply with game, which answers that one game's copies whole.",
              "Copias por página: 1 a 100, 24 por defecto. No aplica con game, que responde las copias de ese juego enteras.",
            ],
          },
          {
            name: "cursor",
            type: "string",
            note: [
              "O next_cursor da página anterior. Esta coleção anda por cursor e não por número de página, porque uma prateleira muda enquanto se anda por ela e um deslocamento repetiria ou pularia linhas. Um cursor sem sentido começa do início.",
              "The previous page's next_cursor. This collection walks by cursor rather than by page number, because a shelf changes while you walk it and an offset would repeat or skip rows. A cursor that makes no sense starts from the beginning.",
              "El next_cursor de la página anterior. Esta colección anda por cursor y no por número de página, porque un estante cambia mientras se recorre y un desplazamiento repetiría o saltaría filas. Un cursor sin sentido empieza desde el principio.",
            ],
          },
          {
            name: "sort",
            type: "string",
            note: [
              "newest (padrão), oldest, title ou acquired. Em acquired, as cópias sem data vêm por último: quem nunca anotou quando conseguiu uma não foi quem a conseguiu primeiro. O cursor pertence à ordem, então trocar de sort é começar de novo.",
              "newest (the default), oldest, title or acquired. Under acquired the undated copies come last: somebody who never recorded when they got one is not somebody who got it first. The cursor belongs to the order, so changing sort starts again.",
              "newest (por defecto), oldest, title o acquired. En acquired las copias sin fecha van al final: quien nunca anotó cuándo consiguió una no fue quien la consiguió primero. El cursor pertenece al orden, así que cambiar sort es empezar de nuevo.",
            ],
          },
          {
            name: "platform",
            type: "integer",
            note: [
              "Só as cópias dessa plataforma, pelo id do catálogo. O facet devolve o id em value e o nome em label: o nome é apresentação, e filtrar por ele seria filtrar por algo que muda de escrita.",
              "Only copies on that platform, by catalog id. The facet answers with the id in value and the name in label: the name is presentation, and filtering by it would mean filtering on something that gets spelled two ways.",
              "Solo las copias de esa plataforma, por id del catálogo. El facet devuelve el id en value y el nombre en label: el nombre es presentación, y filtrar por él sería filtrar por algo que cambia de escritura.",
            ],
          },
          {
            name: "medium",
            type: "string",
            note: [
              "PHYSICAL ou DIGITAL. Os filtros se somam com e, nunca com ou: medium e storefront juntos respondem o que atende aos dois.",
              "PHYSICAL or DIGITAL. Filters combine with and, never or: medium and storefront together answer what matches both.",
              "PHYSICAL o DIGITAL. Los filtros se suman con y, nunca con o: medium y storefront juntos responden lo que cumple ambos.",
            ],
          },
          {
            name: "ownership",
            type: "string",
            note: [
              "OWNED, SUBSCRIPTION, BORROWED, RENTED, SHARED ou PREVIOUSLY_OWNED.",
              "OWNED, SUBSCRIPTION, BORROWED, RENTED, SHARED or PREVIOUSLY_OWNED.",
              "OWNED, SUBSCRIPTION, BORROWED, RENTED, SHARED o PREVIOUSLY_OWNED.",
            ],
          },
          {
            name: "storefront",
            type: "string",
            note: [
              "Mesma lista do POST. Um valor fora dela é ignorado em vez de virar erro, para que um filtro nunca seja algo que alguém digitou.",
              "The same list the POST takes. A value outside it is ignored rather than refused, so a filter is never a value somebody typed.",
              "La misma lista del POST. Un valor fuera de ella se ignora en vez de dar error, para que un filtro nunca sea algo que alguien escribió.",
            ],
          },
          {
            name: "q",
            type: "string",
            note: [
              "Busca no título, na edição e na plataforma das cópias. Não passa pelo catálogo: é a prateleira que responde.",
              "Searches the copies' title, edition and platform. It does not reach the catalog: the shelf answers.",
              "Busca en el título, la edición y la plataforma de las copias. No pasa por el catálogo: responde el estante.",
            ],
          },
          {
            name: "facets",
            type: "integer",
            note: [
              'facets=1 traz as contagens por plataforma, mídia, posse e loja, e os totais. Cada facet é contado com os outros filtros aplicados e o seu próprio ignorado, então escolher uma plataforma não zera as demais e sempre há caminho de volta. Já os totais são do resultado filtrado, busca incluída: uma tela que mostra 22 cópias da Steam nunca diz "de 100 jogos". Eles separam duas perguntas parecidas: jogos que se tem mais de uma vez, e jogos que se tem em mais de uma plataforma. Quem tem dois discos iguais de PS5 conta na primeira e não na segunda.',
              'facets=1 brings the counts by platform, medium, ownership and storefront, and the totals. Each facet is counted with the other filters applied and its own ignored, so choosing a platform does not leave every other platform reading zero with no way back. The totals, by contrast, are about the filtered result, search included: a screen showing 22 Steam copies never says "of 100 games". They keep two similar questions apart: games owned more than once, and games owned on more than one platform. Somebody with two identical PS5 discs counts in the first and not in the second.',
              'facets=1 trae los conteos por plataforma, medio, posesión y tienda, y los totales. Cada facet se cuenta con los demás filtros aplicados y el propio ignorado, así que elegir una plataforma no deja las otras en cero y siempre hay vuelta atrás. Los totales, en cambio, son del resultado filtrado, búsqueda incluida: una pantalla que muestra 22 copias de Steam nunca dice "de 100 juegos". Separan dos preguntas parecidas: juegos que se tienen más de una vez, y juegos que se tienen en más de una plataforma. Quien tiene dos discos iguales de PS5 cuenta en la primera y no en la segunda.',
            ],
          },
          {
            name: "group",
            type: "string",
            note: [
              "platform, medium, ownership ou storefront. Traz group_counts: o tamanho de cada grupo no resultado inteiro, e não na página. Uma prateleira com 40 cópias da Steam diz 40 enquanto mostra as primeiras 24, e continua dizendo 40 depois de carregar mais. Respeita todos os filtros, inclusive o próprio: com medium=PHYSICAL, um grupo Steam de 5 cópias físicas diz 5, e não as 25 que existem.",
              "platform, medium, ownership or storefront. Brings group_counts: how large each group is across the whole result rather than the page. A shelf of 40 Steam copies says 40 while the first 24 are on screen, and still says 40 after loading more. It respects every filter, including its own: under medium=PHYSICAL a Steam group of 5 physical copies says 5, not the 25 that exist.",
              "platform, medium, ownership o storefront. Trae group_counts: el tamaño de cada grupo en todo el resultado, no en la página. Un estante con 40 copias de Steam dice 40 mientras muestra las primeras 24, y sigue diciendo 40 después de cargar más. Respeta todos los filtros, incluido el propio: con medium=PHYSICAL, un grupo Steam de 5 copias físicas dice 5 y no las 25 que existen.",
            ],
          },
        ],
        example: `{
  "data": [
    {
      "id": "0f0b8e2c-…",
      "igdb_id": 14593,
      "game_slug": "hollow-knight",
      "platform_name": "Nintendo Switch",
      "medium": "PHYSICAL",
      "acquired_on": "2024-03-02"
    }
  ],
  "page": { "size": 24, "has_more": true },
  "next_cursor": "WyIyMDI2LTA5LTI3…"
}`,
        summary: [
          "As cópias do dono, de página em página: o que ele tem, ou a que tem acesso. Uma jornada aponta para a cópia em que foi jogada. Com game, responde as cópias daquele jogo inteiras e sem cursor, que é o que a página de um jogo pergunta.",
          "The owner's copies, a page at a time: what they own, or have access to. A run points at the copy it was played on. With game, it answers that one game's copies whole and without a cursor, which is what a game's page asks.",
          "Las copias del dueño, de página en página: lo que tiene, o a lo que tiene acceso. Un recorrido apunta a la copia en que se jugó. Con game, responde las copias de ese juego enteras y sin cursor, que es lo que pregunta la página de un juego.",
        ],
      },
      {
        method: "POST",
        path: "/api/v1/library/copies",
        scope: "library.write",
        bucket: "write",
        summary: [
          "Registra uma cópia, encontra a que já corresponde, ou altera uma existente enviando id. Tudo além do jogo é opcional: 'joguei no PS5' é uma linha com a plataforma e mais nada. `created` diz o que aconteceu, e `duplicate: true` força uma segunda cópia igual.",
          'Records a copy, or changes one by sending id. Everything but the game is optional: "I played it on PS5" is a row with a platform and nothing else. Answers 201.',
          "Registra una copia, encuentra la que ya corresponde, o cambia una enviando id. Todo salvo el juego es opcional: «lo jugué en PS5» es una fila con la plataforma y nada más. `created` dice qué pasó, y `duplicate: true` fuerza una segunda copia igual.",
        ],
        body: [
          { name: "igdb_id", type: "integer", required: true, note: GAME_ID },
          {
            name: "game_slug",
            type: "string",
            required: true,
            note: GAME_SLUG,
          },
          {
            name: "id",
            type: "string",
            note: [
              "A cópia a alterar. Sem ele, cria outra.",
              "The copy to change. Without it, another is made.",
              "La copia a cambiar. Sin él, se crea otra.",
            ],
          },
          {
            name: "platform_id",
            type: "integer",
            note: [
              "O id da plataforma no catálogo.",
              "The platform's catalog id.",
              "El id de la plataforma en el catálogo.",
            ],
          },
          { name: "platform_name", type: "string", note: upTo(120) },
          {
            name: "storefront",
            type: "string",
            note: [
              "STEAM, PLAYSTATION, NINTENDO, XBOX, GOG, EPIC, ITCH, NUUVEM, BATTLE_NET, UBISOFT, EA, AMAZON, HUMBLE, GOOGLE_PLAY, APP_STORE, RETAIL ou OTHER.",
              "STEAM, PLAYSTATION, NINTENDO, XBOX, GOG, EPIC, ITCH, NUUVEM, BATTLE_NET, UBISOFT, EA, AMAZON, HUMBLE, GOOGLE_PLAY, APP_STORE, RETAIL or OTHER.",
              "STEAM, PLAYSTATION, NINTENDO, XBOX, GOG, EPIC, ITCH, NUUVEM, BATTLE_NET, UBISOFT, EA, AMAZON, HUMBLE, GOOGLE_PLAY, APP_STORE, RETAIL u OTHER.",
            ],
          },
          {
            name: "ownership",
            type: "string",
            note: [
              "OWNED, SUBSCRIPTION, BORROWED, RENTED, SHARED ou PREVIOUSLY_OWNED.",
              "OWNED, SUBSCRIPTION, BORROWED, RENTED, SHARED or PREVIOUSLY_OWNED.",
              "OWNED, SUBSCRIPTION, BORROWED, RENTED, SHARED o PREVIOUSLY_OWNED.",
            ],
          },
          {
            name: "medium",
            type: "string",
            note: [
              "PHYSICAL ou DIGITAL.",
              "PHYSICAL or DIGITAL.",
              "PHYSICAL o DIGITAL.",
            ],
          },
          { name: "edition", type: "string", note: upTo(120) },
          { name: "region", type: "string", note: upTo(60) },
          { name: "note", type: "string", note: upTo(300) },
          { name: "acquired_on", type: "string", note: DATE },
        ],
      },
    ],
  },
  {
    slug: "reviews",
    title: ["Avaliações", "Reviews", "Reseñas"],
    blurb: [
      "As avaliações do dono.",
      "The owner's reviews.",
      "Las reseñas del dueño.",
    ],
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/reviews/summary",
        scope: "reviews.read",
        bucket: "read",
        summary: [
          "Índice dos próprios registros por jogo e total de jornadas.",
          "Own entries grouped by game and journey count.",
          "Índice de registros propios por juego y total de recorridos.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/reviews/{id}",
        scope: "reviews.read",
        bucket: "read",
        summary: [
          "Uma avaliação visível, autor e contexto de interação. Aceita UUID ou id público, sem exigir sessão. context.standing (o nível do autor: level, xp e de onde ele veio) está descontinuado: o uloggd não mostra mais níveis desde 21 de outubro de 2026, e o campo continua só por compatibilidade até sair na v2.",
          "A visible review, its author and interaction context. Accepts UUID or public id without requiring a session. context.standing (the author's level: level, xp and where it came from) is deprecated: uloggd has not shown levels since 21 October 2026, and the field remains only for compatibility until it is removed in v2.",
          "Una reseña visible, autor y contexto de interacción. Acepta UUID o id público sin exigir sesión. context.standing (el nivel del autor: level, xp y de dónde vino) está obsoleto: uloggd ya no muestra niveles desde el 21 de octubre de 2026, y el campo sigue solo por compatibilidad hasta salir en la v2.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/search/reviews",
        scope: "reviews.read",
        bucket: "read",
        summary: [
          "Avaliações visíveis, 20 por página. q busca texto e jornada; sort: recent, oldest ou rating; page: 1 a 100.",
          "Visible reviews, 20 per page. q searches text and journey; sort: recent, oldest or rating; page: 1 to 100.",
          "Reseñas visibles, 20 por página. q busca texto y recorrido; sort: recent, oldest o rating; page: 1 a 100.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/reviews",
        scope: "reviews.read",
        bucket: "read",
        query: [
          { name: "page", type: "integer", note: PAGE_1000 },
          {
            name: "game",
            type: "integer",
            note: [
              "Filtra por id de jogo.",
              "Filter by game id.",
              "Filtra por id de juego.",
            ],
          },
          {
            name: "limit",
            type: "integer",
            note: [
              "1 a 1000, padrão 50.",
              "1 to 1000, default 50.",
              "1 a 1000, predeterminado 50.",
            ],
          },
        ],
        summary: [
          "As avaliações do dono, mais recentes primeiro.",
          "The owner's reviews, newest first.",
          "Las reseñas del dueño, las más recientes primero.",
        ],
      },
      {
        method: "POST",
        path: "/api/v1/reviews",
        scope: "reviews.write",
        bucket: "write",
        summary: [
          "Escreve uma avaliação. Responde 201.",
          "Write a review. Answers 201.",
          "Escribe una reseña. Responde 201.",
        ],
        body: [
          { name: "igdb_id", type: "integer", required: true, note: GAME_ID },
          {
            name: "game_slug",
            type: "string",
            required: true,
            note: GAME_SLUG,
          },
          {
            name: "content",
            type: "string",
            note: [
              "Markdown, até 5000 caracteres.",
              "Markdown, up to 5000 characters.",
              "Markdown, hasta 5000 caracteres.",
            ],
          },
          { name: "title", type: "string", note: upTo(80) },
          {
            name: "rating",
            type: "integer",
            note: ["De 0 a 100.", "0 to 100.", "De 0 a 100."],
          },
          {
            name: "rating_mode",
            type: "string",
            note: [
              "stars_5, level_5, score_10, score_100 ou recommend.",
              "stars_5, level_5, score_10, score_100 or recommend.",
              "stars_5, level_5, score_10, score_100 o recommend.",
            ],
          },
          { name: "visibility", type: "string", note: VISIBILITY },
          {
            name: "contains_spoilers",
            type: "boolean",
            note: [
              "Padrão: false.",
              "Defaults to false.",
              "Por defecto: false.",
            ],
          },
          {
            name: "platform",
            type: "string",
            note: [
              "Onde foi jogado.",
              "Where it was played.",
              "Dónde se jugó.",
            ],
          },
          { name: "started_on", type: "date", note: DATE },
          { name: "finished_on", type: "date", note: DATE },
          {
            name: "journey_id",
            type: "string",
            note: [
              "A jornada que esta avaliação fecha. Tem de ser uma jornada sua e do mesmo jogo.",
              "The journey this review closes. It has to be your own journey, on the same game.",
              "El recorrido que esta reseña cierra. Debe ser un recorrido tuyo y del mismo juego.",
            ],
          },
          {
            name: "aspects",
            type: "array",
            note: join(
              [
                "As partes pontuadas, até 8, no máximo 5 delas com custom verdadeiro, cada uma com label (de 1 a 32 caracteres), rating (de 0 a 100) e um note opcional. São escritas na mesma transação da avaliação, então nunca existe uma avaliação com metade delas. note é",
                "The scored parts, up to 8, at most 5 of them with custom true, each with a label (1 to 32 characters), a rating (0 to 100) and an optional note. They are written in the same transaction as the review, so a review never exists with half of them attached. note is",
                "Las partes puntuadas, hasta 8, como máximo 5 de ellas con custom verdadero, cada una con label (de 1 a 32 caracteres), rating (de 0 a 100) y un note opcional. Se escriben en la misma transacción que la reseña, así que nunca existe una reseña con la mitad de ellas. note es",
              ],
              caption("aspect"),
              [
                "Um note vazio é nenhum.",
                "An empty note is none.",
                "Un note vacío es ninguno.",
              ],
            ),
          },
        ],
      },
      {
        method: "PATCH",
        path: "/api/v1/reviews/{id}",
        scope: "reviews.write",
        bucket: "write",
        summary: [
          "Altera uma avaliação. Aceita os mesmos campos do POST, sem igdb_id nem game_slug. O que não for enviado mantém o valor, com uma exceção: aspects é reescrito inteiro, porque as partes só fazem sentido como um conjunto. comments_scope aceita EVERYONE, FOLLOWERS ou NOBODY e decide quem pode responder.",
          "Change a review. It takes the same fields as the POST, without igdb_id or game_slug. Anything left out keeps its value, with one exception: aspects is rewritten whole, because the parts only mean anything as a set. comments_scope takes EVERYONE, FOLLOWERS or NOBODY and decides who may reply.",
          "Cambia una reseña. Acepta los mismos campos que el POST, sin igdb_id ni game_slug. Lo que no se envía mantiene su valor, con una excepción: aspects se reescribe entero, porque las partes solo significan algo como conjunto. comments_scope acepta EVERYONE, FOLLOWERS o NOBODY y decide quién puede responder.",
        ],
      },
      {
        method: "DELETE",
        path: "/api/v1/reviews/{id}",
        scope: "reviews.write",
        bucket: "write",
        summary: [
          "Remove uma avaliação.",
          "Remove a review.",
          "Elimina una reseña.",
        ],
      },
    ],
  },
  {
    slug: "journal",
    title: ["Diário", "Journal", "Diario"],
    blurb: [
      "Sessões, e as jornadas que as agrupam. Uma jornada é uma passagem por um jogo.",
      "Sessions, and the journeys that group them. A journey is one passage through a game.",
      "Sesiones, y los recorridos que las agrupan. Un recorrido es un paso por un juego.",
    ],
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/journal/entries",
        scope: "journal.read",
        bucket: "read",
        query: [
          {
            name: "game",
            type: "integer",
            note: [
              "Filtra por id de jogo.",
              "Filter by game id.",
              "Filtra por id de juego.",
            ],
          },
          {
            name: "limit",
            type: "integer",
            note: [
              "1 a 1000, padrão 50.",
              "1 to 1000, default 50.",
              "1 a 1000, predeterminado 50.",
            ],
          },
        ],
        summary: [
          "Sessões registradas, as jogadas mais recentes primeiro.",
          "Logged sessions, most recently played first.",
          "Sesiones registradas, las jugadas más recientes primero.",
        ],
      },
      {
        method: "POST",
        path: "/api/v1/journal/entries",
        scope: "journal.write",
        bucket: "write",
        summary: join(
          [
            "Registra uma sessão. Responde 201.",
            "Log a session. Answers 201.",
            "Registra una sesión. Responde 201.",
          ],
          beforeRelease(SESSION_DATE_FIELDS),
        ),
        body: [
          { name: "igdb_id", type: "integer", required: true, note: GAME_ID },
          {
            name: "game_slug",
            type: "string",
            required: true,
            note: GAME_SLUG,
          },
          {
            name: "played_on",
            type: "date",
            note: [
              "AAAA-MM-DD. Padrão: hoje.",
              "YYYY-MM-DD. Defaults to today.",
              "AAAA-MM-DD. Por defecto: hoy.",
            ],
          },
          {
            name: "ended_on",
            type: "date",
            note: [
              "Para uma sessão que atravessa dias.",
              "For a session spanning days.",
              "Para una sesión que cruza días.",
            ],
          },
          {
            name: "minutes",
            type: "integer",
            note: ["De 0 a 100000.", "0 to 100000.", "De 0 a 100000."],
          },
          { name: "note", type: "string", note: JOURNAL_NOTE },
          { name: "visibility", type: "string", note: VISIBILITY },
          {
            name: "marks_start",
            type: "boolean",
            note: [
              "Esta sessão começou o jogo.",
              "This session started the game.",
              "Esta sesión empezó el juego.",
            ],
          },
          {
            name: "marks_finish",
            type: "boolean",
            note: [
              "Esta sessão terminou o jogo.",
              "This session finished it.",
              "Esta sesión lo terminó.",
            ],
          },
          {
            name: "started_at",
            type: "string",
            note: [
              "A hora em que a sessão começou, HH:MM ou HH:MM:SS. Opcional: um dia inteiro também é uma sessão.",
              "The time of day the session began, HH:MM or HH:MM:SS. Optional: a whole day is a session too.",
              "La hora en que empezó la sesión, HH:MM o HH:MM:SS. Opcional: un día entero también es una sesión.",
            ],
          },
          {
            name: "journey_id",
            type: "string",
            note: [
              "A jornada a que esta sessão pertence. Tem de ser uma jornada sua e do mesmo jogo; sem ela a sessão fica solta.",
              "The journey this session belongs to. It has to be your own journey, on the same game; without it the session stands loose.",
              "El recorrido al que pertenece esta sesión. Debe ser un recorrido tuyo y del mismo juego; sin él la sesión queda suelta.",
            ],
          },
          {
            name: "comments_scope",
            type: "string",
            note: [
              "Quem pode responder: EVERYONE, FOLLOWERS ou NOBODY.",
              "Who may reply: EVERYONE, FOLLOWERS or NOBODY.",
              "Quién puede responder: EVERYONE, FOLLOWERS o NOBODY.",
            ],
          },
        ],
      },
      {
        method: "PATCH",
        path: "/api/v1/journal/entries/{id}",
        scope: "journal.write",
        bucket: "write",
        summary: join(
          [
            "Altera uma sessão. Aceita os mesmos campos do POST, sem igdb_id nem game_slug, e mais dois que só fazem sentido depois que a sessão existe.",
            "Change a session. It takes the same fields as the POST, without igdb_id or game_slug, plus two that only make sense once the session exists.",
            "Cambia una sesión. Acepta los mismos campos que el POST, sin igdb_id ni game_slug, y dos más que solo tienen sentido una vez que la sesión existe.",
          ],
          beforeRelease(SESSION_DATE_FIELDS),
          [
            "Só as datas que mudam são conferidas: uma sessão que já tinha data anterior ao lançamento continua aceitando mudanças em todo o resto.",
            "Only the dates that change are checked: a session already dated before the release still takes changes to everything else.",
            "Solo se comprueban las fechas que cambian: una sesión que ya tenía fecha anterior al lanzamiento sigue aceptando cambios en todo lo demás.",
          ],
        ),
        body: [
          {
            name: "sensitive",
            type: "boolean",
            note: [
              "Esconde as imagens atrás de um aviso. Desligar isso não apaga o registro de uma marca automática: é o que deixa a decisão revisável depois.",
              "Hides the images behind a warning. Turning it off does not erase the record of an automatic mark: that is what leaves the decision reviewable afterwards.",
              "Esconde las imágenes tras un aviso. Apagarlo no borra el registro de una marca automática: es lo que deja la decisión revisable después.",
            ],
          },
          {
            name: "image_order",
            type: "array",
            note: [
              "Os ids das imagens da sessão, na ordem em que devem aparecer, até 12. As imagens em si entram pelo site; aqui só se ordena o que já está lá.",
              "The ids of the session's images, in the order they should appear, up to 12. The images themselves are added on the website; this only orders what is already there.",
              "Los ids de las imágenes de la sesión, en el orden en que deben aparecer, hasta 12. Las imágenes entran por el sitio; aquí solo se ordena lo que ya está.",
            ],
          },
        ],
      },
      {
        method: "DELETE",
        path: "/api/v1/journal/entries/{id}",
        scope: "journal.write",
        bucket: "write",
        summary: [
          "Remove uma sessão.",
          "Remove a session.",
          "Elimina una sesión.",
        ],
      },
      {
        method: "PUT",
        path: "/api/v1/journal/days",
        scope: "journal.write",
        bucket: "write",
        summary: join(
          [
            "Marca vários dias de uma vez como jogados, sem descrever nenhum deles. É o traço no calendário: um dia já coberto por uma sessão é deixado como está, e added conta o que mudou, não o que foi pedido.",
            "Mark several days at once as played, without describing any of them. It is the stroke across the calendar: a day already covered by a session is left alone, and added counts what changed rather than what was asked for.",
            "Marca varios días de una vez como jugados, sin describir ninguno. Es el trazo en el calendario: un día ya cubierto por una sesión se deja como está, y added cuenta lo que cambió, no lo que se pidió.",
          ],
          beforeRelease(["days", "days", "days"]),
          [
            "Um só dia assim recusa o pedido inteiro.",
            "A single such day refuses the whole request.",
            "Un solo día así rechaza toda la petición.",
          ],
        ),
        body: [
          { name: "igdb_id", type: "integer", required: true, note: GAME_ID },
          {
            name: "game_slug",
            type: "string",
            required: true,
            note: GAME_SLUG,
          },
          {
            name: "days",
            type: "array",
            required: true,
            note: [
              "De 1 a 366 datas como YYYY-MM-DD. Nenhuma pode estar no futuro.",
              "1 to 366 dates as YYYY-MM-DD. None of them may be in the future.",
              "De 1 a 366 fechas como YYYY-MM-DD. Ninguna puede estar en el futuro.",
            ],
          },
          {
            name: "journey_id",
            type: "string",
            note: [
              "A jornada a que os dias pertencem. Sem ela, ficam soltos.",
              "The journey the days belong to. Without it, they stand loose.",
              "El recorrido al que pertenecen los días. Sin él, quedan sueltos.",
            ],
          },
        ],
        example: `{
  "data": { "igdb_id": 14593, "days": ["2026-09-01", "2026-09-02"], "added": 1 }
}`,
      },
      {
        method: "DELETE",
        path: "/api/v1/journal/days",
        scope: "journal.write",
        bucket: "write",
        summary: [
          "Apaga as sessões que cobrem esses dias. Vai por parâmetro e não por corpo, porque um DELETE com corpo não atravessa toda intermediária.",
          "Remove the sessions covering those days. It goes by parameter rather than by body, because a DELETE with a body does not survive every intermediary.",
          "Elimina las sesiones que cubren esos días. Va por parámetro y no por cuerpo, porque un DELETE con cuerpo no atraviesa a todo intermediario.",
        ],
        query: [
          { name: "igdb_id", type: "integer", required: true, note: GAME_ID },
          {
            name: "days",
            type: "string",
            required: true,
            note: [
              "As datas separadas por vírgula, de 1 a 366.",
              "The dates separated by commas, 1 to 366 of them.",
              "Las fechas separadas por comas, de 1 a 366.",
            ],
          },
          {
            name: "journey_id",
            type: "string",
            note: [
              "Limita a remoção às sessões dessa jornada.",
              "Limits the removal to that journey's sessions.",
              "Limita la eliminación a las sesiones de ese recorrido.",
            ],
          },
        ],
      },
      {
        method: "GET",
        path: "/api/v1/journal/entries/{id}",
        scope: "journal.read",
        bucket: "read",
        summary: [
          "Um registro visível, autor, galeria e contexto de interação, e events, o que aconteceu durante a sessão, em ordem. Um evento SHOT traz screenshot_public_id, image_url e screenshot_kind (shot ou clip, null quando quem lê não pode ver o item); num clip, image_url é o pôster, e vêm também video_url e duration_ms. contains_spoilers e sensitive são as marcas do próprio item, separadas das da sessão (null quando quem lê não pode vê-lo): um item marcado numa sessão sem marcas fica atrás do seu aviso, sem prévia. context.standing (o nível do autor: level, xp e de onde ele veio) está descontinuado: o uloggd não mostra mais níveis desde 21 de outubro de 2026, e o campo continua só por compatibilidade até sair na v2.",
          "A visible entry, author, gallery and interaction context, and events, what happened during the session, in order. A SHOT event carries screenshot_public_id, image_url and screenshot_kind (shot or clip, null when the reader may not see the item); on a clip, image_url is the poster, and video_url and duration_ms come too. contains_spoilers and sensitive are the item's own marks, apart from the session's (null when the reader may not see it): an item marked inside an unmarked session stays behind its warning, with no preview. context.standing (the author's level: level, xp and where it came from) is deprecated: uloggd has not shown levels since 21 October 2026, and the field remains only for compatibility until it is removed in v2.",
          "Una entrada visible, autor, galería y contexto de interacción, y events, lo que pasó durante la sesión, en orden. Un evento SHOT trae screenshot_public_id, image_url y screenshot_kind (shot o clip, null cuando quien lee no puede ver el elemento); en un clip, image_url es el póster, y vienen también video_url y duration_ms. contains_spoilers y sensitive son las marcas del propio elemento, aparte de las de la sesión (null cuando quien lee no puede verlo): un elemento marcado en una sesión sin marcas queda tras su aviso, sin vista previa. context.standing (el nivel del autor: level, xp y de dónde vino) está obsoleto: uloggd ya no muestra niveles desde el 21 de octubre de 2026, y el campo sigue solo por compatibilidad hasta salir en la v2.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/journal/journeys/{id}",
        scope: "journal.read",
        bucket: "read",
        summary: [
          "Metadados públicos de uma jornada e quantidade de sessões públicas, e shots: os primeiros 24 shots e clips que a jornada reivindica por um evento SHOT numa das suas sessões, na ordem em que foram tirados e cada um uma vez só, mesmo reivindicado mais de uma vez, com at (a primeira reivindicação), kind (shot ou clip) e, num clip, o pôster em image_url e o vídeo (video_url, video_container, video_codec, audio_codec, duration_ms, frame_rate e video_bytes); e moment_count, quantos ela reivindica ao todo entre os que quem lê pode ver. standing (o nível do autor: level, xp e de onde ele veio) está descontinuado: o uloggd não mostra mais níveis desde 21 de outubro de 2026, e o campo continua só por compatibilidade até sair na v2.",
          "Public journey metadata and public session count, and shots: the first 24 shots and clips the journey claims through a SHOT event on one of its sessions, in the order they were taken and each once, however often it was claimed, with at (its first claim), kind (shot or clip) and, on a clip, the poster in image_url and the video (video_url, video_container, video_codec, audio_codec, duration_ms, frame_rate and video_bytes); and moment_count, how many it claims in all among those the reader may see. standing (the author's level: level, xp and where it came from) is deprecated: uloggd has not shown levels since 21 October 2026, and the field remains only for compatibility until it is removed in v2.",
          "Metadatos públicos de un recorrido y cantidad de sesiones públicas, y shots: los primeros 24 shots y clips que el recorrido reclama por un evento SHOT en una de sus sesiones, en el orden en que se tomaron y cada uno una sola vez, aunque se haya reclamado más de una, con at (su primera reclamación), kind (shot o clip) y, en un clip, el póster en image_url y el video (video_url, video_container, video_codec, audio_codec, duration_ms, frame_rate y video_bytes); y moment_count, cuántos reclama en total entre los que quien lee puede ver. standing (el nivel del autor: level, xp y de dónde vino) está obsoleto: uloggd ya no muestra niveles desde el 21 de octubre de 2026, y el campo sigue solo por compatibilidad hasta salir en la v2.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/journal/journeys/{id}/entries",
        scope: "journal.read",
        bucket: "read",
        summary: [
          "Sessões visíveis de uma jornada, 40 por página, com imagens e resumo, e reviews, as três avaliações mais recentes da jornada; e, para as sessões da página, reactions (like_count, liked_by_viewer, comment_count), moments (até 12 por sessão dos shots e clips que um evento SHOT nela reivindica, na ordem em que foram tirados: public_id, image_url, thumbnail_url, contains_spoilers, sensitive, kind e, num clip, duration_ms e video_url, uma URL absoluta como image_url) e moment_counts (quantos ela reivindica ao todo entre os que quem lê pode ver), cada um indexado pelo id da sessão. reactions traz todas as sessões da página; uma sessão sem nenhum momento que quem lê possa ver fica fora de moments e de moment_counts, em vez de vir com [] ou 0. page: 1 a 1000.",
          "Visible journey sessions, 40 per page, with images and summary, and reviews, the journey's three latest reviews; and, for the page's sessions, reactions (like_count, liked_by_viewer, comment_count), moments (up to 12 per session of the shots and clips a SHOT event on it claims, in the order they were taken: public_id, image_url, thumbnail_url, contains_spoilers, sensitive, kind and, on a clip, duration_ms and video_url, an absolute URL like image_url) and moment_counts (how many it claims in all among those the reader may see), each keyed by the session's id. reactions has every session of the page; a session with no moment the reader may see is left out of moments and moment_counts, rather than given [] or 0. page: 1 to 1000.",
          "Sesiones visibles de un recorrido, 40 por página, con imágenes y resumen, y reviews, las tres reseñas más recientes del recorrido; y, para las sesiones de la página, reactions (like_count, liked_by_viewer, comment_count), moments (hasta 12 por sesión de los shots y clips que un evento SHOT en ella reclama, en el orden en que se tomaron: public_id, image_url, thumbnail_url, contains_spoilers, sensitive, kind y, en un clip, duration_ms y video_url, una URL absoluta como image_url) y moment_counts (cuántos reclama en total entre los que quien lee puede ver), cada uno indexado por el id de la sesión. reactions trae todas las sesiones de la página; una sesión sin ningún momento que quien lee pueda ver queda fuera de moments y de moment_counts, en vez de venir con [] o 0. page: 1 a 1000.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/journal/journeys",
        scope: "journal.read",
        bucket: "read",
        query: [
          {
            name: "game",
            type: "integer",
            note: [
              "Filtra por id de jogo.",
              "Filter by game id.",
              "Filtra por id de juego.",
            ],
          },
          {
            name: "limit",
            type: "integer",
            note: [
              "1 a 1000, padrão 50.",
              "1 to 1000, default 50.",
              "1 a 1000, predeterminado 50.",
            ],
          },
        ],
        summary: [
          "As jornadas do dono.",
          "The owner's journeys.",
          "Los recorridos del dueño.",
        ],
      },
      {
        method: "POST",
        path: "/api/v1/journal/journeys",
        scope: "journal.write",
        bucket: "write",
        summary: [
          "Abre uma jornada num jogo. Responde 201.",
          "Start a journey through a game. Answers 201.",
          "Abre un recorrido en un juego. Responde 201.",
        ],
        body: [
          { name: "igdb_id", type: "integer", required: true, note: GAME_ID },
          {
            name: "game_slug",
            type: "string",
            required: true,
            note: GAME_SLUG,
          },
          {
            name: "title",
            type: "string",
            required: true,
            note: upTo(120),
          },
        ],
      },
      {
        method: "PATCH",
        path: "/api/v1/journal/journeys/{id}",
        scope: "journal.write",
        bucket: "write",
        summary: [
          "Renomeia uma jornada, ou diz que tipo de jornada ela foi. Um campo de cada vez: o que não vier no corpo fica como está, e o que vier em clear fica vazio. Terminar antes de começar é recusado.",
          "Renames a run, or says what kind of run it was. One field at a time: what the body leaves out stays as it is, and what clear names is emptied. Finishing before starting is refused.",
          "Renombra un recorrido, o dice qué tipo de recorrido fue. Un campo por vez: lo que el cuerpo omite queda como está, y lo que clear nombra queda vacío. Terminar antes de empezar se rechaza.",
        ],
        body: [
          { name: "title", type: "string", note: upTo(120) },
          {
            name: "status",
            type: "string",
            note: [
              "PLANNED, PLAYING, ON_HOLD, COMPLETED ou DROPPED. É o estado da jornada, não o do jogo.",
              "PLANNED, PLAYING, ON_HOLD, COMPLETED or DROPPED. It is the run's state, not the game's.",
              "PLANNED, PLAYING, ON_HOLD, COMPLETED o DROPPED. Es el estado del recorrido, no el del juego.",
            ],
          },
          { name: "started_on", type: "string", note: DATE },
          { name: "finished_on", type: "string", note: DATE },
          {
            name: "library_entry_id",
            type: "string",
            note: [
              "A cópia em que esta jornada foi jogada.",
              "The copy this run was played on.",
              "La copia en que se jugó este recorrido.",
            ],
          },
          {
            name: "replay",
            type: "boolean",
            note: [
              "Se o jogo já tinha sido jogado antes desta.",
              "Whether the game had been played before this one.",
              "Si el juego ya se había jugado antes de este.",
            ],
          },
          {
            name: "mastered",
            type: "boolean",
            note: [
              "Se a platina ou os 100% saíram nesta jornada.",
              "Whether the platinum or the 100% came out of this run.",
              "Si la platina o el 100% salieron de este recorrido.",
            ],
          },
          { name: "difficulty", type: "string", note: upTo(80) },
          { name: "progress", type: "string", note: upTo(160) },
          {
            name: "clear",
            type: "array",
            note: [
              "Campos a esvaziar: status, started_on, finished_on, difficulty, progress, replay, mastered ou library_entry_id. Um campo não pode vir com valor e em clear ao mesmo tempo.",
              "Fields to empty: status, started_on, finished_on, difficulty, progress, replay, mastered or library_entry_id. A field cannot carry a value and be in clear at once.",
              "Campos a vaciar: status, started_on, finished_on, difficulty, progress, replay, mastered o library_entry_id. Un campo no puede llevar un valor y estar en clear a la vez.",
            ],
          },
        ],
      },
      {
        method: "DELETE",
        path: "/api/v1/journal/journeys/{id}",
        scope: "journal.write",
        bucket: "write",
        summary: [
          "Remove uma jornada.",
          "Remove a journey.",
          "Elimina un recorrido.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/journal/sessions",
        scope: "journal.read",
        bucket: "read",
        summary: [
          "A sessão aberta do dono, com o jogo e os eventos dela. Responde data: null quando não há nenhuma.",
          "The owner's open session, with its game and its events. Answers data: null when there is none.",
          "La sesión abierta del dueño, con su juego y sus eventos. Responde data: null cuando no hay ninguna.",
        ],
      },
      {
        method: "POST",
        path: "/api/v1/journal/sessions",
        scope: "journal.write",
        bucket: "write",
        summary: join(
          [
            "Abre uma sessão. Uma por conta: responde 409 quando já existe outra aberta. Responde 201. A sessão tem a data de hoje em UTC.",
            "Opens a session. One per account: answers 409 when another is already open. Answers 201. The session is dated today, in UTC.",
            "Abre una sesión. Una por cuenta: responde 409 cuando ya hay otra abierta. Responde 201. La sesión tiene la fecha de hoy en UTC.",
          ],
          beforeRelease(["igdb_id", "igdb_id", "igdb_id"]),
        ),
        body: [
          { name: "igdb_id", type: "integer", required: true, note: GAME_ID },
          {
            name: "game_slug",
            type: "string",
            required: true,
            note: GAME_SLUG,
          },
          {
            name: "journey_id",
            type: "string",
            note: [
              "Liga a sessão a uma jornada sua.",
              "Attaches the session to a journey of yours.",
              "Vincula la sesión a un recorrido tuyo.",
            ],
          },
          { name: "visibility", type: "string", note: VISIBILITY },
        ],
      },
      {
        method: "POST",
        path: "/api/v1/journal/sessions/{id}/events",
        scope: "journal.write",
        bucket: "write",
        summary: [
          "Anota algo que aconteceu na sessão aberta. Só acrescenta: um evento não se edita. Responde 201.",
          "Notes something that happened in the open session. Append only: an event is not edited. Answers 201.",
          "Anota algo que pasó en la sesión abierta. Solo agrega: un evento no se edita. Responde 201.",
        ],
        body: [
          {
            name: "kind",
            type: "string",
            required: true,
            note: [
              "NOTE, PROGRESS, SHOT ou STOP. NOTE e STOP pedem body, PROGRESS pede marker, SHOT pede screenshot_id.",
              "NOTE, PROGRESS, SHOT or STOP. NOTE and STOP need body, PROGRESS needs marker, SHOT needs screenshot_id.",
              "NOTE, PROGRESS, SHOT o STOP. NOTE y STOP piden body, PROGRESS pide marker, SHOT pide screenshot_id.",
            ],
          },
          { name: "body", type: "string", note: upTo(500) },
          { name: "marker", type: "string", note: upTo(80) },
          {
            name: "screenshot_id",
            type: "string",
            note: [
              "Um shot ou clip seu, da sua galeria.",
              "A shot or clip of yours, from your gallery.",
              "Un shot o clip tuyo, de tu galería.",
            ],
          },
        ],
      },
      {
        method: "PATCH",
        path: "/api/v1/journal/sessions/{id}",
        scope: "journal.write",
        bucket: "write",
        summary: [
          "Encerra a sessão, que é o que a transforma em registro. Sem minutos, vale o tempo corrido, limitado a 16 horas.",
          "Closes the session, which is what turns it into an entry. With no minutes, the elapsed time counts, capped at 16 hours.",
          "Cierra la sesión, que es lo que la convierte en registro. Sin minutos, vale el tiempo corrido, limitado a 16 horas.",
        ],
        body: [
          {
            name: "minutes",
            type: "integer",
            note: [
              "De 0 a 100000. O relógio conta, você confirma.",
              "0 to 100000. The clock counts, you confirm.",
              "De 0 a 100000. El reloj cuenta, tú confirmas.",
            ],
          },
          { name: "note", type: "string", note: JOURNAL_NOTE },
          {
            name: "marks_finish",
            type: "boolean",
            note: [
              "Marca que o jogo terminou nesta sessão.",
              "Marks that the game was finished in this session.",
              "Marca que el juego terminó en esta sesión.",
            ],
          },
        ],
      },
      {
        method: "DELETE",
        path: "/api/v1/journal/sessions/{id}",
        scope: "journal.write",
        bucket: "write",
        summary: [
          "Descarta uma sessão aberta que não registrou nada. Responde 409 quando já tem eventos: aí o caminho é encerrar.",
          "Discards an open session that recorded nothing. Answers 409 once it has events: closing is the way out then.",
          "Descarta una sesión abierta que no registró nada. Responde 409 cuando ya tiene eventos: entonces el camino es cerrar.",
        ],
      },
    ],
  },
  {
    slug: "lists",
    title: ["Listas", "Lists", "Listas"],
    blurb: [
      "Coleções, rankings, tierlists (em faixas ou em pirâmide) e cartelas de bingo, e os jogos dentro deles.",
      "Collections, rankings, tier lists (in rows or as a pyramid) and bingo cards, and the games in them.",
      "Colecciones, rankings, tierlists (en filas o en pirámide) y cartones de bingo, y los juegos que contienen.",
    ],
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/lists/{id}/tiers",
        scope: "lists.read",
        bucket: "read",
        summary: [
          "O quadro de uma tierlist visível, com capas: tierShape (ROWS ou PYRAMID), tiers (id, label, color, position e capacity: numa pirâmide, k para a k-ésima faixa, contada por position e depois id; null em faixas, que não têm limite), items (cada jogo com tierId e position), pool e rankedCount. Ao contrário do resto da v1, esta resposta é em camelCase. pool=1 inclui, para quem edita, os jogos da própria biblioteca que não estão no quadro, e então cada item traz também fromCatalog: verdadeiro para um jogo posto a partir do catálogo, fora das bibliotecas de quem edita, que fica no quadro até alguém tirá-lo (devolvê-lo ao pool o tira). Uma lista que não é TIERLIST é 404. Com pool=1, cada jogo da pool traz também shelf (status, backlog e wishlist na biblioteca de quem edita, para filtrar a pool por estante), e hiddenPool lista, do mesmo jeito, os jogos que essa pessoa tirou da pool deste quadro (PATCH /api/v1/lists/{id}/tiers/pool). revision é quantas vezes o quadro foi salvo; envie-o de volta no PUT para não sobrescrever o que outra pessoa salvou nesse meio-tempo.",
          "A visible tier list's board, with covers: tierShape (ROWS or PYRAMID), tiers (id, label, color, position and capacity: on a pyramid, k for the k-th row, counted by position and then id; null on rows, which have no limit), items (each game with its tierId and position), pool and rankedCount. Unlike the rest of v1, this answer is camelCase. pool=1 adds, for an editor, the games of their own library that are not on the board, and each item then also carries fromCatalog: true for a game placed from the catalogue, outside the editors' libraries, which stays on the board until somebody takes it off (putting it back in the pool takes it off). A list that is not a TIERLIST is 404. With pool=1, each pool game also carries shelf (status, backlog and wishlist in the editor's library, to filter the pool by shelf), and hiddenPool lists, the same way, the games that editor took out of this board's pool (PATCH /api/v1/lists/{id}/tiers/pool). revision is how many times the board has been saved; send it back with the PUT so as not to overwrite what somebody else saved in the meantime.",
          "El tablero de una tierlist visible, con portadas: tierShape (ROWS o PYRAMID), tiers (id, label, color, position y capacity: en una pirámide, k para la k-ésima fila, contada por position y luego id; null en filas, que no tienen límite), items (cada juego con tierId y position), pool y rankedCount. A diferencia del resto de la v1, esta respuesta va en camelCase. pool=1 añade, para quien edita, los juegos de su propia biblioteca que no están en el tablero, y entonces cada elemento trae también fromCatalog: verdadero para un juego puesto desde el catálogo, fuera de las bibliotecas de quienes editan, que queda en el tablero hasta que alguien lo quite (devolverlo al pool lo quita). Una lista que no es TIERLIST es 404. Con pool=1, cada juego del pool trae también shelf (status, backlog y wishlist en la biblioteca de quien edita, para filtrar el pool por estante), y hiddenPool lista, igual, los juegos que esa persona quitó del pool de este tablero (PATCH /api/v1/lists/{id}/tiers/pool). revision es cuántas veces se guardó el tablero; envíalo de vuelta en el PUT para no sobrescribir lo que otra persona guardó mientras tanto.",
        ],
        example: `{
  "data": {
    "tierShape": "PYRAMID",
    "tiers": [
      { "id": "...", "label": "S", "color": "#e35d6a", "position": 0, "capacity": 1 },
      { "id": "...", "label": "A", "color": "#f0883e", "position": 1, "capacity": 2 }
    ],
    "items": [
      {
        "igdbId": 1942,
        "slug": "the-witcher-3-wild-hunt",
        "name": "The Witcher 3: Wild Hunt",
        "coverUrl": "https://images.igdb.com/igdb/image/upload/t_cover_big/co1wyy.webp",
        "fallbackUrl": "https://images.igdb.com/igdb/image/upload/t_cover_big/co1wyy.webp",
        "releaseTimestamp": 1431993600,
        "tierId": "...",
        "position": 0
      }
    ],
    "pool": [],
    "rankedCount": 1,
    "revision": 4
  }
}`,
      },
      {
        method: "GET",
        path: "/api/v1/lists/{id}/collaborators",
        scope: "lists.read",
        bucket: "read",
        summary: [
          "Quem edita os jogos da lista com o dono, tão visível quanto a própria lista. Cada pessoa traz role: CONTRIBUTOR ou EDITOR.",
          "Who edits the list's games with its owner, as visible as the list itself. Each person carries role: CONTRIBUTOR or EDITOR.",
          "Quién edita los juegos de la lista con su dueño, tan visible como la propia lista. Cada persona trae role: CONTRIBUTOR o EDITOR.",
        ],
      },
      {
        method: "POST",
        path: "/api/v1/lists/{id}/collaborators",
        scope: "lists.write",
        bucket: "write",
        summary: [
          "Convida alguém para editar os jogos. Corpo: username. Só o dono. Desde 2026-12-06 é um convite: a pessoa só colabora depois de aceitar (POST /api/v1/lists/invitations/{list_id}), e a resposta, a lista de quem colabora, só a inclui então. Igual a POST /api/v1/lists/{id}/invitations, que responde os convites pendentes. Até 20 pessoas contando os convites pendentes; 30 convites por dia, depois 429 rate_limited com retry_after; 409 conflict para quem já colabora; contas bloqueadas não são encontradas. Colaboradores adicionam, removem, reordenam e marcam jogos; nome, visibilidade e exclusão continuam do dono.",
          "Invites someone to edit the games. Body: username. Owner only. Since 2026-12-06 this is an invitation: the person collaborates only after accepting it (POST /api/v1/lists/invitations/{list_id}), and the answer, the people who collaborate, includes them only then. The same as POST /api/v1/lists/{id}/invitations, which answers the pending invitations. Up to 20 people counting pending invitations; 30 invitations a day, then 429 rate_limited with retry_after; 409 conflict for somebody already collaborating; blocked accounts are not found. Collaborators add, remove, reorder and mark games; name, visibility and deletion stay the owner's.",
          "Invita a alguien a editar los juegos. Cuerpo: username. Solo el dueño. Desde el 2026-12-06 es una invitación: la persona colabora solo después de aceptarla (POST /api/v1/lists/invitations/{list_id}), y la respuesta, la lista de quienes colaboran, la incluye solo entonces. Igual que POST /api/v1/lists/{id}/invitations, que responde las invitaciones pendientes. Hasta 20 personas contando las invitaciones pendientes; 30 invitaciones al día, luego 429 rate_limited con retry_after; 409 conflict para quien ya colabora; las cuentas bloqueadas no se encuentran. Los colaboradores añaden, quitan, reordenan y marcan juegos; nombre, visibilidad y eliminación siguen siendo del dueño.",
        ],
        body: [
          {
            name: "username",
            type: "string",
            required: true,
            note: [
              "O @usuário de quem convidar, com ou sem @.",
              "The @username to invite, with or without the @.",
              "El @usuario a invitar, con o sin @.",
            ],
          },
          {
            name: "role",
            type: "string",
            note: [
              "CONTRIBUTOR (o padrão) ou EDITOR: o papel de quem aceitar. CONTRIBUTOR adiciona jogos e cuida dos que adicionou; EDITOR também reordena e cuida de todos os jogos.",
              "CONTRIBUTOR (the default) or EDITOR: the role whoever accepts gets. CONTRIBUTOR adds games and looks after the ones they added; EDITOR also reorders and looks after every game.",
              "CONTRIBUTOR (el predeterminado) o EDITOR: el rol de quien acepte. CONTRIBUTOR añade juegos y cuida los que añadió; EDITOR también reordena y cuida todos los juegos.",
            ],
          },
        ],
      },
      {
        method: "PATCH",
        path: "/api/v1/lists/{id}/collaborators",
        scope: "lists.write",
        bucket: "write",
        summary: [
          "Muda o papel de um colaborador: profile_id na query, role no corpo. Só o dono. CONTRIBUTOR adiciona jogos e cuida dos que adicionou; EDITOR também reordena a lista, move as casas de uma cartela de bingo e cuida de todos os jogos. Responde quem colabora, cada um com role. 404 not_found para quem não colabora; 403 forbidden para quem não é o dono.",
          "Changes a collaborator's role: profile_id in the query, role in the body. Owner only. CONTRIBUTOR adds games and looks after the ones they added; EDITOR also reorders the list, moves a bingo card's cells and looks after every game. Answers the people who collaborate, each with role. 404 not_found for somebody not collaborating; 403 forbidden for anybody but the owner.",
          "Cambia el rol de un colaborador: profile_id en la query, role en el cuerpo. Solo el dueño. CONTRIBUTOR añade juegos y cuida los que añadió; EDITOR también reordena la lista, mueve las casillas de un cartón de bingo y cuida todos los juegos. Responde quienes colaboran, cada uno con role. 404 not_found para quien no colabora; 403 forbidden para quien no es el dueño.",
        ],
        query: [
          {
            name: "profile_id",
            type: "uuid",
            required: true,
            note: ["Quem colabora.", "Who collaborates.", "Quién colabora."],
          },
        ],
        body: [
          {
            name: "role",
            type: "string",
            required: true,
            note: [
              "CONTRIBUTOR ou EDITOR.",
              "CONTRIBUTOR or EDITOR.",
              "CONTRIBUTOR o EDITOR.",
            ],
          },
        ],
      },
      {
        method: "DELETE",
        path: "/api/v1/lists/{id}/collaborators",
        scope: "lists.write",
        bucket: "write",
        summary: [
          "Remove um colaborador: profile_id na query. O dono remove qualquer um; um colaborador remove a si mesmo para sair. Quando um colaborador sai, o dono é avisado (list_collaborator_left); a remoção pelo dono não avisa ninguém.",
          "Removes a collaborator: profile_id in the query. The owner removes anybody; a collaborator removes themselves to leave. When a collaborator leaves, the owner is told (list_collaborator_left); a removal by the owner tells nobody.",
          "Quita un colaborador: profile_id en la query. El dueño quita a cualquiera; un colaborador se quita a sí mismo para salir. Cuando un colaborador sale, se avisa al dueño (list_collaborator_left); la eliminación por el dueño no avisa a nadie.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/lists/{id}/invitations",
        scope: "lists.read",
        bucket: "read",
        summary: [
          "Os convites da lista que ainda esperam resposta, mais antigos primeiro: profile_id, username, display_name, avatar_url, verified, role, created_at e expires_at. Só o dono os vê; para qualquer outra pessoa a resposta é vazia. Um convite vence em 30 dias.",
          "The list's invitations still waiting for an answer, oldest first: profile_id, username, display_name, avatar_url, verified, role, created_at and expires_at. Only the owner sees them; anybody else gets an empty answer. An invitation lapses after 30 days.",
          "Las invitaciones de la lista que aún esperan respuesta, las más antiguas primero: profile_id, username, display_name, avatar_url, verified, role, created_at y expires_at. Solo el dueño las ve; para cualquier otra persona la respuesta está vacía. Una invitación caduca a los 30 días.",
        ],
      },
      {
        method: "POST",
        path: "/api/v1/lists/{id}/invitations",
        scope: "lists.write",
        bucket: "write",
        summary: [
          "Convida alguém para editar os jogos: a pessoa recebe uma notificação e só colabora depois de aceitar. Só o dono. Convidar de novo quem já tem convite pendente só muda o papel, quando role é outro, sem uma segunda notificação. Até 20 pessoas contando os convites pendentes (400 invalid_request); 30 convites por dia, depois 429 rate_limited com retry_after; 409 conflict para quem já colabora; 404 not_found para conta inexistente ou bloqueada em qualquer sentido. Responde 201 com os convites pendentes.",
          "Invites someone to edit the games: they get a notification and collaborate only after accepting. Owner only. Inviting somebody already invited only changes the role, when role differs, without a second notification. Up to 20 people counting pending invitations (400 invalid_request); 30 invitations a day, then 429 rate_limited with retry_after; 409 conflict for somebody already collaborating; 404 not_found for an account that does not exist or is blocked either way. Answers 201 with the pending invitations.",
          "Invita a alguien a editar los juegos: recibe una notificación y colabora solo después de aceptar. Solo el dueño. Invitar de nuevo a quien ya tiene una invitación pendiente solo cambia el rol, cuando role es otro, sin una segunda notificación. Hasta 20 personas contando las invitaciones pendientes (400 invalid_request); 30 invitaciones al día, luego 429 rate_limited con retry_after; 409 conflict para quien ya colabora; 404 not_found para una cuenta que no existe o está bloqueada en cualquier sentido. Responde 201 con las invitaciones pendientes.",
        ],
        body: [
          {
            name: "username",
            type: "string",
            required: true,
            note: [
              "O @usuário de quem convidar, com ou sem @.",
              "The @username to invite, with or without the @.",
              "El @usuario a invitar, con o sin @.",
            ],
          },
          {
            name: "role",
            type: "string",
            note: [
              "CONTRIBUTOR (o padrão) ou EDITOR: o papel de quem aceitar. CONTRIBUTOR adiciona jogos e cuida dos que adicionou; EDITOR também reordena e cuida de todos os jogos.",
              "CONTRIBUTOR (the default) or EDITOR: the role whoever accepts gets. CONTRIBUTOR adds games and looks after the ones they added; EDITOR also reorders and looks after every game.",
              "CONTRIBUTOR (el predeterminado) o EDITOR: el rol de quien acepte. CONTRIBUTOR añade juegos y cuida los que añadió; EDITOR también reordena y cuida todos los juegos.",
            ],
          },
        ],
      },
      {
        method: "DELETE",
        path: "/api/v1/lists/{id}/invitations",
        scope: "lists.write",
        bucket: "write",
        summary: [
          "Cancela um convite pendente: profile_id na query. Só o dono. A notificação do convidado some junto. Responde os convites que continuam pendentes.",
          "Takes back a pending invitation: profile_id in the query. Owner only. The invitee's notification goes with it. Answers the invitations still pending.",
          "Cancela una invitación pendiente: profile_id en la query. Solo el dueño. La notificación de la persona invitada desaparece con ella. Responde las invitaciones que siguen pendientes.",
        ],
        query: [
          {
            name: "profile_id",
            type: "uuid",
            required: true,
            note: [
              "Quem foi convidado.",
              "Who was invited.",
              "A quién se invitó.",
            ],
          },
        ],
      },
      {
        method: "GET",
        path: "/api/v1/lists/invitations",
        scope: "lists.read",
        bucket: "read",
        summary: [
          "Os convites para editar listas que esperam a conta, mais recentes primeiro: list_id, list_public_id, list_name, list_kind, invited_by (profile_id, username, display_name, avatar_url, verified), role, created_at e expires_at. Inclui listas privadas, que a conta só abre depois de aceitar. Convites vencidos ficam de fora.",
          "The invitations to edit lists waiting on the account, newest first: list_id, list_public_id, list_name, list_kind, invited_by (profile_id, username, display_name, avatar_url, verified), role, created_at and expires_at. Includes private lists, which the account can open only after accepting. Expired invitations are left out.",
          "Las invitaciones para editar listas que esperan a la cuenta, las más recientes primero: list_id, list_public_id, list_name, list_kind, invited_by (profile_id, username, display_name, avatar_url, verified), role, created_at y expires_at. Incluye listas privadas, que la cuenta solo abre después de aceptar. Las invitaciones caducadas quedan fuera.",
        ],
      },
      {
        method: "POST",
        path: "/api/v1/lists/invitations/{id}",
        scope: "lists.write",
        bucket: "write",
        summary: [
          "Aceita o convite para a lista {id} (o uuid ou o public_id) e passa a colaborar: a lista aparece no perfil e o dono é avisado. Responde list_id, public_id e accepted_at. 404 not_found quando não há convite para responder (vencido, cancelado ou de outra pessoa); 400 invalid_request se a lista já está com 20 pessoas.",
          "Accepts the invitation to list {id} (the uuid or the public_id) and starts collaborating: the list shows on the profile and the owner is told. Answers list_id, public_id and accepted_at. 404 not_found when there is no invitation to answer (expired, taken back or somebody else's); 400 invalid_request if the list already holds 20 people.",
          "Acepta la invitación a la lista {id} (el uuid o el public_id) y empieza a colaborar: la lista aparece en el perfil y se avisa al dueño. Responde list_id, public_id y accepted_at. 404 not_found cuando no hay invitación que responder (caducada, cancelada o de otra persona); 400 invalid_request si la lista ya tiene 20 personas.",
        ],
      },
      {
        method: "DELETE",
        path: "/api/v1/lists/invitations/{id}",
        scope: "lists.write",
        bucket: "write",
        summary: [
          "Recusa o convite para a lista {id} (o uuid ou o public_id). Ninguém é avisado; o convite só sai dos pendentes do dono. Responde list_id e declined.",
          "Declines the invitation to list {id} (the uuid or the public_id). Nobody is told; the invitation only leaves the owner's pending ones. Answers list_id and declined.",
          "Rechaza la invitación a la lista {id} (el uuid o el public_id). Nadie recibe aviso; la invitación solo sale de las pendientes del dueño. Responde list_id y declined.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/search/lists",
        scope: "lists.read",
        bucket: "read",
        summary: join(
          [
            "Listas públicas, 24 por página. q; kind: COLLECTION (o padrão), TIERLIST (faixas e pirâmides), BINGO, vários deles separados por vírgula (a aba Listas do site pede COLLECTION,BINGO) ou ALL; sort: recent, oldest, name ou likes; page: 1 a 100.",
            "Public lists, 24 per page. q; kind: COLLECTION (the default), TIERLIST (rows and pyramids), BINGO, several of them joined by commas (the website's Lists tab asks for COLLECTION,BINGO) or ALL; sort: recent, oldest, name or likes; page: 1 to 100.",
            "Listas públicas, 24 por página. q; kind: COLLECTION (por defecto), TIERLIST (filas y pirámides), BINGO, varios de ellos separados por comas (la pestaña Listas del sitio pide COLLECTION,BINGO) o ALL; sort: recent, oldest, name o likes; page: 1 a 100.",
          ],
          LIST_PREVIEW_SHAPES,
        ),
      },
      {
        method: "GET",
        path: "/api/v1/lists",
        scope: "lists.read",
        bucket: "read",
        summary: join(
          [
            "As listas do dono, cada uma com kind e tier_shape.",
            "The owner's lists, each with its kind and tier_shape.",
            "Las listas del dueño, cada una con su kind y tier_shape.",
          ],
          LIST_KIND,
        ),
      },
      {
        method: "GET",
        path: "/api/v1/lists/folders",
        scope: "lists.read",
        bucket: "read",
        summary: [
          "As pastas do dono, com quantas listas há em cada uma, na ordem que ele deu. unfiled conta as listas que não estão em nenhuma pasta. Uma lista pode estar em várias. Cada uma traz id e public_id: o primeiro é o que uma lista aponta, o segundo é o que vai no endereço. Uma pasta é só um título sobre listas: não tem visibilidade própria, então arquivar uma lista privada não a publica e arquivar uma pública não a esconde.",
          "The owner's folders, with how many lists are in each, in the order they put them. unfiled counts lists in no folder. A list can be in several. Each carries an id and a public_id: the first is what a list points at, the second is what goes in an address. A folder is only a heading over lists: it has no visibility of its own, so filing a private list does not publish it and filing a public one does not hide it.",
          "Las carpetas del dueño, con cuántas listas hay en cada una. unfiled cuenta las listas sin carpeta. Una carpeta es solo un título sobre listas: no tiene visibilidad propia, así que archivar una lista privada no la publica y archivar una pública no la esconde.",
        ],
      },
      {
        method: "POST",
        path: "/api/v1/lists/folders",
        scope: "lists.write",
        bucket: "write",
        summary: [
          "Cria uma pasta. Pedir um nome que já existe devolve a pasta que já existe, e `created` diz o que aconteceu.",
          "Makes a folder. Asking for a name that already exists answers with that folder, and `created` says which happened.",
          "Crea una carpeta. Pedir un nombre que ya existe devuelve esa carpeta, y `created` dice qué pasó.",
        ],
        body: [
          {
            name: "name",
            type: "string",
            required: true,
            note: [
              "Até 60 caracteres.",
              "Up to 60 characters.",
              "Hasta 60 caracteres.",
            ],
          },
          {
            name: "position",
            type: "integer",
            note: [
              "A ordem do dono, de 0 a 999. Alfabética não é o que ninguém quer dizer com as próprias estantes.",
              "The owner's own order, 0 to 999. Alphabetical is not what anybody means by their own shelves.",
              "El orden del dueño, de 0 a 999. Alfabético no es lo que nadie quiere decir con sus propios estantes.",
            ],
          },
        ],
      },
      {
        method: "PATCH",
        path: "/api/v1/lists/folders/{id}",
        scope: "lists.write",
        bucket: "write",
        summary: [
          "Renomeia uma pasta ou a move na ordem. Aceita o id ou o public_id. A pasta de outra pessoa não é recusada: ela simplesmente não existe para quem pergunta.",
          "Renames a folder or moves it in the order. Takes the id or the public_id. Somebody else's folder is not refused: it simply is not there for the asker.",
          "Renombra una carpeta o la mueve en el orden. La carpeta de otra persona no se rechaza: sencillamente no existe para quien pregunta.",
        ],
        body: [
          { name: "name", type: "string", note: upTo(60) },
          {
            name: "position",
            type: "integer",
            note: ["0 a 999.", "0 to 999.", "0 a 999."],
          },
        ],
      },
      {
        method: "DELETE",
        path: "/api/v1/lists/folders/{id}",
        scope: "lists.write",
        bucket: "write",
        summary: [
          "Esquece uma pasta. As listas dentro dela ficam sem pasta e continuam existindo: arrumar uma estante não é jogar fora o que estava nela.",
          "Forgets a folder. The lists in it become unfiled and stay: tidying a shelf is not throwing out what was on it.",
          "Olvida una carpeta. Las listas que había quedan sin carpeta y siguen existiendo: ordenar un estante no es tirar lo que había en él.",
        ],
      },
      {
        method: "POST",
        path: "/api/v1/lists",
        scope: "lists.write",
        bucket: "write",
        summary: [
          "Cria uma lista. Responde 201, com kind e tier_shape como ficaram.",
          "Create a list. Answers 201, with kind and tier_shape as they were made.",
          "Crea una lista. Responde 201, con kind y tier_shape como quedaron.",
        ],
        body: [
          {
            name: "name",
            type: "string",
            required: true,
            note: upTo(100),
          },
          {
            name: "description",
            type: "string",
            note: caption("listDescription"),
          },
          {
            name: "kind",
            type: "string",
            note: [
              "COLLECTION (o padrão), TIERLIST ou BINGO, e não muda depois. Uma TIERLIST já nasce com cinco faixas: uma criada sem elas não teria onde pôr nada. Uma BINGO é uma cartela de 5x5 que nasce vazia: até 24 jogos de qualquer lugar do catálogo, cada um numa casa.",
              "COLLECTION (the default), TIERLIST or BINGO, and it does not change afterwards. A TIERLIST is born with five rows: one made without them would have nowhere to put anything. A BINGO is a 5x5 card born empty: up to 24 games from anywhere in the catalog, each in a cell.",
              "COLLECTION (por defecto), TIERLIST o BINGO, y no cambia después. Una TIERLIST nace con cinco filas: una creada sin ellas no tendría dónde poner nada. Un BINGO es un cartón de 5x5 que nace vacío: hasta 24 juegos de cualquier parte del catálogo, cada uno en una casilla.",
            ],
          },
          {
            name: "tier_shape",
            type: "string",
            note: [
              "ROWS (o padrão) ou PYRAMID, só com kind TIERLIST, e não muda depois. Uma pirâmide nasce com as cinco faixas S, A, B, C e D; a k-ésima de cima recebe no máximo k jogos, 15 ao todo. Os nomes e as cores das faixas mudam, mas elas são sempre cinco. PYRAMID com outro kind é 400 invalid_request com field tier_shape.",
              "ROWS (the default) or PYRAMID, only with kind TIERLIST, and it does not change afterwards. A pyramid is born with the five rows S, A, B, C and D; the k-th from the top holds at most k games, 15 in all. The rows' labels and colours change, but there are always five. PYRAMID with any other kind is 400 invalid_request with field tier_shape.",
              "ROWS (por defecto) o PYRAMID, solo con kind TIERLIST, y no cambia después. Una pirámide nace con las cinco filas S, A, B, C y D; la k-ésima desde arriba recibe como máximo k juegos, 15 en total. Los nombres y colores de las filas cambian, pero siempre son cinco. PYRAMID con otro kind es 400 invalid_request con field tier_shape.",
            ],
          },
          { name: "visibility", type: "string", note: VISIBILITY },
          {
            name: "ranked",
            type: "boolean",
            note: [
              "Um ranking em vez de uma coleção. Só uma COLLECTION guarda isso.",
              "A ranking rather than a collection. Only a COLLECTION keeps it.",
              "Un ranking en lugar de una colección. Solo una COLLECTION lo guarda.",
            ],
          },
        ],
      },
      {
        method: "POST",
        path: "/api/v1/lists/{id}/duplicate",
        scope: "lists.write",
        bucket: "write",
        summary: [
          "Duplica uma lista que quem chama pode ver: a própria, uma em que colabora ou a lista visível de outra pessoa, usada como modelo. Aceita o id ou o id público. A cópia nasce como rascunho privado de quem chama (draft true, visibility PRIVATE), e é publicada com PATCH /api/v1/lists/{id} e draft false. Responde 201 com a nova lista, no mesmo formato de POST /api/v1/lists. Vêm junto a descrição, kind, tier_shape, ranked, os jogos com ordem, notas, destaques e casas, e o quadro de uma tierlist ou pirâmide: as faixas e os jogos que ele mostra, e um jogo fora da biblioteca de quem chama fica como escolha do catálogo. Não vêm curtidas, comentários, visualizações, colaboradores, pastas, as marcas de quem lê uma cartela, capas personalizadas nem comments_scope. Uma lista que quem chama não pode ver, o rascunho de outra pessoa (mesmo para um colaborador) e uma lista que não existe são o mesmo 404 not_found. Duplicar conta no limite de listas novas da conta, 10 por hora, e depois é 429 rate_limited com retry_after; uma conta suspensa recebe 403 forbidden. Uma chave precisa de lists.read além de lists.write, porque a resposta mostra o que o original diz; sem ela é 403 insufficient_scope.",
          "Duplicates a list the caller can see: their own, one they collaborate on, or somebody else's visible list, used as a template. Accepts the id or the public id. The copy is born a private draft of the caller's (draft true, visibility PRIVATE), and is published with PATCH /api/v1/lists/{id} and draft false. Answers 201 with the new list, in the same shape as POST /api/v1/lists. Copied: the description, kind, tier_shape, ranked, the games with their order, notes, marks and cells, and a tier list's or pyramid's board: its rows and the games it shows, where a game outside the caller's library stays as a catalog pick. Not copied: likes, comments, views, collaborators, folders, card readers' marks, custom covers and comments_scope. A list the caller may not see, somebody else's draft (even to a collaborator) and a list that does not exist are the same 404 not_found. Duplicating counts towards the account's limit on new lists, 10 an hour, then 429 rate_limited with retry_after; a suspended account gets 403 forbidden. A key needs lists.read as well as lists.write, since the answer shows what the original says; without it the answer is 403 insufficient_scope.",
          "Duplica una lista que quien llama puede ver: la propia, una en la que colabora o la lista visible de otra persona, usada como plantilla. Acepta el id o el id público. La copia nace como borrador privado de quien llama (draft true, visibility PRIVATE), y se publica con PATCH /api/v1/lists/{id} y draft false. Responde 201 con la nueva lista, en el mismo formato que POST /api/v1/lists. Se copian la descripción, kind, tier_shape, ranked, los juegos con su orden, notas, destacados y casillas, y el tablero de una tierlist o pirámide: sus filas y los juegos que muestra, y un juego fuera de la biblioteca de quien llama queda como elección del catálogo. No se copian me gusta, comentarios, visitas, colaboradores, carpetas, las marcas de quien lee un cartón, portadas personalizadas ni comments_scope. Una lista que quien llama no puede ver, el borrador de otra persona (incluso para un colaborador) y una lista que no existe son el mismo 404 not_found. Duplicar cuenta en el límite de listas nuevas de la cuenta, 10 por hora, y después es 429 rate_limited con retry_after; una cuenta suspendida recibe 403 forbidden. Una clave necesita lists.read además de lists.write, porque la respuesta muestra lo que dice el original; sin ella es 403 insufficient_scope.",
        ],
        body: [
          {
            name: "name",
            type: "string",
            note: [
              "O nome da cópia. Até 100 caracteres sem os espaços das pontas; um maior é cortado em 100, e não recusado, para que o nome original mais uma palavra, como (cópia), sempre sirva. Sem ele, ou vazio, a cópia tem o nome do original. Mais de 1000 caracteres é 400 invalid_request.",
              "The copy's name. Up to 100 characters once the spaces at either end are trimmed; a longer one is cut to 100 rather than refused, so the original's name plus a word, such as (copy), always fits. Without it, or empty, the copy takes the original's name. More than 1000 characters is 400 invalid_request.",
              "El nombre de la copia. Hasta 100 caracteres sin los espacios de los extremos; uno más largo se corta en 100, y no se rechaza, para que el nombre original más una palabra, como (copia), siempre quepa. Sin él, o vacío, la copia toma el nombre del original. Más de 1000 caracteres es 400 invalid_request.",
            ],
          },
        ],
      },
      {
        method: "GET",
        path: "/api/v1/lists/{id}",
        scope: "lists.read",
        bucket: "read",
        summary: join(
          [
            "Uma lista com seus itens. Aceita o id ou o id público, e traz `owned`, para o cliente saber se pode escrever antes de tentar. context.standing (o nível do autor: level, xp e de onde ele veio) está descontinuado: o uloggd não mostra mais níveis desde 21 de outubro de 2026, e o campo continua só por compatibilidade até sair na v2.",
            "One list with its items. Accepts the id or the public id, and carries `owned` so a client knows whether it may write. context.standing (the author's level: level, xp and where it came from) is deprecated: uloggd has not shown levels since 21 October 2026, and the field remains only for compatibility until it is removed in v2.",
            "Una lista con sus elementos. Acepta el id o el id público, y trae `owned` para que el cliente sepa si puede escribir. context.standing (el nivel del autor: level, xp y de dónde vino) está obsoleto: uloggd ya no muestra niveles desde el 21 de octubre de 2026, y el campo sigue solo por compatibilidad hasta salir en la v2.",
          ],
          LIST_KIND,
          [
            "Os jogos de uma tierlist estão no quadro, em GET /api/v1/lists/{id}/tiers, e não em items. Cada item traz cell: a casa dele numa cartela de bingo, ou null em qualquer outra lista; numa cartela, os itens vêm na ordem das casas. viewer_marks são os ids dos itens que quem lê marcou na própria cartela, na ordem das casas: vazio para um visitante e em qualquer outra lista. As marcas de cada pessoa só ela vê, o dono da cartela incluído.",
            "A tier list's games are on its board, at GET /api/v1/lists/{id}/tiers, not in items. Each item carries cell: its cell on a bingo card, or null on any other list; on a card, the items come in cell order. viewer_marks are the ids of the items the reader marked on their own card, in cell order: empty for a visitor and on any other list. Each person's marks are theirs alone to see, the card's owner included.",
            "Los juegos de una tierlist están en el tablero, en GET /api/v1/lists/{id}/tiers, y no en items. Cada elemento trae cell: su casilla en un cartón de bingo, o null en cualquier otra lista; en un cartón, los elementos vienen en el orden de las casillas. viewer_marks son los ids de los elementos que quien lee marcó en su propio cartón, en el orden de las casillas: vacío para un visitante y en cualquier otra lista. Las marcas de cada persona solo las ve ella, el dueño del cartón incluido.",
          ],
          BINGO_CELLS,
          [
            "duplicated_from é a lista da qual esta é uma cópia (POST /api/v1/lists/{id}/duplicate): { public_id, name, owner: { username, display_name } }. É null numa lista feita de outro jeito, quando o original foi apagado ou quem lê não pode mais vê-lo, e quando o original é do mesmo dono da cópia.",
            "duplicated_from is the list this one is a copy of (POST /api/v1/lists/{id}/duplicate): { public_id, name, owner: { username, display_name } }. It is null on a list made any other way, when the original was deleted or the reader can no longer see it, and when the copy's owner also owns the original.",
            "duplicated_from es la lista de la que esta es una copia (POST /api/v1/lists/{id}/duplicate): { public_id, name, owner: { username, display_name } }. Es null en una lista hecha de otra forma, cuando el original se borró o quien lee ya no puede verlo, y cuando el original es del mismo dueño de la copia.",
          ],
          [
            "Para quem tem um convite pendente para a lista, invitation traz invited_by (username, display_name, avatar_url, verified), role e expires_at; null nos outros casos. Cada pessoa de collaborators traz role. can_arrange diz se quem lê organiza a ordem e cuida de todos os jogos (o dono ou um EDITOR); mine num item diz se quem lê pode mudar aquele jogo.",
            "For a reader with a pending invitation to the list, invitation carries invited_by (username, display_name, avatar_url, verified), role and expires_at; null otherwise. Each person in collaborators carries role. can_arrange says whether the reader arranges the order and looks after every game (the owner or an EDITOR); mine on an item says whether the reader may change that game.",
            "Para quien tiene una invitación pendiente a la lista, invitation trae invited_by (username, display_name, avatar_url, verified), role y expires_at; null en los demás casos. Cada persona de collaborators trae role. can_arrange dice si quien lee organiza el orden y cuida todos los juegos (el dueño o un EDITOR); mine en un elemento dice si quien lee puede cambiar ese juego.",
          ],
        ),
      },
      {
        method: "PATCH",
        path: "/api/v1/lists/{id}",
        scope: "lists.write",
        bucket: "write",
        summary: [
          "Renomeia uma lista ou altera descrição, visibilidade, ordenação e comments_scope, que aceita EVERYONE, FOLLOWERS ou NOBODY. folder_ids arquiva a lista nas pastas suas que vierem na lista, substituindo as anteriores: uma lista pode estar em várias, e uma lista vazia tira de todas. Arquivar não muda quem vê o quê. kind e tier_shape não mudam: a resposta os traz como são.",
          "Rename a list or change its description, visibility, ranking or comments_scope, which takes EVERYONE, FOLLOWERS or NOBODY. folder_ids files the list under the folders of yours it names, replacing whatever it was under: a list can be in several, and an empty list takes it out of all of them. Filing changes nothing about who sees what. kind and tier_shape do not change: the answer carries them as they are.",
          "Renombra una lista o cambia su descripción, visibilidad, orden o comments_scope, que acepta EVERYONE, FOLLOWERS o NOBODY. folder_ids archiva la lista en las carpetas tuyas que nombre, reemplazando las anteriores: una lista puede estar en varias, y una lista vacía la saca de todas. Archivar no cambia quién ve qué. kind y tier_shape no cambian: la respuesta los trae como son.",
        ],
        body: [
          { name: "name", type: "string", note: upTo(100) },
          {
            name: "description",
            type: "string",
            note: join(caption("listDescription"), [
              "Um texto vazio tira a descrição.",
              "An empty text takes the description away.",
              "Un texto vacío quita la descripción.",
            ]),
          },
          {
            name: "visibility",
            type: "string",
            note: [
              "PUBLIC, FOLLOWERS ou PRIVATE.",
              "PUBLIC, FOLLOWERS or PRIVATE.",
              "PUBLIC, FOLLOWERS o PRIVATE.",
            ],
          },
          {
            name: "ranked",
            type: "boolean",
            note: [
              "Se a ordem da lista é o ponto dela.",
              "Whether the list's order is the point of it.",
              "Si el orden de la lista es su razón de ser.",
            ],
          },
          {
            name: "folder_ids",
            type: "array",
            note: [
              "Os ids das suas pastas, até 40. Substitui o conjunto anterior, então [] tira a lista de todas. A pasta de outra pessoa é recusada pelo banco, e não por uma checagem escrita duas vezes.",
              "The ids of your folders, up to 40. It replaces whatever the list was under, so [] takes it out of all of them. Somebody else's folder is refused by the database rather than by a check written twice.",
              "Los ids de tus carpetas, hasta 40. Reemplaza el conjunto anterior, así que [] la saca de todas. La carpeta de otra persona la rechaza la base de datos, y no una comprobación escrita dos veces.",
            ],
          },
        ],
      },
      {
        method: "DELETE",
        path: "/api/v1/lists/{id}",
        scope: "lists.write",
        bucket: "write",
        summary: ["Remove uma lista.", "Remove a list.", "Elimina una lista."],
      },
      {
        method: "PUT",
        path: "/api/v1/lists/{id}/tiers",
        scope: "lists.write",
        bucket: "write",
        summary: [
          "Salva as faixas de uma tierlist e onde cada jogo está, de uma vez. Não é um PATCH por item: uma tierlist só faz sentido inteira, e salvar uma faixa e o conteúdo dela separadamente deixaria um instante em que um jogo está numa faixa que ninguém definiu. Numa pirâmide (tier_shape PYRAMID), tiers tem exatamente cinco faixas e a k-ésima, por position e depois id, recebe no máximo k jogos; fora disso nada é salvo, e a resposta é 400 invalid_request com reason pyramid_rows (field tiers) ou pyramid_row_full (field items). Responde revision, o número do quadro depois deste salvamento. Com revision no corpo, o salvamento só acontece se ninguém salvou o quadro depois dessa revisão; senão nada muda e a resposta é 409 conflict com reason board_changed e revision, a revisão atual: leia o quadro de novo antes de salvar. Sem revision, salva por cima do que estiver lá, como sempre.",
          "Saves a tierlist's rows and where every game sits, all at once. Not a PATCH per item: a tierlist is only meaningful whole, and saving a row and its contents separately would leave a moment where a game is in a tier nobody defined. On a pyramid (tier_shape PYRAMID), tiers holds exactly five rows and the k-th, by position and then id, takes at most k games; otherwise nothing is saved, and the answer is 400 invalid_request with reason pyramid_rows (field tiers) or pyramid_row_full (field items). Answers revision, the board's number after this save. With revision in the body, the save happens only if nobody saved the board after that revision; otherwise nothing changes and the answer is 409 conflict with reason board_changed and revision, the current one: read the board again before saving. Without revision, it saves over whatever is there, as it always did.",
          "Guarda las filas de una tierlist y dónde está cada juego, de una vez. No es un PATCH por elemento: una tierlist solo tiene sentido entera, y guardar una fila y su contenido por separado dejaría un instante en que un juego está en una fila que nadie definió. En una pirámide (tier_shape PYRAMID), tiers tiene exactamente cinco filas y la k-ésima, por position y luego id, recibe como máximo k juegos; si no, no se guarda nada, y la respuesta es 400 invalid_request con reason pyramid_rows (field tiers) o pyramid_row_full (field items). Responde revision, el número del tablero después de este guardado. Con revision en el cuerpo, el guardado solo ocurre si nadie guardó el tablero después de esa revisión; si no, nada cambia y la respuesta es 409 conflict con reason board_changed y revision, la actual: lee el tablero otra vez antes de guardar. Sin revision, guarda encima de lo que haya, como siempre.",
        ],
        body: [
          {
            name: "tiers",
            type: "array",
            required: true,
            note: [
              "As faixas, cada uma com id, label, color e position. O id é seu, e não do banco: as faixas são reescritas inteiras a cada salvamento, e são os itens que precisam nomeá-las. Até 26.",
              "The rows, each with an id, a label, a color and a position. The id is yours rather than the database's: the rows are rewritten whole on every save, and it is the items that need to name them. Up to 26.",
              "Las filas, cada una con id, label, color y position. El id es tuyo y no de la base: las filas se reescriben enteras en cada guardado, y son los elementos los que necesitan nombrarlas. Hasta 26.",
            ],
          },
          {
            name: "items",
            type: "array",
            required: true,
            note: [
              "Cada jogo, com tier_id, igdb_id, game_slug e position. Um jogo cujo tier_id não está entre as faixas enviadas é ignorado em silêncio em vez de derrubar o salvamento. Qualquer jogo do catálogo entra: um que está na biblioteca do dono ou de um colaborador aparece enquanto estiver em alguma delas, e um que não está em nenhuma fica como escolha do catálogo até alguém tirá-lo do quadro. Até 1000.",
              "Each game, with a tier_id, an igdb_id, a game_slug and a position. A game whose tier_id is not among the rows sent is skipped quietly rather than failing the save. Any game in the catalog may go in: one in the owner's or a collaborator's library shows while it is in one of them, and one in none of them stays as a catalog pick until somebody takes it off the board. Up to 1000.",
              "Cada juego, con tier_id, igdb_id, game_slug y position. Un juego cuyo tier_id no está entre las filas enviadas se omite en silencio en vez de tumbar el guardado. Cualquier juego del catálogo entra: uno que está en la biblioteca del dueño o de un colaborador aparece mientras esté en alguna de ellas, y uno que no está en ninguna queda como elección del catálogo hasta que alguien lo quite del tablero. Hasta 1000.",
            ],
          },
          {
            name: "revision",
            type: "integer",
            note: [
              "A revision do quadro que você leu (GET /api/v1/lists/{id}/tiers). Opcional.",
              "The board's revision you read (GET /api/v1/lists/{id}/tiers). Optional.",
              "La revision del tablero que leíste (GET /api/v1/lists/{id}/tiers). Opcional.",
            ],
          },
        ],
      },
      {
        method: "PATCH",
        path: "/api/v1/lists/{id}/tiers/pool",
        scope: "lists.write",
        bucket: "write",
        summary: [
          "Tira um jogo da sua pool nesta tierlist, ou o devolve. A pool é a sua própria biblioteca menos o que já está no quadro: o jogo continua na biblioteca, e só a sua pool deste quadro deixa de oferecê-lo. Só quem edita o quadro (o dono ou um colaborador), e só numa tierlist; repetir não muda nada. Responde igdb_id e hidden.",
          "Takes a game out of your pool on this tierlist, or puts it back. The pool is your own library minus what is already on the board: the game stays in the library, and only your pool on this board stops offering it. Only somebody who edits the board (its owner or a collaborator), and only on a tierlist; repeating it changes nothing. Answers igdb_id and hidden.",
          "Quita un juego de tu pool en esta tierlist, o lo devuelve. El pool es tu propia biblioteca menos lo que ya está en el tablero: el juego sigue en la biblioteca, y solo tu pool de este tablero deja de ofrecerlo. Solo quien edita el tablero (el dueño o un colaborador), y solo en una tierlist; repetirlo no cambia nada. Responde igdb_id y hidden.",
        ],
        body: [
          {
            name: "igdb_id",
            type: "integer",
            required: true,
            note: ["O jogo.", "The game.", "El juego."],
          },
          {
            name: "hidden",
            type: "boolean",
            required: true,
            note: [
              "true tira da pool; false devolve.",
              "true takes it out of the pool; false puts it back.",
              "true lo quita del pool; false lo devuelve.",
            ],
          },
        ],
      },
      {
        method: "POST",
        path: "/api/v1/lists/{id}/items",
        scope: "lists.write",
        bucket: "write",
        summary: join(
          [
            "Adiciona um jogo a uma lista. Responde 201 com o item, cell incluída. Uma tierlist não recebe jogos aqui: eles vão no quadro, em PUT /api/v1/lists/{id}/tiers.",
            "Add a game to a list. Answers 201 with the item, cell included. A tier list takes no games here: they go on its board, at PUT /api/v1/lists/{id}/tiers.",
            "Agrega un juego a una lista. Responde 201 con el elemento, cell incluida. Una tierlist no recibe juegos aquí: van en su tablero, en PUT /api/v1/lists/{id}/tiers.",
          ],
          BINGO_CELLS,
          [
            "Numa cartela, o jogo vai para cell, quando vem, ou para a primeira casa livre; um jogo que já está na cartela é devolvido onde está. Dono e colaboradores adicionam. Uma cartela cheia é 400 invalid_request com reason card_full; uma casa ocupada, 409 conflict com reason cell_taken; cell 12 é 400 com reason invalid_cell; cell numa lista que não é cartela, 400 com reason not_a_card.",
            "On a card, the game goes into cell, when sent, or into the first free cell; a game already on the card is answered where it is. The owner and collaborators add. A full card is 400 invalid_request with reason card_full; a taken cell, 409 conflict with reason cell_taken; cell 12 is 400 with reason invalid_cell; a cell on a list that is not a card, 400 with reason not_a_card.",
            "En un cartón, el juego va a cell, cuando viene, o a la primera casilla libre; un juego que ya está en el cartón se devuelve donde está. El dueño y los colaboradores añaden. Un cartón lleno es 400 invalid_request con reason card_full; una casilla ocupada, 409 conflict con reason cell_taken; cell 12 es 400 con reason invalid_cell; cell en una lista que no es cartón, 400 con reason not_a_card.",
          ],
        ),
        body: [
          { name: "igdb_id", type: "integer", required: true, note: GAME_ID },
          {
            name: "game_slug",
            type: "string",
            required: true,
            note: GAME_SLUG,
          },
          {
            name: "cell",
            type: "integer",
            note: [
              "Só numa cartela de bingo: a casa, de 0 a 24, menos a 12, que tem de estar livre. Sem ela, a primeira casa livre.",
              "Only on a bingo card: the cell, 0 to 24 but not 12, which must be free. Without it, the first free cell.",
              "Solo en un cartón de bingo: la casilla, de 0 a 24 salvo la 12, que tiene que estar libre. Sin ella, la primera casilla libre.",
            ],
          },
        ],
      },
      {
        method: "PATCH",
        path: "/api/v1/lists/{id}/items/{item_id}",
        scope: "lists.write",
        bucket: "write",
        summary: [
          "Anota um item, muda a aparência dele na lista, ou o move de lugar. Posição e direção são dois jeitos de dizer a mesma coisa, então mande um ou outro. Numa cartela de bingo, cell move o jogo para outra casa. Responde o item, cell incluída.",
          "Note an item, change how it looks in the list, or move it. Position and direction are two ways of saying the same thing, so send one or the other. On a bingo card, cell moves the game to another cell. Answers the item, cell included.",
          "Anota un elemento, cambia cómo se ve en la lista, o lo mueve. Posición y dirección son dos formas de decir lo mismo, así que envía una u otra. En un cartón de bingo, cell mueve el juego a otra casilla. Responde el elemento, cell incluida.",
        ],
        body: [
          {
            name: "note",
            type: "string",
            note: join(caption("listItem"), [
              "Um texto vazio tira a nota.",
              "An empty text takes the note away.",
              "Un texto vacío quita la nota.",
            ]),
          },
          {
            name: "mark_mode",
            type: "string",
            note: [
              "COLOR ou DIM, ou null para tirar o destaque. É só aparência: o que ela significa é o autor que diz, na descrição da lista. O sistema não associa cor a estado nenhum.",
              "COLOR or DIM, or null to remove the treatment. It is appearance only: what it means is the author's to say, in the list's description. The system never ties a colour to a state.",
              "COLOR o DIM, o null para quitar el destacado. Es solo apariencia: lo que significa lo dice el autor, en la descripción de la lista. El sistema nunca asocia un color a un estado.",
            ],
          },
          {
            name: "mark_color",
            type: "string",
            note: [
              "Com mark_mode COLOR: RED, ORANGE, YELLOW, GREEN, CYAN, BLUE, PURPLE, PINK ou NEUTRAL.",
              "With mark_mode COLOR: RED, ORANGE, YELLOW, GREEN, CYAN, BLUE, PURPLE, PINK or NEUTRAL.",
              "Con mark_mode COLOR: RED, ORANGE, YELLOW, GREEN, CYAN, BLUE, PURPLE, PINK o NEUTRAL.",
            ],
          },
          {
            name: "marked",
            type: "boolean",
            note: [
              'Descontinuado. Era "concluído", que é um significado só entre muitos. true vira mark_mode DIM e false tira o destaque.',
              'Deprecated. It meant "done", which is one meaning out of many. true becomes mark_mode DIM and false removes the treatment.',
              "Obsoleto. Significaba «completado», que es un significado entre muchos. true se vuelve mark_mode DIM y false quita el destacado.",
            ],
          },
          {
            name: "position",
            type: "integer",
            note: [
              "A posição exata, contando de 0.",
              "The exact position, counting from 0.",
              "La posición exacta, contando desde 0.",
            ],
          },
          {
            name: "direction",
            type: "string",
            note: [
              "up, down ou top, para mover sem saber a posição.",
              "up, down or top, to move without knowing the position.",
              "up, down o top, para mover sin saber la posición.",
            ],
          },
          {
            name: "cell",
            type: "integer",
            note: [
              "Só numa cartela de bingo, e só o dono: a casa para onde o jogo vai, de 0 a 24, menos a 12. Se outro jogo estiver lá, os dois trocam de lugar: o outro vai para a casa que este deixou. Um colaborador recebe 403 forbidden; cell 12, 400 com reason invalid_cell.",
              "Only on a bingo card, and only its owner: the cell the game goes to, 0 to 24 but not 12. If another game is there, the two swap: the other goes to the cell this one left. A collaborator gets 403 forbidden; cell 12, 400 with reason invalid_cell.",
              "Solo en un cartón de bingo, y solo su dueño: la casilla adonde va el juego, de 0 a 24 salvo la 12. Si hay otro juego ahí, los dos se intercambian: el otro va a la casilla que este dejó. Un colaborador recibe 403 forbidden; cell 12, 400 con reason invalid_cell.",
            ],
          },
        ],
      },
      {
        method: "PUT",
        path: "/api/v1/lists/{id}/marks",
        scope: "lists.write",
        bucket: "write",
        summary: [
          "Substitui de uma vez as marcas de quem chama numa cartela de bingo. Cada pessoa marca a própria cartela, e ninguém mais vê essas marcas, o dono da cartela incluído; elas voltam em viewer_marks no GET /api/v1/lists/{id}. Responde { data: { item_ids } }, as marcas como ficaram, na ordem das casas. A casa LIVRE está sempre marcada e nunca é enviada. Uma marca é de um jogo, não de uma casa: segue o jogo quando o dono o move, e some com ele. Uma lista que quem chama não pode ver é 404 not_found; um id que não é de um item desta cartela é 400 invalid_request com reason not_on_card, e nada é gravado; uma lista que não é cartela, 400 com reason not_a_card. Marcar tem um limite da conta, 120 marcas novas a cada 5 minutos, e depois 429 rate_limited com retry_after; o que já estava marcado e tirar marcas não contam. Para marcar os que você jogou, envie as marcas atuais mais os itens cujos jogos você jogou.",
          "Replaces the caller's marks on a bingo card, all at once. Every person marks their own card, and nobody else sees those marks, the card's owner included; they come back as viewer_marks on GET /api/v1/lists/{id}. Answers { data: { item_ids } }, the marks as they now are, in cell order. The FREE cell is always marked and is never sent. A mark is on a game, not a cell: it follows the game when the owner moves it, and goes with it. A list the caller may not see is 404 not_found; an id that is not an item of this card is 400 invalid_request with reason not_on_card, and nothing is written; a list that is not a card, 400 with reason not_a_card. Marking has an account limit, 120 new marks every 5 minutes, then 429 rate_limited with retry_after; marks already there and taking marks off do not count. To mark the ones you played, send the current marks plus the items whose games you played.",
          "Reemplaza de una vez las marcas de quien llama en un cartón de bingo. Cada persona marca su propio cartón, y nadie más ve esas marcas, el dueño del cartón incluido; vuelven en viewer_marks en GET /api/v1/lists/{id}. Responde { data: { item_ids } }, las marcas como quedaron, en el orden de las casillas. La casilla LIBRE siempre está marcada y nunca se envía. Una marca es de un juego, no de una casilla: sigue al juego cuando el dueño lo mueve, y se va con él. Una lista que quien llama no puede ver es 404 not_found; un id que no es de un elemento de este cartón es 400 invalid_request con reason not_on_card, y no se graba nada; una lista que no es cartón, 400 con reason not_a_card. Marcar tiene un límite de la cuenta, 120 marcas nuevas cada 5 minutos, y después 429 rate_limited con retry_after; lo que ya estaba marcado y quitar marcas no cuentan. Para marcar los que jugaste, envía las marcas actuales más los elementos cuyos juegos jugaste.",
        ],
        body: [
          {
            name: "item_ids",
            type: "array",
            required: true,
            note: [
              "Os ids dos itens da cartela a deixar marcados, até 24; [] tira todas.",
              "The ids of the card's items to leave marked, up to 24; [] takes them all off.",
              "Los ids de los elementos del cartón que quedan marcados, hasta 24; [] las quita todas.",
            ],
          },
        ],
        example: `{ "data": { "item_ids": ["5d0c2c55-...", "a1f39e0b-..."] } }`,
      },
      {
        method: "DELETE",
        path: "/api/v1/lists/{id}/items/{item_id}",
        scope: "lists.write",
        bucket: "write",
        summary: [
          "Tira um jogo da lista.",
          "Take a game out of the list.",
          "Saca un juego de la lista.",
        ],
      },
    ],
  },
  {
    slug: "screenshots",
    title: ["Galeria", "Gallery", "Galería"],
    blurb: [
      "A Galeria do dono: shots, que são imagens, e clips, que são vídeos curtos. Publicar um é o único lugar em que esta API recebe um formulário em vez de JSON, porque uma imagem ou um vídeo são bytes.",
      "The owner's Gallery: shots, which are pictures, and clips, which are short videos. Publishing one is the single place this API takes a form instead of JSON, because a picture or a video is bytes.",
      "La Galería del dueño: shots, que son imágenes, y clips, que son videos cortos. Publicar uno es el único lugar donde esta API recibe un formulario en vez de JSON, porque una imagen o un video son bytes.",
    ],
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/screenshots/{id}",
        scope: "screenshots.read",
        bucket: "read",
        summary: join(
          [
            "Um shot ou clip visível e seu autor. Os removidos não aparecem. kind diz qual é: shot ou clip. Traz a miniatura como a listagem do dono: thumbnail_url, thumbnail_width e thumbnail_height, ou null. Um clip traz também video_url, video_container, video_codec, audio_codec, duration_ms, frame_rate e video_bytes, e o seu image_url é o pôster. context.standing (o nível do autor: level, xp e de onde ele veio) está descontinuado: o uloggd não mostra mais níveis desde 21 de outubro de 2026, e o campo continua só por compatibilidade até sair na v2.",
            "A visible shot or clip and its author. Removed ones do not appear. kind says which: shot or clip. It carries the thumbnail as the owner's listing does: thumbnail_url, thumbnail_width and thumbnail_height, or null. A clip also carries video_url, video_container, video_codec, audio_codec, duration_ms, frame_rate and video_bytes, and its image_url is the poster. context.standing (the author's level: level, xp and where it came from) is deprecated: uloggd has not shown levels since 21 October 2026, and the field remains only for compatibility until it is removed in v2.",
            "Un shot o clip visible y su autor. Los eliminados no aparecen. kind dice cuál es: shot o clip. Trae la miniatura como el listado del dueño: thumbnail_url, thumbnail_width y thumbnail_height, o null. Un clip trae también video_url, video_container, video_codec, audio_codec, duration_ms, frame_rate y video_bytes, y su image_url es el póster. context.standing (el nivel del autor: level, xp y de dónde vino) está obsoleto: uloggd ya no muestra niveles desde el 21 de octubre de 2026, y el campo sigue solo por compatibilidad hasta salir en la v2.",
          ],
          DESCRIPTION_TEXT,
        ),
      },
      {
        method: "GET",
        path: "/api/v1/screenshots",
        scope: "screenshots.read",
        bucket: "read",
        summary: [
          "Os shots e clips do dono, mais recentes primeiro. Os removidos ficam de fora. Cada um traz kind (shot ou clip), image_url, a imagem inteira (num clip, o pôster), e thumbnail_url com thumbnail_width e thumbnail_height: uma miniatura WebP de até 640 pixels de largura para grades e cartões, ou null num shot que ainda não tem uma, e então use image_url. Um clip traz também o vídeo: video_url, video_container (webm ou mp4), video_codec (vp9 ou h264), audio_codec (opus, aac, ou null num clip sem som), duration_ms, frame_rate e video_bytes. Um shot não traz nenhum desses campos.",
          "The owner's shots and clips, newest first. Removed ones are left out. Each carries kind (shot or clip), image_url, the whole picture (a clip's poster), and thumbnail_url with thumbnail_width and thumbnail_height: a WebP of at most 640 pixels across for grids and cards, or null on a shot that has none yet, when image_url is the one to use. A clip also carries its video: video_url, video_container (webm or mp4), video_codec (vp9 or h264), audio_codec (opus, aac, or null on a clip without sound), duration_ms, frame_rate and video_bytes. A shot carries none of those fields.",
          "Los shots y clips del dueño, los más recientes primero. Los eliminados quedan fuera. Cada uno trae kind (shot o clip), image_url, la imagen entera (en un clip, el póster), y thumbnail_url con thumbnail_width y thumbnail_height: una miniatura WebP de hasta 640 píxeles de ancho para cuadrículas y tarjetas, o null en un shot que todavía no tiene una, y entonces usa image_url. Un clip trae también su video: video_url, video_container (webm o mp4), video_codec (vp9 o h264), audio_codec (opus, aac, o null en un clip sin sonido), duration_ms, frame_rate y video_bytes. Un shot no trae ninguno de esos campos.",
        ],
      },
      {
        method: "POST",
        path: "/api/v1/screenshots",
        scope: "screenshots.write",
        bucket: "write",
        summary: [
          "Publica um shot ou um clip, como multipart/form-data e não JSON: a imagem em image ou o vídeo em video, nunca os dois. Uma imagem é reduzida para caber em 1920 por 1080, nunca ampliada, e guardada como um AVIF de cerca de 650 KB; uma que passe de 2 MB mesmo assim é recusada. Um clip já chega codificado, e o servidor nunca o recodifica: ele confere o arquivo, faz uma cópia sem nenhum metadado, passa quadros-chave espalhados por ele pela verificação de conteúdo (que marca o clip como sensível, sem recusá-lo) e tira o pôster, um AVIF feito do mesmo jeito, do momento poster_ms. Ao lado de cada um vai uma miniatura WebP de até 640 pixels de largura. Responde 201 com o shot ou o clip como as leituras o trazem, com kind e, num clip, o vídeo; thumbnail_url, thumbnail_width e thumbnail_height são null num shot cuja miniatura não pôde ser feita, e ele é publicado assim mesmo. Uma conta pode publicar vinte por hora, shots e clips juntos, contados à parte da cota da chave, porque um arquivo custa armazenamento e não uma linha; e no máximo 10 clips a cada 24 horas, guardando no máximo 300 clips e 1 GiB de vídeo. Um corpo acima de 15 MB é 400 invalid_request com reason too_large, seja de um shot ou de um clip: o tipo só se sabe depois de ler o formulário, e o vídeo de um clip é então conferido contra os 7 MB (clip_size). Um clip recusado é 400 invalid_request com reason: clip_container (não é WebM nem MP4, ou o conteúdo não é o que diz ser), clip_codec (não é VP9 com Opus em WebM nem H.264 com AAC em MP4), clip_tracks (mais de um vídeo, mais de um áudio ou qualquer outra trilha), clip_duration (mais de 60 segundos, ou tempos que não batem com a duração), clip_size (mais de 7 MB), clip_dimensions (mais de 1920 pixels no lado maior, menos de 16, ou mais de 60 quadros por segundo), clip_keyframes (mais de 2,5 segundos sem um quadro-chave), clip_corrupt (não dá para ler) ou clip_poster (o pôster daquele momento continua pesado demais: escolha outro poster_ms). 429 rate_limited com reason clip_quota_daily e retry_after (em segundos) quando os 10 do dia já foram, ou com reason busy e retry_after 5 quando o processamento de clips está ocupado (esta API responde um processamento cheio como um limite a esperar, com 429, nunca 503); 409 conflict com reason clip_quota_total e limit (clips ou bytes) quando a conta já guarda 300 clips ou este a levaria além de 1 GiB; 500 internal com reason screening_unavailable ou upload_failed quando a verificação ou a hospedagem falham.",
          "Publish a shot or a clip, as multipart/form-data rather than JSON: the picture in image or the video in video, never both. A picture is shrunk to fit 1920 by 1080, never enlarged, and stored as an AVIF of about 650 KB; one still over 2 MB after that is refused. A clip arrives already encoded and the server never transcodes it: it checks the file, makes a copy without any metadata, passes keyframes spread across it through the content check (which marks the clip sensitive rather than refusing it) and takes the poster, an AVIF made the same way, at the poster_ms moment. A WebP thumbnail of at most 640 pixels across is stored beside either. Answers 201 with the shot or clip as the reads carry it, with kind and, on a clip, its video; thumbnail_url, thumbnail_width and thumbnail_height are null on a shot whose thumbnail could not be made, which is published anyway. An account may publish twenty an hour, shots and clips together, counted apart from the key's allowance because a file costs storage rather than a row; and at most 10 clips in 24 hours, holding at most 300 clips and 1 GiB of video. A body over 15 MB is 400 invalid_request with reason too_large, for a shot or a clip alike: the kind is only known once the form is read, and a clip's video is then held to 7 MB (clip_size). A refused clip is 400 invalid_request with a reason: clip_container (not WebM or MP4, or the content is not what it claims), clip_codec (not VP9 with Opus in WebM or H.264 with AAC in MP4), clip_tracks (more than one video, more than one audio, or any other track), clip_duration (over 60 seconds, or timestamps that disagree with the duration), clip_size (over 7 MB), clip_dimensions (over 1920 pixels on the long side, under 16, or over 60 frames a second), clip_keyframes (over 2.5 seconds without a keyframe), clip_corrupt (it cannot be read) or clip_poster (the poster at that moment stays too heavy: choose another poster_ms). 429 rate_limited with reason clip_quota_daily and retry_after (in seconds) when the day's 10 are used, or with reason busy and retry_after 5 when clip processing is full (this API answers a full worker as a limit to wait out, with 429, never 503); 409 conflict with reason clip_quota_total and limit (clips or bytes) when the account already holds 300 clips or this one would take it past 1 GiB; 500 internal with reason screening_unavailable or upload_failed when the check or the host fails.",
          "Publica un shot o un clip, como multipart/form-data y no JSON: la imagen en image o el video en video, nunca los dos. Una imagen se reduce para caber en 1920 por 1080, nunca se amplía, y se guarda como un AVIF de unos 650 KB; una que siga por encima de 2 MB se rechaza. Un clip llega ya codificado, y el servidor nunca lo recodifica: comprueba el archivo, hace una copia sin ningún metadato, pasa fotogramas clave repartidos por él por la verificación de contenido (que marca el clip como sensible, sin rechazarlo) y saca el póster, un AVIF hecho de la misma manera, del momento poster_ms. Al lado de cada uno va una miniatura WebP de hasta 640 píxeles de ancho. Responde 201 con el shot o el clip como lo traen las lecturas, con kind y, en un clip, el video; thumbnail_url, thumbnail_width y thumbnail_height son null en un shot cuya miniatura no se pudo hacer, que se publica igual. Una cuenta puede publicar veinte por hora, shots y clips juntos, contados aparte de la cuota de la llave, porque un archivo cuesta almacenamiento y no una fila; y como máximo 10 clips cada 24 horas, guardando como máximo 300 clips y 1 GiB de video. Un cuerpo de más de 15 MB es 400 invalid_request con reason too_large, sea de un shot o de un clip: el tipo solo se sabe después de leer el formulario, y el video de un clip se compara entonces con los 7 MB (clip_size). Un clip rechazado es 400 invalid_request con reason: clip_container (no es WebM ni MP4, o el contenido no es lo que dice ser), clip_codec (no es VP9 con Opus en WebM ni H.264 con AAC en MP4), clip_tracks (más de un video, más de un audio o cualquier otra pista), clip_duration (más de 60 segundos, o tiempos que no coinciden con la duración), clip_size (más de 7 MB), clip_dimensions (más de 1920 píxeles en el lado mayor, menos de 16, o más de 60 fotogramas por segundo), clip_keyframes (más de 2,5 segundos sin un fotograma clave), clip_corrupt (no se puede leer) o clip_poster (el póster de ese momento sigue siendo demasiado pesado: elige otro poster_ms). 429 rate_limited con reason clip_quota_daily y retry_after (en segundos) cuando ya se usaron los 10 del día, o con reason busy y retry_after 5 cuando el procesamiento de clips está ocupado (esta API responde un procesamiento lleno como un límite que hay que esperar, con 429, nunca 503); 409 conflict con reason clip_quota_total y limit (clips o bytes) cuando la cuenta ya guarda 300 clips o este la llevaría por encima de 1 GiB; 500 internal con reason screening_unavailable o upload_failed cuando la verificación o el alojamiento fallan.",
        ],
        body: [
          {
            name: "image",
            type: "file",
            note: [
              "Um shot: JPEG, PNG, WebP, GIF ou AVIF, até 15 MB e 40 milhões de pixels, com o conteúdo do tipo enviado. Uma imagem animada é recusada. Envie image ou video.",
              "A shot: JPEG, PNG, WebP, GIF or AVIF, up to 15 MB and 40 million pixels, its content of the type sent. An animated picture is refused. Send image or video.",
              "Un shot: JPEG, PNG, WebP, GIF o AVIF, hasta 15 MB y 40 millones de píxeles, con el contenido del tipo enviado. Una imagen animada se rechaza. Envía image o video.",
            ],
          },
          {
            name: "video",
            type: "file",
            note: [
              "Um clip: VP9 com Opus em WebM, ou H.264 (Baseline, Main ou High, 8 bits) com AAC-LC em MP4, até 7 MB (7340032 bytes), 60 segundos, 1920 pixels no lado maior e 60 quadros por segundo, com um quadro-chave pelo menos a cada 2,5 segundos, uma trilha de vídeo e no máximo uma de áudio. Sem som também vale.",
              "A clip: VP9 with Opus in WebM, or H.264 (Baseline, Main or High, 8-bit) with AAC-LC in MP4, up to 7 MB (7340032 bytes), 60 seconds, 1920 pixels on the long side and 60 frames a second, with a keyframe at least every 2.5 seconds, one video track and at most one audio track. Silent is fine.",
              "Un clip: VP9 con Opus en WebM, o H.264 (Baseline, Main o High, 8 bits) con AAC-LC en MP4, hasta 7 MB (7340032 bytes), 60 segundos, 1920 píxeles en el lado mayor y 60 fotogramas por segundo, con un fotograma clave al menos cada 2,5 segundos, una pista de video y como máximo una de audio. Sin sonido también vale.",
            ],
          },
          {
            name: "poster_ms",
            type: "integer",
            note: [
              "Num clip, o momento do pôster em milissegundos, de 0 a 60000; sem ele, o primeiro quadro. O pôster é o quadro-chave nesse momento ou logo antes dele, decodificado pelo servidor.",
              "On a clip, the poster's moment in milliseconds, 0 to 60000; without it, the first frame. The poster is the keyframe at or just before that moment, decoded by the server.",
              "En un clip, el momento del póster en milisegundos, de 0 a 60000; sin él, el primer fotograma. El póster es el fotograma clave en ese momento o justo antes, decodificado por el servidor.",
            ],
          },
          { name: "igdb_id", type: "integer", required: true, note: GAME_ID },
          {
            name: "game_slug",
            type: "string",
            required: true,
            note: GAME_SLUG,
          },
          { name: "description", type: "string", note: caption("shot") },
          { name: "visibility", type: "string", note: VISIBILITY },
          {
            name: "contains_spoilers",
            type: "string",
            note: [
              'Campos de formulário são texto, então aqui vai a palavra "true" e não um booleano.',
              'Form fields are text, so this is the word "true" rather than a boolean.',
              'Los campos de formulario son texto, así que aquí va la palabra "true" y no un booleano.',
            ],
          },
          {
            name: "sensitive",
            type: "string",
            note: [
              'Também a palavra "true".',
              'Likewise the word "true".',
              'También la palabra "true".',
            ],
          },
        ],
        example: `curl {{siteUrl}}/api/v1/screenshots \\
  -H "Authorization: Bearer ulg_live_..." \\
  -F image=@shot.png \\
  -F igdb_id=14593 \\
  -F game_slug=hollow-knight \\
  -F "description=The first time the city opens up"

curl {{siteUrl}}/api/v1/screenshots \\
  -H "Authorization: Bearer ulg_live_..." \\
  -F video=@clip.webm \\
  -F poster_ms=4200 \\
  -F igdb_id=14593 \\
  -F game_slug=hollow-knight`,
      },
      {
        method: "PATCH",
        path: "/api/v1/screenshots/{id}",
        scope: "screenshots.write",
        bucket: "write",
        summary: [
          "Altera a descrição, os avisos, a visibilidade, a pasta ou comments_scope de um shot ou clip. O arquivo em si (a imagem, ou o vídeo e o seu pôster) não muda: para trocá-lo, publique outro e remova este. A resposta traz kind e, num clip, o vídeo.",
          "Change the description, the warnings, the visibility, the folder or comments_scope of a shot or clip. The file itself (the picture, or the video and its poster) does not change: to replace it, publish another and remove this one. The answer carries kind and, on a clip, the video.",
          "Cambia la descripción, los avisos, la visibilidad, la carpeta o comments_scope de un shot o clip. El archivo en sí (la imagen, o el video y su póster) no cambia: para reemplazarlo, publica otro y elimina este. La respuesta trae kind y, en un clip, el video.",
        ],
        body: [
          {
            name: "description",
            type: "string",
            note: join(caption("shot"), [
              "Um texto vazio tira a descrição; sem o campo, ou com null, ela fica como está.",
              "An empty text takes the description away; leaving the field out, or null, keeps it.",
              "Un texto vacío quita la descripción; sin el campo, o con null, se queda como está.",
            ]),
          },
          {
            name: "contains_spoilers",
            type: "boolean",
            note: [
              "Aqui é JSON, então é um booleano de verdade.",
              "This one is JSON, so it is a real boolean.",
              "Aquí es JSON, así que es un booleano de verdad.",
            ],
          },
          {
            name: "sensitive",
            type: "boolean",
            note: [
              "Aqui é JSON, então é um booleano de verdade.",
              "This one is JSON, so it is a real boolean.",
              "Aquí es JSON, así que es un booleano de verdad.",
            ],
          },
          { name: "visibility", type: "string", note: VISIBILITY },
          {
            name: "folder_id",
            type: "string",
            note: [
              "O id (uuid) de uma pasta sua da Galeria, para mover o item para ela, ou null para levá-lo à raiz. Uma pasta que não é sua responde not_found. Mover um item não muda a data de edição dele.",
              "The id (uuid) of one of your Gallery folders, to move the item into it, or null to take it to the root. A folder that is not yours answers not_found. Moving an item does not change its edited time.",
              "El id (uuid) de una de tus carpetas de la Galería, para mover el elemento a ella, o null para llevarlo a la raíz. Una carpeta que no es tuya responde not_found. Mover un elemento no cambia su fecha de edición.",
            ],
          },
        ],
      },
      {
        method: "DELETE",
        path: "/api/v1/screenshots/{id}",
        scope: "screenshots.write",
        bucket: "write",
        summary: [
          "Remove um shot ou clip, da listagem e do serviço onde os seus arquivos estavam hospedados: a imagem, ou o vídeo, o pôster e a miniatura. Se uma sessão o tinha como momento, esse momento sai dos eventos da sessão junto com ele.",
          "Remove a shot or clip, from the listing and from the host its files were stored on: the picture, or the video, its poster and its thumbnail. If a session held it as a moment, that moment leaves the session's events with it.",
          "Elimina un shot o clip, del listado y del servicio donde estaban alojados sus archivos: la imagen, o el video, su póster y su miniatura. Si una sesión lo tenía como momento, ese momento sale de los eventos de la sesión con él.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/screenshots/folders",
        scope: "screenshots.read",
        bucket: "read",
        summary: [
          "As pastas da Galeria de quem pergunta, na ordem que deu a elas, cada uma com id e public_id (o primeiro é o que um item aponta, o segundo é o que vai no endereço), name, position, created_at, shots e clips (quantos de cada estão nela) e covers, até quatro imagens dos itens mais novos, sem spoiler nem conteúdo sensível. unfiled conta os itens que não estão em nenhuma pasta. Uma pasta é só um título sobre os próprios itens: não tem visibilidade, então arquivar um shot privado não o publica e arquivar um público não o esconde.",
          "The caller's Gallery folders, in the order they gave them, each with an id and a public_id (the first is what an item points at, the second is what goes in an address), name, position, created_at, shots and clips (how many of each are in it) and covers, up to four pictures of its newest items, none a spoiler or sensitive. unfiled counts the items in no folder. A folder is only a heading over one's own items: it has no visibility, so filing a private shot does not publish it and filing a public one does not hide it.",
          "Las carpetas de la Galería de quien pregunta, en el orden que les dio, cada una con id y public_id (el primero es lo que apunta un elemento, el segundo lo que va en la dirección), name, position, created_at, shots y clips (cuántos de cada hay en ella) y covers, hasta cuatro imágenes de sus elementos más nuevos, sin spoilers ni contenido sensible. unfiled cuenta los elementos sin carpeta. Una carpeta es solo un título sobre los propios elementos: no tiene visibilidad, así que archivar un shot privado no lo publica y archivar uno público no lo esconde.",
        ],
      },
      {
        method: "POST",
        path: "/api/v1/screenshots/folders",
        scope: "screenshots.write",
        bucket: "write",
        summary: [
          "Cria uma pasta na Galeria. Pedir um nome que já existe devolve a pasta que já existe, e `created` diz o que aconteceu. São até 100 pastas por conta; a centésima primeira é recusada com 22023 (gallery_folder_limit).",
          "Makes a Gallery folder. Asking for a name that already exists answers with that folder, and `created` says which happened. An account has at most 100 folders; the hundred and first is refused with 22023 (gallery_folder_limit).",
          "Crea una carpeta en la Galería. Pedir un nombre que ya existe devuelve esa carpeta, y `created` dice qué pasó. Una cuenta tiene hasta 100 carpetas; la ciento uno se rechaza con 22023 (gallery_folder_limit).",
        ],
        body: [
          {
            name: "name",
            type: "string",
            required: true,
            note: [
              "Até 60 caracteres.",
              "Up to 60 characters.",
              "Hasta 60 caracteres.",
            ],
          },
          {
            name: "position",
            type: "integer",
            note: [
              "A ordem do dono, de 0 a 999.",
              "The owner's own order, 0 to 999.",
              "El orden del dueño, de 0 a 999.",
            ],
          },
        ],
      },
      {
        method: "PATCH",
        path: "/api/v1/screenshots/folders/{id}",
        scope: "screenshots.write",
        bucket: "write",
        summary: [
          "Renomeia uma pasta da Galeria ou a move na ordem. Aceita o id ou o public_id. A pasta de outra pessoa não é recusada: ela simplesmente não existe para quem pergunta (not_found).",
          "Renames a Gallery folder or moves it in the order. Takes the id or the public_id. Somebody else's folder is not refused: it simply is not there for the asker (not_found).",
          "Renombra una carpeta de la Galería o la mueve en el orden. Acepta el id o el public_id. La carpeta de otra persona no se rechaza: sencillamente no existe para quien pregunta (not_found).",
        ],
        body: [
          { name: "name", type: "string", note: upTo(60) },
          {
            name: "position",
            type: "integer",
            note: ["0 a 999.", "0 to 999.", "0 a 999."],
          },
        ],
      },
      {
        method: "DELETE",
        path: "/api/v1/screenshots/folders/{id}",
        scope: "screenshots.write",
        bucket: "write",
        summary: [
          "Esquece uma pasta da Galeria. Os shots e clips dentro dela voltam para a raiz da Galeria, sem pasta, e continuam existindo.",
          "Forgets a Gallery folder. The shots and clips in it go back to the Gallery's root, in no folder, and stay.",
          "Olvida una carpeta de la Galería. Los shots y clips que había vuelven a la raíz de la Galería, sin carpeta, y siguen existiendo.",
        ],
      },
    ],
  },
  {
    slug: "social",
    title: ["Social", "Social", "Social"],
    blurb: [
      "Com quem o dono está conectado. Este escopo diz quem, nunca o que essas contas têm.",
      "Who the owner is connected to. This scope says who, never what those accounts hold.",
      "Con quién está conectado el dueño. Este permiso dice quién, nunca qué tienen esas cuentas.",
    ],
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/social/followers",
        scope: "social.read",
        bucket: "read",
        summary: [
          "Contas que seguem o dono.",
          "Accounts following the owner.",
          "Cuentas que siguen al dueño.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/social/following",
        scope: "social.read",
        bucket: "read",
        summary: [
          "Contas que o dono segue.",
          "Accounts the owner follows.",
          "Cuentas que el dueño sigue.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/social/blocks",
        scope: "social.read",
        bucket: "read",
        summary: [
          "Quem o dono bloqueou. A direção contrária não existe: uma conta lê os bloqueios que fez, nunca os que sofreu.",
          "Who the owner has blocked. The other direction does not exist: an account reads the blocks it made, never the ones made against it.",
          "A quién ha bloqueado el dueño. La dirección contraria no existe: una cuenta lee los bloqueos que hizo, nunca los que recibió.",
        ],
        query: [
          { name: "page", type: "integer", note: PAGE_1000 },
          {
            name: "q",
            type: "string",
            note: [
              "Filtra por nome de usuário ou nome de exibição.",
              "Filters by username or display name.",
              "Filtra por nombre de usuario o nombre visible.",
            ],
          },
        ],
      },
      {
        method: "PUT",
        path: "/api/v1/social/following/{username}",
        scope: "social.write",
        bucket: "write",
        summary: [
          "Segue uma conta, ou pede para seguir se ela for privada. A resposta traz following e requested, e só um dos dois é verdadeiro. Fazer duas vezes não muda nada.",
          "Follow an account, or ask to if it is private. The answer carries following and requested, and only one of them is true. Doing it twice changes nothing.",
          "Sigue una cuenta, o pide seguirla si es privada. La respuesta trae following y requested, y solo uno de los dos es verdadero. Hacerlo dos veces no cambia nada.",
        ],
      },
      {
        method: "DELETE",
        path: "/api/v1/social/following/{username}",
        scope: "social.write",
        bucket: "write",
        summary: [
          "Deixa de seguir uma conta, ou retira o pedido que ainda não foi respondido.",
          "Unfollow an account, or withdraw a request that has not been answered.",
          "Deja de seguir una cuenta, o retira la solicitud que aún no fue respondida.",
        ],
      },
      {
        method: "PUT",
        path: "/api/v1/social/blocks/{username}",
        scope: "social.write",
        bucket: "write",
        summary: [
          "Bloqueia uma conta. Isso também desfaz o seguir nos dois sentidos, o que é decisão do banco e não desta rota.",
          "Block an account. That also undoes following in both directions, which is the database's doing rather than this route's.",
          "Bloquea una cuenta. Eso también deshace el seguimiento en ambos sentidos, lo que decide la base de datos y no esta ruta.",
        ],
      },
      {
        method: "DELETE",
        path: "/api/v1/social/blocks/{username}",
        scope: "social.write",
        bucket: "write",
        summary: [
          "Desbloqueia uma conta. Seguir de volta não é automático.",
          "Unblock an account. Following is not restored on its own.",
          "Desbloquea una cuenta. Seguir no se restaura por sí solo.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/social/follow-requests",
        scope: "social.read",
        bucket: "read",
        summary: [
          "Quem pediu para seguir uma conta privada e ainda está esperando. Só essa direção existe: o que esta conta pediu a outras é a fila delas para responder, e listá-la aqui seria ler uma decisão que ninguém tomou.",
          "Who has asked to follow a private account and is still waiting. Only that direction exists: what this account has asked of others is their queue to answer, and listing it here would be reading a decision nobody has made.",
          "Quién pidió seguir una cuenta privada y aún espera. Solo esa dirección existe: lo que esta cuenta pidió a otras es la cola de ellas, y listarla aquí sería leer una decisión que nadie tomó.",
        ],
        query: [
          { name: "page", type: "integer", note: PAGE_1000 },
          {
            name: "q",
            type: "string",
            note: [
              "Filtra por nome de usuário ou nome de exibição.",
              "Filters by username or display name.",
              "Filtra por nombre de usuario o nombre visible.",
            ],
          },
        ],
      },
      {
        method: "PUT",
        path: "/api/v1/social/follow-requests",
        scope: "social.write",
        bucket: "write",
        summary: [
          'Aceita todos os pedidos que estão esperando, de uma vez, e diz quantos: {"data": {"approved": 3}}. Cada um é aceito como na rota de um pedido só, com a mesma verificação em duas etapas quando a conta a exige. Sem all: true no corpo responde 400, porque esvaziar a fila não tem volta e não devia acontecer por engano.',
          'Accepts every waiting request at once and says how many: {"data": {"approved": 3}}. Each one is accepted as the single-request route would, with the same second-factor check when the account requires it. Without all: true in the body it answers 400, because emptying the queue cannot be undone and should not happen by mistake.',
          'Acepta todas las solicitudes en espera de una vez y dice cuántas: {"data": {"approved": 3}}. Cada una se acepta como en la ruta de una sola solicitud, con la misma verificación en dos pasos cuando la cuenta la exige. Sin all: true en el cuerpo responde 400, porque vaciar la cola no tiene vuelta y no debería pasar por error.',
        ],
        body: [
          {
            name: "all",
            type: "boolean",
            required: true,
            note: ["Precisa ser true.", "Must be true.", "Tiene que ser true."],
          },
        ],
      },
      {
        method: "DELETE",
        path: "/api/v1/social/follow-requests",
        scope: "social.write",
        bucket: "write",
        summary: [
          'Recusa todos os pedidos que estão esperando, de uma vez, e diz quantos: {"data": {"declined": 3}}. Sem ?all=true responde 400, pelo mesmo motivo do PUT.',
          'Declines every waiting request at once and says how many: {"data": {"declined": 3}}. Without ?all=true it answers 400, for the same reason as the PUT.',
          'Rechaza todas las solicitudes en espera de una vez y dice cuántas: {"data": {"declined": 3}}. Sin ?all=true responde 400, por el mismo motivo que el PUT.',
        ],
        query: [
          {
            name: "all",
            type: "boolean",
            required: true,
            note: ["Precisa ser true.", "Must be true.", "Tiene que ser true."],
          },
        ],
      },
      {
        method: "PUT",
        path: "/api/v1/social/follow-requests/{username}",
        scope: "social.write",
        bucket: "write",
        summary: [
          "Aceita um pedido. Quem não estava esperando responde 404, em vez de um sucesso silencioso: aprovar um pedido que foi retirado não devia parecer aprovado.",
          "Accepts a request. An account that was not waiting answers 404 rather than a silent success: approving a request that was withdrawn should not read as approved.",
          "Acepta una solicitud. Quien no estaba esperando responde 404, en vez de un éxito silencioso: aprobar una solicitud retirada no debería leerse como aprobada.",
        ],
      },
      {
        method: "DELETE",
        path: "/api/v1/social/follow-requests/{username}",
        scope: "social.write",
        bucket: "write",
        summary: [
          "Recusa um pedido. Some da fila dos dois jeitos; só aceitar cria o seguir.",
          "Declines a request. It leaves the queue either way; only accepting creates the follow.",
          "Rechaza una solicitud. Sale de la cola de las dos formas; solo aceptar crea el seguimiento.",
        ],
      },
      {
        method: "POST",
        path: "/api/v1/reports",
        scope: "social.write",
        bucket: "write",
        summary: [
          "Conta à moderação sobre alguma coisa. Não existe lado de leitura, e não vai existir: uma denúncia é um recado para quem cuida delas, e deixar ver o andamento (ou deixar contar quantas vezes uma conta foi denunciada) transforma a fila em arma. A resposta diz que chegou, e nada mais. Uma pessoa tem uma denúncia aberta por coisa: denunciar de novo o mesmo perfil ou o mesmo conteúdo enquanto a primeira não foi fechada responde 409 conflict, e a primeira continua valendo.",
          "Tell moderation about something. There is no read side and there will not be one: a report is a message to the people who handle them, and letting the progress be watched (or letting anyone count how often an account has been reported) turns the queue into a weapon. The answer says it arrived, and nothing else. A person has one open report per thing: reporting the same profile or the same content again while the first is not closed answers 409 conflict, and the first one still stands.",
          "Avisa a moderación sobre algo. No hay lado de lectura, y no lo habrá: una denuncia es un recado para quienes las atienden, y dejar ver su avance (o dejar contar cuántas veces se denunció una cuenta) convierte la cola en un arma. La respuesta dice que llegó, y nada más. Una persona tiene una denuncia abierta por cosa: denunciar otra vez el mismo perfil o el mismo contenido mientras la primera no se cerró responde 409 conflict, y la primera sigue en pie.",
        ],
        body: [
          {
            name: "on",
            type: "string",
            required: true,
            note: [
              "PROFILE, REVIEW, LIST, SCREENSHOT, DIARY, PROFILE_COMMENT ou CONTENT_COMMENT.",
              "PROFILE, REVIEW, LIST, SCREENSHOT, DIARY, PROFILE_COMMENT or CONTENT_COMMENT.",
              "PROFILE, REVIEW, LIST, SCREENSHOT, DIARY, PROFILE_COMMENT o CONTENT_COMMENT.",
            ],
          },
          {
            name: "username",
            type: "string",
            note: [
              "A conta de quem publicou. Uma denúncia nomeia a conta de que trata, mesmo quando é sobre um conteúdo dela. Obrigatório.",
              "The account that published it. A report names the account it is about, even when it is about something that account published. Required.",
              "La cuenta que lo publicó. Una denuncia nombra la cuenta de la que trata, incluso cuando es sobre algo que esa cuenta publicó. Obligatorio.",
            ],
          },
          {
            name: "reason",
            type: "string",
            required: true,
            note: [
              "HARASSMENT, HATE_SPEECH, SPAM, IMPERSONATION, SEXUAL_CONTENT, CHILD_SAFETY, SELF_HARM, VIOLENCE, PRIVACY, SPOILER ou OTHER. Todos valem para qualquer tipo, menos SPOILER, que é para algo publicado (uma avaliação, sessão, lista, shot, clip ou comentário) e é recusado com 400 num PROFILE. CHILD_SAFETY, SELF_HARM e VIOLENCE vão para o começo da fila da moderação. OTHER não nomeia regra nenhuma, então pede details.",
              "HARASSMENT, HATE_SPEECH, SPAM, IMPERSONATION, SEXUAL_CONTENT, CHILD_SAFETY, SELF_HARM, VIOLENCE, PRIVACY, SPOILER or OTHER. Every one applies to any kind except SPOILER, which is for something posted (a review, session, list, shot, clip or comment) and is refused with 400 on a PROFILE. CHILD_SAFETY, SELF_HARM and VIOLENCE go to the front of moderation's queue. OTHER names no rule, so it asks for details.",
              "HARASSMENT, HATE_SPEECH, SPAM, IMPERSONATION, SEXUAL_CONTENT, CHILD_SAFETY, SELF_HARM, VIOLENCE, PRIVACY, SPOILER u OTHER. Todos valen para cualquier tipo salvo SPOILER, que es para algo publicado (una reseña, sesión, lista, shot, clip o comentario) y se rechaza con 400 en un PROFILE. CHILD_SAFETY, SELF_HARM y VIOLENCE van al principio de la cola de moderación. OTHER no nombra ninguna regla, así que pide details.",
            ],
          },
          {
            name: "id",
            type: "string",
            note: [
              "O conteúdo denunciado. Obrigatório para tudo que não seja PROFILE, onde a conta em si é o assunto.",
              "The content being reported. Required for anything but PROFILE, where the account itself is the subject.",
              "El contenido denunciado. Obligatorio para todo lo que no sea PROFILE, donde la cuenta misma es el asunto.",
            ],
          },
          {
            name: "details",
            type: "string",
            note: [
              "Até 1000 caracteres. Com OTHER é obrigatório e tem pelo menos 10, sem contar espaços nas pontas: sem isso responde 400.",
              "Up to 1000 characters. With OTHER it is required and at least 10 long, not counting spaces at either end: without that it answers 400.",
              "Hasta 1000 caracteres. Con OTHER es obligatorio y tiene al menos 10, sin contar espacios en los extremos: sin eso responde 400.",
            ],
          },
        ],
      },
    ],
  },
  {
    slug: "account",
    title: ["Conta", "Account", "Cuenta"],
    blurb: [
      "A conta em si, e não o que ela guarda: o nome, as sessões em que está entrada, os jeitos de entrar, tudo o que já escreveu, e as próprias chaves. Nada disso aceita uma chave: só uma sessão. Uma chave que pudesse criar outra chave se daria todos os escopos de uma vez, e uma que pudesse pedir a exportação estaria a um vazamento da conta inteira. Não existe escopo que torne isso seguro, então não existe escopo.",
      "The account itself rather than what it holds: its name, the sessions it is signed in on, the ways it signs in, everything it has ever written, and the keys themselves. None of it takes a key: only a session. A key that could make another key would give itself every scope at once, and one that could ask for the export would be one leak away from the whole account. There is no scope that makes this safe, so there is none.",
      "La cuenta misma y no lo que guarda: su nombre, las sesiones en que está iniciada, las formas de entrar, todo lo que ha escrito, y las llaves mismas. Nada de esto acepta una llave: solo una sesión. Una llave que pudiera crear otra llave se daría todos los permisos de una vez, y una que pudiera pedir la exportación estaría a una filtración de la cuenta entera. No hay permiso que lo haga seguro, así que no hay ninguno.",
    ],
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/account/username",
        scope: null,
        bucket: "read",
        summary: [
          "Diz se um nome está livre, antes de alguém tentar tomá-lo.",
          "Says whether a name is free, before anybody tries to take it.",
          "Dice si un nombre está libre, antes de que alguien intente tomarlo.",
        ],
        query: [
          {
            name: "q",
            type: "string",
            required: true,
            note: [
              "O nome a verificar. Um que nem sequer tem forma de nome responde disponível: false, em vez de erro.",
              "The name to check. One that is not even shaped like a name answers available: false rather than erroring.",
              "El nombre a verificar. Uno que ni siquiera tiene forma de nombre responde available: false, en vez de error.",
            ],
          },
        ],
      },
      {
        method: "PUT",
        path: "/api/v1/account/username",
        scope: null,
        bucket: "write",
        summary: [
          "Toma um nome pela primeira vez. É separado do PATCH porque são atos diferentes com regras diferentes: quem ainda não tem nome está terminando de se cadastrar, e quem já tem está se renomeando.",
          "Takes a name for the first time. Separate from the PATCH because they are different acts with different rules: an account without a name yet is finishing signing up, and one with a name is renaming.",
          "Toma un nombre por primera vez. Está separado del PATCH porque son actos distintos con reglas distintas: quien aún no tiene nombre está terminando de registrarse, y quien ya tiene se está renombrando.",
        ],
        body: [
          {
            name: "username",
            type: "string",
            required: true,
            note: [
              "De 3 a 24 caracteres entre a-z, 0-9 e _, sem começar nem terminar com _.",
              "3 to 24 characters of a-z, 0-9 and _, starting and ending with neither _.",
              "De 3 a 24 caracteres entre a-z, 0-9 y _, sin empezar ni terminar con _.",
            ],
          },
        ],
      },
      {
        method: "PATCH",
        path: "/api/v1/account/username",
        scope: null,
        bucket: "write",
        summary: [
          "Renomeia. Há um período de espera entre uma troca e a próxima, e a resposta traz next_change_at para dizer quando acaba.",
          "Renames. There is a waiting period between one change and the next, and the answer carries next_change_at to say when it ends.",
          "Renombra. Hay un periodo de espera entre un cambio y el siguiente, y la respuesta trae next_change_at para decir cuándo termina.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/index",
        scope: "profile.read",
        bucket: "read",
        summary: [
          "Conteúdo público recente para indexadores. Até 1000 itens por tipo: reviews, entries, lists e screenshots, que são shots e clips, cada um com kind (shot ou clip) e, num clip, o vídeo. RLS define a visibilidade.",
          "Recent public content for indexers. Up to 1000 items per kind: reviews, entries, lists and screenshots, which are shots and clips, each with kind (shot or clip) and, on a clip, the video. RLS defines visibility.",
          "Contenido público reciente para indexadores. Hasta 1000 elementos por tipo: reviews, entries, lists y screenshots, que son shots y clips, cada uno con kind (shot o clip) y, en un clip, el video. RLS define la visibilidad.",
        ],
      },
      {
        method: "POST",
        path: "/api/v1/account/bootstrap",
        scope: null,
        bucket: "write",
        summary: [
          "Prepara o perfil depois do login. Apenas sessão. adopt_twitch=true adota a identidade Twitch existente.",
          "Prepare the profile after sign-in. Session only. adopt_twitch=true adopts the existing Twitch identity.",
          "Prepara el perfil tras iniciar sesión. Solo sesión. adopt_twitch=true adopta la identidad Twitch existente.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/account/state",
        scope: null,
        bucket: "read",
        summary: [
          "Suspensão ativa, motivo e número de infrações da própria conta, e infraction_history: cada registro por trás desse número, do mais novo ao mais antigo, com id, reason (o tipo, guardado em português: Aviso, Suspensão ou Banimento permanente), details (as palavras da moderação, ou null), expires_at e created_at. Apenas sessão.",
          "Active suspension, reason and infraction count for the caller, and infraction_history: every entry behind that count, newest first, with id, reason (the kind, stored in Portuguese: Aviso, Suspensão or Banimento permanente), details (moderation's own words, or null), expires_at and created_at. Session only.",
          "Suspensión activa, motivo y número de infracciones de la propia cuenta, e infraction_history: cada registro detrás de ese número, del más nuevo al más antiguo, con id, reason (el tipo, guardado en portugués: Aviso, Suspensão o Banimento permanente), details (las palabras de moderación, o null), expires_at y created_at. Solo sesión.",
        ],
        example: `{
  "data": {
    "suspended": false,
    "state": null,
    "infractions": 1,
    "infraction_history": [
      {
        "id": "5c1d…",
        "reason": "Aviso",
        "details": "Spoilers sem aviso numa avaliação.",
        "expires_at": null,
        "created_at": "2026-09-14T18:02:11.204+00:00"
      }
    ],
    "username": "ada"
  }
}`,
      },
      {
        method: "GET",
        path: "/api/v1/account/birth-date",
        scope: null,
        bucket: "read",
        summary: [
          "Devolve a data de nascimento guardada e como a idade foi confirmada. Só para a sessão: as colunas são revogadas de todo mundo, e a função definidora responde por quem pergunta e por mais ninguém.",
          "Returns the stored date of birth and how the age was confirmed. Session only: the columns are revoked from everyone, and the definer function answers for the caller and nobody else.",
          "Devuelve la fecha de nacimiento guardada y cómo se confirmó la edad. Solo para la sesión: las columnas están revocadas para todos, y la función definidora responde por quien pregunta y por nadie más.",
        ],
      },
      {
        method: "PUT",
        path: "/api/v1/account/birth-date",
        scope: null,
        bucket: "write",
        summary: [
          "Guarda a data de nascimento. A regra de idade é do banco, que recusa em vez de guardar uma data recente demais.",
          "Stores the date of birth. The age rule is the database's, which refuses rather than storing a date that is too recent.",
          "Guarda la fecha de nacimiento. La regla de edad es de la base, que rechaza en vez de guardar una fecha demasiado reciente.",
        ],
        body: [
          {
            name: "birth_date",
            type: "string",
            required: true,
            note: [
              "Uma data como YYYY-MM-DD.",
              "A date as YYYY-MM-DD.",
              "Una fecha como YYYY-MM-DD.",
            ],
          },
        ],
      },
      {
        method: "GET",
        path: "/api/v1/account/sessions",
        scope: null,
        bucket: "read",
        summary: [
          "Onde a conta está entrada, e em quê.",
          "Where the account is signed in, and on what.",
          "Dónde está iniciada la cuenta, y en qué.",
        ],
      },
      {
        method: "DELETE",
        path: "/api/v1/account/sessions/{id}",
        scope: null,
        bucket: "write",
        summary: [
          "Encerra uma sessão. Inclusive a que está fazendo o pedido, que é como se sai de todos os lugares de uma vez.",
          "Ends one session. Including the one making the request, which is how you sign out of everywhere at once.",
          "Cierra una sesión. Incluida la que hace la petición, que es como se sale de todos lados a la vez.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/account/identities",
        scope: null,
        bucket: "read",
        summary: [
          "Os provedores com que esta conta consegue entrar.",
          "The providers this account can sign in with.",
          "Los proveedores con los que esta cuenta puede entrar.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/account/export",
        scope: null,
        bucket: "read",
        summary: [
          "Tudo o que a conta escreveu, num documento só. Uma sessão que ainda deve o segundo fator recebe 403 com reason mfa_required.",
          "Everything the account has written, in one document. A session that still owes its second factor gets 403 with reason mfa_required.",
          "Todo lo que la cuenta ha escrito, en un solo documento. Una sesión que aún debe el segundo factor recibe 403 con reason mfa_required.",
        ],
      },
      {
        method: "DELETE",
        path: "/api/v1/account/data",
        scope: null,
        bucket: "write",
        summary: [
          'Joga fora um tipo de coisa, pelo nome. A categoria é obrigatória e nunca tem padrão: um delete que adivinha o que foi mandado remover é um delete que ninguém desfaz. Pede, no corpo JSON, a prova de que é a pessoa dona da conta agora (veja password e code): uma sessão esquecida aberta bastava para esvaziar a conta. Antes de qualquer prova, uma sessão que ainda deve o segundo fator recebe 403 forbidden com reason mfa_required. Responde quantos registros saíram, e não um "pronto": dizer que os dados sumiram quando não havia nenhum é uma afirmação, não uma confirmação.',
          'Throws away one kind of thing, by name. The category is required and never defaults: a delete that guesses what it was asked to remove is a delete nobody takes back. It asks, in the JSON body, for proof that the owner of the account is the one asking now (see password and code): a session left open used to be enough to empty the account. Before any proof, a session that still owes its second factor gets 403 forbidden with reason mfa_required. It answers with how many records went, not a flat "done": saying data is gone when there was none to remove is a claim rather than a confirmation.',
          'Tira un tipo de cosa, por su nombre. La categoría es obligatoria y nunca tiene valor por defecto: un borrado que adivina qué se le pidió quitar es un borrado que nadie deshace. Pide, en el cuerpo JSON, la prueba de que quien lo pide ahora es la persona dueña de la cuenta (ver password y code): una sesión olvidada abierta bastaba para vaciar la cuenta. Antes de cualquier prueba, una sesión que todavía debe el segundo factor recibe 403 forbidden con reason mfa_required. Responde cuántos registros salieron, y no un "listo": decir que los datos ya no están cuando no había ninguno es una afirmación, no una confirmación.',
        ],
        query: [
          {
            name: "category",
            type: "string",
            required: true,
            note: [
              "library, reviews, sessions, journeys, lists, screenshots, comments, views ou everything.",
              "library, reviews, sessions, journeys, lists, screenshots, comments, views or everything.",
              "library, reviews, sessions, journeys, lists, screenshots, comments, views o everything.",
            ],
          },
        ],
        body: [
          {
            name: "password",
            type: "string",
            note: [
              "A senha atual. Obrigatória para uma conta que tem senha, sempre. Sem ela, 403 forbidden com reason password_required; errada, reason password_incorrect.",
              "The current password. Required, every time, for an account that has one. Without it, 403 forbidden with reason password_required; wrong, reason password_incorrect.",
              "La contraseña actual. Obligatoria, siempre, para una cuenta que la tiene. Sin ella, 403 forbidden con reason password_required; incorrecta, reason password_incorrect.",
            ],
          },
          {
            name: "code",
            type: "string",
            note: [
              "Para uma conta sem senha e com verificação em duas etapas: seis dígitos do app autenticador ou um código de recuperação, no lugar de entrar de novo. Sem senha, uma sessão aberta nos últimos 15 minutos já basta; depois disso, 403 forbidden com reason reauthentication_required e second_factor dizendo se um code serve. Tentativas de senha ou code: 10 a cada 15 minutos por conta, depois 429 rate_limited com retry_after.",
              "For an account with no password and two-factor on: six digits from the authenticator app or a recovery code, instead of signing in again. Without a password, a session started in the last 15 minutes is enough on its own; after that, 403 forbidden with reason reauthentication_required and second_factor saying whether a code would do. Tries at a password or code: 10 every 15 minutes per account, then 429 rate_limited with retry_after.",
              "Para una cuenta sin contraseña y con verificación en dos pasos: seis dígitos de la app autenticadora o un código de recuperación, en lugar de iniciar sesión de nuevo. Sin contraseña, una sesión iniciada en los últimos 15 minutos basta por sí sola; después, 403 forbidden con reason reauthentication_required y second_factor diciendo si un code sirve. Intentos de contraseña o code: 10 cada 15 minutos por cuenta, luego 429 rate_limited con retry_after.",
            ],
          },
        ],
      },
      {
        method: "GET",
        path: "/api/v1/account/keys",
        scope: null,
        bucket: "read",
        summary: [
          "As chaves da conta. Nunca o token: só o hash é guardado, numa coluna que nenhum papel que fala com esta API recebe.",
          "The account's keys. Never the token: only its hash is stored, in a column no role that talks to this API is granted.",
          "Las llaves de la cuenta. Nunca el token: solo se guarda su hash, en una columna que ningún rol que habla con esta API recibe.",
        ],
      },
      {
        method: "POST",
        path: "/api/v1/account/keys",
        scope: null,
        bucket: "write",
        summary: [
          "Cria uma chave num dos seus aplicativos, com as permissões dele. O token vem uma vez, nesta resposta, e nunca mais: depois disso ninguém consegue lê-lo, nem nós.",
          "Creates a key on one of your apps, with the app's permissions. The token comes back once, in this answer, and never again: after that nobody can read it, not even us.",
          "Crea una llave en una de tus aplicaciones, con sus permisos. El token viene una vez, en esta respuesta, y nunca más: después nadie puede leerlo, ni nosotros.",
        ],
        body: [
          {
            name: "app_id",
            type: "uuid",
            required: true,
            note: [
              "O aplicativo da chave. Toda chave pertence a um, feito no portal do desenvolvedor.",
              "The key's app. Every key belongs to one, made in the developer portal.",
              "La aplicación de la llave. Toda llave pertenece a una, hecha en el portal de desarrolladores.",
            ],
          },
          { name: "name", type: "string", required: true, note: upTo(60) },
          {
            name: "expires_in_days",
            type: "integer",
            note: [
              "Em quantos dias ela expira. null para nunca.",
              "In how many days it expires. null for never.",
              "En cuántos días expira. null para nunca.",
            ],
          },
        ],
      },
      {
        method: "GET",
        path: "/api/v1/account/connections/{service}",
        scope: null,
        bucket: "read",
        summary: [
          "O vínculo com o Xbox (service = xbox) como o dono vê: XUID, Gamertag, imagem, status (connected ou reconnect, quando a Microsoft pede um novo login) e quando foi vinculado e sincronizado. null sem vínculo. Nunca traz token.",
          "The Xbox link (service = xbox) as its owner sees it: XUID, Gamertag, picture, status (connected, or reconnect when Microsoft asks for a new sign-in) and when it was linked and synced. null without a link. Never carries a token.",
          "El vínculo con Xbox (service = xbox) como lo ve su dueño: XUID, Gamertag, imagen, estado (connected, o reconnect cuando Microsoft pide un nuevo inicio de sesión) y cuándo se vinculó y sincronizó. null sin vínculo. Nunca trae token.",
        ],
      },
      {
        method: "POST",
        path: "/api/v1/account/connections/{service}/sync",
        scope: null,
        bucket: "write",
        summary: [
          "Lê de novo a conta Xbox vinculada (service = xbox) com o acesso guardado e atualiza Gamertag e imagem. Responde { connection, outcome }: synced, recent (já sincronizada há menos de um minuto), reconnect, unavailable, refused ou failed.",
          "Reads the linked Xbox account again (service = xbox) with the stored access and updates the Gamertag and picture. Answers { connection, outcome }: synced, recent (already synced less than a minute ago), reconnect, unavailable, refused or failed.",
          "Vuelve a leer la cuenta de Xbox vinculada (service = xbox) con el acceso guardado y actualiza Gamertag e imagen. Responde { connection, outcome }: synced, recent (ya sincronizada hace menos de un minuto), reconnect, unavailable, refused o failed.",
        ],
      },
      {
        method: "DELETE",
        path: "/api/v1/account/connections/{service}",
        scope: null,
        bucket: "write",
        summary: [
          "Esquece uma conta ligada: twitch, steam ou xbox. Só o desfazer mora aqui. Ligar uma é uma ida e volta de OAuth que precisa voltar para uma página, então começa e termina no navegador; esquecer é uma escrita só, e escrita é aqui.",
          "Forgets a linked account: twitch, steam or xbox. Only the undoing lives here. Linking one is an OAuth round trip that has to come back to a page, so it starts and ends in the browser; forgetting is a single write, and writes are here.",
          "Olvida una cuenta enlazada: twitch, steam o xbox. Solo el deshacer vive aquí. Enlazar una es una ida y vuelta de OAuth que debe volver a una página, así que empieza y termina en el navegador; olvidar es una sola escritura, y las escrituras son aquí.",
        ],
      },
      {
        method: "DELETE",
        path: "/api/v1/account/keys/{id}",
        scope: null,
        bucket: "write",
        summary: [
          "Revoga uma chave. Vale já na requisição seguinte.",
          "Revokes a key. It takes effect on the very next request.",
          "Revoca una llave. Vale desde la petición siguiente.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/account/apps",
        scope: null,
        bucket: "read",
        summary: [
          "Os aplicativos da conta, os alterados por último primeiro, com quantas chaves vivas cada um tem e quando uma delas foi usada pela última vez.",
          "The account's apps, most recently changed first, with how many live keys each has and when one was last used.",
          "Las aplicaciones de la cuenta, las cambiadas por último primero, con cuántas llaves vivas tiene cada una y cuándo se usó una por última vez.",
        ],
        example: `{
  "data": [
    {
      "id": "...",
      "name": "Orbit Runner",
      "description": "",
      "icon_url": null,
      "scopes": [],
      "created_at": "2026-10-14T18:00:00.000Z",
      "updated_at": "2026-10-14T18:00:00.000Z",
      "active_keys": 0,
      "last_used_at": null
    }
  ]
}`,
      },
      {
        method: "POST",
        path: "/api/v1/account/apps",
        scope: null,
        bucket: "write",
        summary: [
          "Cria um aplicativo, sem permissões. Até 10 por conta.",
          "Creates an app, with no permissions. Up to 10 per account.",
          "Crea una aplicación, sin permisos. Hasta 10 por cuenta.",
        ],
        body: [
          { name: "name", type: "string", required: true, note: upTo(60) },
          { name: "description", type: "string", note: upTo(400) },
        ],
      },
      {
        method: "GET",
        path: "/api/v1/account/apps/{id}",
        scope: null,
        bucket: "read",
        summary: [
          "Um aplicativo e as chaves dele, as vivas primeiro.",
          "An app and its keys, the live ones first.",
          "Una aplicación y sus llaves, las vivas primero.",
        ],
      },
      {
        method: "PATCH",
        path: "/api/v1/account/apps/{id}",
        scope: null,
        bucket: "write",
        summary: [
          "Muda o nome, a descrição ou as permissões. As permissões valem também para todas as chaves vivas do aplicativo, já na requisição seguinte.",
          "Changes the name, the description or the permissions. The permissions apply to every live key of the app too, from the very next request.",
          "Cambia el nombre, la descripción o los permisos. Los permisos valen también para todas las llaves vivas de la aplicación, desde la petición siguiente.",
        ],
        body: [
          { name: "name", type: "string", note: upTo(60) },
          { name: "description", type: "string", note: upTo(400) },
          {
            name: "scopes",
            type: "array",
            note: [
              "As permissões do aplicativo, por inteiro: as que ficarem de fora são retiradas.",
              "The app's permissions, in full: any left out are taken away.",
              "Los permisos de la aplicación, completos: los que queden fuera se quitan.",
            ],
          },
        ],
      },
      {
        method: "DELETE",
        path: "/api/v1/account/apps/{id}",
        scope: null,
        bucket: "write",
        summary: [
          "Exclui o aplicativo e todas as chaves dele, que param de funcionar na requisição seguinte.",
          "Deletes the app and every key it holds, which stop working on the very next request.",
          "Elimina la aplicación y todas sus llaves, que dejan de funcionar desde la petición siguiente.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/account/apps/{id}/keys",
        scope: null,
        bucket: "read",
        summary: [
          "As chaves de um aplicativo. Nunca o token.",
          "An app's keys. Never the token.",
          "Las llaves de una aplicación. Nunca el token.",
        ],
      },
      {
        method: "POST",
        path: "/api/v1/account/apps/{id}/keys",
        scope: null,
        bucket: "write",
        summary: [
          "Cria uma chave para o aplicativo, com as permissões dele. O token vem uma vez, nesta resposta.",
          "Creates a key for the app, with its permissions. The token comes back once, in this answer.",
          "Crea una llave para la aplicación, con sus permisos. El token viene una vez, en esta respuesta.",
        ],
        body: [
          { name: "name", type: "string", required: true, note: upTo(60) },
          {
            name: "expires_in_days",
            type: "integer",
            note: [
              "Em quantos dias ela expira, de 1 a 3650. null para nunca.",
              "In how many days it expires, from 1 to 3650. null for never.",
              "En cuántos días expira, de 1 a 3650. null para nunca.",
            ],
          },
        ],
      },
      {
        method: "POST",
        path: "/api/v1/account/apps/{id}/icon",
        scope: null,
        bucket: "write",
        summary: [
          "Troca o ícone: a imagem em multipart/form-data, no campo image (JPEG, PNG, WebP, GIF ou AVIF, até 15 MB). Ela é tratada como um avatar: reduzida para caber em 512x512 (o portal a mostra recortada em quadrado), com no máximo 500 KB parada ou 4 MB e 15 segundos animada, e passa pela mesma verificação de conteúdo. Responde id e icon_url. Um arquivo de outro tipo ou acima de 15 MB, ou uma imagem que a verificação de conteúdo recusa, é 400 invalid_request; uma imagem que não pôde ser processada também, e então com reason: invalid_image (não deu para ler), invalid_format (o conteúdo não é do tipo enviado), too_many_frames (mais de 300 quadros), too_many_pixels (mais de 40 milhões de pixels, somando os quadros), animation_too_long (mais de 15 segundos), unsupported_animation (um PNG ou AVIF animado, ou uma animação sem a duração de cada quadro) ou too_heavy (continua acima de 500 KB, ou de 4 MB animada, mesmo depois de otimizada). 404 quando o aplicativo não é seu.",
          "Replaces the icon: the image as multipart/form-data, in the image field (JPEG, PNG, WebP, GIF or AVIF, up to 15 MB). It is treated as an avatar: shrunk to fit 512x512 (the portal shows it cut square), at most 500 KB still or 4 MB and 15 seconds animated, and put through the same content check. Answers id and icon_url. A file of another type or over 15 MB, or an image the content check refuses, is 400 invalid_request; so is an image that could not be processed, and then with a reason: invalid_image (it could not be read), invalid_format (the content is not the type sent), too_many_frames (over 300 frames), too_many_pixels (over 40 million pixels, counting every frame), animation_too_long (over 15 seconds), unsupported_animation (an animated PNG or AVIF, or an animation without each frame's duration) or too_heavy (still over 500 KB, or 4 MB animated, after optimization). 404 when the app is not yours.",
          "Cambia el ícono: la imagen en multipart/form-data, en el campo image (JPEG, PNG, WebP, GIF o AVIF, hasta 15 MB). Se trata como un avatar: se reduce para caber en 512x512 (el portal la muestra recortada en cuadrado), con como máximo 500 KB fija o 4 MB y 15 segundos animada, y pasa por la misma revisión de contenido. Responde id e icon_url. Un archivo de otro tipo o de más de 15 MB, o una imagen que la revisión de contenido rechaza, es 400 invalid_request; también una imagen que no se pudo procesar, y entonces con reason: invalid_image (no se pudo leer), invalid_format (el contenido no es del tipo enviado), too_many_frames (más de 300 fotogramas), too_many_pixels (más de 40 millones de píxeles, sumando los fotogramas), animation_too_long (más de 15 segundos), unsupported_animation (un PNG o AVIF animado, o una animación sin la duración de cada fotograma) o too_heavy (sigue por encima de 500 KB, o de 4 MB animada, incluso después de optimizarla). 404 cuando la aplicación no es tuya.",
        ],
      },
      {
        method: "DELETE",
        path: "/api/v1/account/apps/{id}/icon",
        scope: null,
        bucket: "write",
        summary: [
          "Tira o ícone; o aplicativo volta a mostrar as iniciais.",
          "Removes the icon; the app shows its initials again.",
          "Quita el ícono; la aplicación vuelve a mostrar sus iniciales.",
        ],
      },
    ],
  },
  {
    slug: "notifications",
    title: ["Notificações", "Notifications", "Notificaciones"],
    blurb: [
      "O que aconteceu enquanto o dono não estava olhando, já resolvido: quem fez, sobre o quê, e para onde ir ver.",
      "What happened while the owner was not looking, already resolved: who did it, about what, and where to go and see.",
      "Lo que pasó mientras el dueño no miraba, ya resuelto: quién lo hizo, sobre qué, y adónde ir a verlo.",
    ],
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/notifications",
        scope: "profile.read",
        bucket: "read",
        summary: [
          "A caixa de entrada, mais recentes primeiro, com as preferências junto. Cada item traz path: o endereço para onde ele aponta, sem o prefixo de idioma, que é de quem lê e não da notificação (um shot é shot/<id> e um clip, clip/<id>). Vem null quando não há mais para onde ir (a publicação sumiu, ou quem lê não pode mais vê-la) e aí as palavras ficam sem link, em vez de apontarem para uma página que recusaria. Nos seis tipos sobre um comentário, comment_path é a página do próprio comentário, comment/<public_id>, onde ele aparece com o que responde e com o que o responde, por mais fundo que esteja na conversa; path continua sendo a página do item com a âncora #comment-<public_id>. comment_path vem null nos outros tipos, e sempre que path vem null. actor vem null nos avisos do próprio sistema e nos da moderação: eles nunca dizem qual pessoa da equipe agiu. Um aviso wishlist_release diz que um jogo da lista de desejos saiu: target_title é o nome do jogo e path a página dele, game/<slug>. Nos seis tipos cujo target_title é o começo de um comentário (profile_comment, screenshot_comment, post_comment, profile_comment_like, screenshot_comment_like e post_comment_like), ele vem como texto simples: as palavras do comentário sem as marcas do Markdown, cada spoiler como reticências e os blocos de código deixados de fora. Vem null quando nada legível sobra, como num comentário que é só um bloco de código ou só um GIF. Em profile_comment, screenshot_comment e post_comment, que avisam de um comentário ou de uma resposta, vem null também quando o comentário está marcado como spoiler, pelo autor ou pela moderação (uma marca posta depois tira o título das notificações já escritas), e quando o texto tem uma crase e duas barras verticais seguidas (||), porque aí é o código que decide o que é spoiler. As três curtidas vão para quem escreveu o comentário e mantêm o título. Nos mesmos seis tipos, comment_gif vem true quando o comentário tem um GIF, com palavras ou sem, lido do comentário como ele está agora: com ele, um target_title null de um comentário que é só um GIF pode ser mostrado como GIF, em vez de a frase acabar em nada. Vem false em todos os outros tipos, e quando o comentário foi removido ou quem lê não pode mais vê-lo. A lista vem em páginas: next_cursor diz onde a próxima começa (passe-o em before) e é null na última. Ele guarda a hora ao microssegundo e o id, então nenhuma notificação se repete ou some entre páginas, mesmo quando chegam novas enquanto se lê. Um convite para editar uma lista chega como list_invitation, com invitation (list_id, para responder em /api/v1/lists/invitations/{list_id}, e pending, se ainda espera resposta; null nos outros tipos); o dono é avisado da aceitação com list_invitation_accepted. Quando um colaborador sai da lista, o dono recebe list_collaborator_left, com path na lista. Missões manda dois avisos sem actor, ambos com path missions e desligados juntos por missions_enabled: mission_streak_risk, entre 20h e 22h de Brasília, quando a sequência de missões de 3 dias ou mais acaba à meia-noite se nada for feito hoje e não resta proteção; e mission_reward, uma vez por prêmio, quando um desafio completado ou uma marca de sequência tem minérios para receber e a conta já pode recebê-los. Um presente da Loja chega como shop_gift, com actor (quem deu), sempre entregue, como mineral_transfer; gift_item diz o que foi (streak-protection, mission-reroll ou streak-repair, com path missions, ou o slug de uma moldura, com path shop/inventory?category=cosmetics) e vem null nos outros tipos. actor traz também avatar_frame, a moldura que a pessoa usa. badge_earned é uma insígnia conquistada, sem actor, sob badges_enabled: badge (e target_title) é o slug dela, com path u/<username>/badges; null nos outros tipos.",
          "The inbox, newest first, with the preferences alongside. Each item carries path: where it points, without the language prefix, which belongs to the reader rather than to the notification (a shot is shot/<id> and a clip clip/<id>). It comes back null when there is nowhere left to go (the post is gone, or the reader may no longer see it) and the words then stand without a link, rather than pointing at a page that would refuse them. On the six kinds about a comment, comment_path is the comment's own page, comment/<public_id>, where it is shown with what it answers and what answers it, however deep in the thread it sits; path stays the item's page with the #comment-<public_id> anchor. comment_path is null on the other kinds, and whenever path is null. actor is null on the system's own notices and moderation's: they never say which member of staff acted. A wishlist_release notice says a game on the wishlist came out: target_title is the game's name and path its page, game/<slug>. On the six kinds whose target_title is the start of a comment (profile_comment, screenshot_comment, post_comment, profile_comment_like, screenshot_comment_like and post_comment_like), it is plain text: the comment's words without the Markdown markers, each spoiler an ellipsis and code blocks left out. It is null when nothing readable is left, as for a comment that is only a code block or only a GIF. On profile_comment, screenshot_comment and post_comment, which tell of a comment or a reply, it is also null when the comment is marked as a spoiler, by its author or by moderation (a mark set later takes the title off the notifications already written), and when its text holds a backtick and two pipes in a row (||), because its code then decides what a spoiler is. The three likes go to the comment's author and keep their title. On the same six kinds, comment_gif is true when the comment has a GIF, with words or without, read from the comment as it is now: with it, a null target_title on a comment that is only a GIF can be shown as a GIF rather than the sentence ending on nothing. It is false on every other kind, and when the comment has been removed or the reader may no longer see it. The inbox comes in pages: next_cursor says where the next one starts (pass it as before) and is null on the last. It carries the time to the microsecond and the id, so no notification repeats or goes missing between pages, even when new ones arrive while the inbox is read. An invitation to edit a list arrives as list_invitation, with invitation (list_id, to answer at /api/v1/lists/invitations/{list_id}, and pending, whether it still waits; null on other kinds); the owner hears of the acceptance as list_invitation_accepted. When a collaborator leaves the list, the owner gets list_collaborator_left, with path at the list. Missions sends two notices with no actor, both with path missions and turned off together by missions_enabled: mission_streak_risk, between 20:00 and 22:00 in Brasília, when a mission streak of 3 days or more ends at midnight unless something is done today and no protection is left; and mission_reward, once per reward, when a completed challenge or a streak mark has minerals to claim and the account may already claim them. A gift from the shop arrives as shop_gift, with actor (who gave it), always delivered, like mineral_transfer; gift_item says what it was (streak-protection, mission-reroll or streak-repair, with path missions, or a frame's slug, with path shop/inventory?category=cosmetics) and is null on other kinds. actor also carries avatar_frame, the frame the person wears. badge_earned is a badge earned, with no actor, under badges_enabled: badge (and target_title) is its slug, with path u/<username>/badges; null on other kinds.",
          "La bandeja, las más recientes primero, con las preferencias al lado. Cada elemento trae path: adónde apunta, sin el prefijo de idioma, que es de quien lee y no de la notificación (un shot es shot/<id> y un clip, clip/<id>). Viene null cuando ya no hay adónde ir (la publicación desapareció, o quien lee ya no puede verla) y entonces las palabras quedan sin enlace, en vez de apuntar a una página que las rechazaría. En los seis tipos sobre un comentario, comment_path es la página del propio comentario, comment/<public_id>, donde aparece con lo que responde y con lo que le responde, por profundo que esté en la conversación; path sigue siendo la página del elemento con el ancla #comment-<public_id>. comment_path viene null en los otros tipos, y siempre que path viene null. actor viene null en los avisos del propio sistema y en los de moderación: nunca dicen qué persona del equipo actuó. Un aviso wishlist_release dice que un juego de la lista de deseos salió: target_title es el nombre del juego y path su página, game/<slug>. En los seis tipos cuyo target_title es el comienzo de un comentario (profile_comment, screenshot_comment, post_comment, profile_comment_like, screenshot_comment_like y post_comment_like), viene como texto plano: las palabras del comentario sin las marcas de Markdown, cada spoiler como puntos suspensivos y los bloques de código fuera. Viene null cuando no queda nada legible, como en un comentario que es solo un bloque de código o solo un GIF. En profile_comment, screenshot_comment y post_comment, que avisan de un comentario o una respuesta, viene null también cuando el comentario está marcado como spoiler, por su autor o por moderación (una marca puesta después quita el título de las notificaciones ya escritas), y cuando su texto tiene una comilla invertida y dos barras verticales seguidas (||), porque entonces es el código el que decide qué es spoiler. Los tres me gusta van a quien escribió el comentario y conservan su título. En los mismos seis tipos, comment_gif viene true cuando el comentario tiene un GIF, con palabras o sin ellas, leído del comentario tal como está ahora: con él, un target_title null de un comentario que es solo un GIF puede mostrarse como GIF, en vez de que la frase termine en nada. Viene false en todos los demás tipos, y cuando el comentario fue eliminado o quien lee ya no puede verlo. La lista llega en páginas: next_cursor dice dónde empieza la siguiente (pásalo en before) y es null en la última. Guarda la hora al microsegundo y el id, así que ninguna notificación se repite ni se pierde entre páginas, aunque lleguen nuevas mientras se lee. Una invitación para editar una lista llega como list_invitation, con invitation (list_id, para responder en /api/v1/lists/invitations/{list_id}, y pending, si aún espera respuesta; null en los demás tipos); el dueño recibe la aceptación como list_invitation_accepted. Cuando un colaborador sale de la lista, el dueño recibe list_collaborator_left, con path en la lista. Misiones envía dos avisos sin actor, ambos con path missions y desactivados juntos por missions_enabled: mission_streak_risk, entre las 20:00 y las 22:00 de Brasilia, cuando una racha de misiones de 3 días o más termina a medianoche si no se hace nada hoy y no queda protección; y mission_reward, una vez por premio, cuando un desafío completado o una marca de racha tiene minerales por recibir y la cuenta ya puede recibirlos. Un regalo de la Tienda llega como shop_gift, con actor (quien lo dio), siempre entregado, como mineral_transfer; gift_item dice qué fue (streak-protection, mission-reroll o streak-repair, con path missions, o el slug de un marco, con path shop/inventory?category=cosmetics) y viene null en los demás tipos. actor trae también avatar_frame, el marco que usa la persona. badge_earned es una insignia conseguida, sin actor, bajo badges_enabled: badge (y target_title) es su slug, con path u/<username>/badges; null en los demás tipos.",
        ],
        query: [
          {
            name: "limit",
            type: "integer",
            note: [
              "Quantas trazer, de 1 a 100. O padrão é 40.",
              "How many to bring, 1 to 100. The default is 40.",
              "Cuántas traer, de 1 a 100. Por defecto 40.",
            ],
          },
          {
            name: "before",
            type: "string",
            note: [
              "Onde a página começa: o next_cursor da página anterior (ou uma data ISO 8601). Sem ele, as mais recentes.",
              "Where the page starts: the previous page's next_cursor (or an ISO 8601 timestamp). Without it, the newest.",
              "Dónde empieza la página: el next_cursor de la página anterior (o una fecha ISO 8601). Sin él, las más recientes.",
            ],
          },
        ],
        example: `{
  "data": [
    {
      "id": "...",
      "kind": "post_comment",
      "created_at": "2026-09-05T18:00:00.000Z",
      "read_at": null,
      "target_title": "That ending, when … shows up again",
      "comment_gif": false,
      "actor": { "username": "ada", "display_name": "Ada", "avatar_url": null },
      "path": "review/aB3xY#comment-9kQ2",
      "comment_path": "comment/9kQ2",
      "is_reply": true
    },
    {
      "id": "...",
      "kind": "post_comment_like",
      "created_at": "2026-09-05T17:40:00.000Z",
      "read_at": null,
      "target_title": null,
      "comment_gif": true,
      "actor": { "username": "lin", "display_name": "Lin", "avatar_url": null },
      "path": "review/aB3xY#comment-7pL1",
      "comment_path": "comment/7pL1",
      "is_reply": false
    }
  ],
  "preferences": { "follows_enabled": true, "comments_enabled": true },
  "next_cursor": "2026-09-05T17:40:00.123456+00:00~0b7f2c9e-5d1a-4c3b-9e2f-6a8d4b1c7e30"
}`,
      },
      {
        method: "PATCH",
        path: "/api/v1/notifications",
        scope: "profile.write",
        bucket: "write",
        summary: [
          "Marca tudo o que está por ler como lido.",
          "Marks everything unread as read.",
          "Marca como leído todo lo que está sin leer.",
        ],
      },
      {
        method: "PATCH",
        path: "/api/v1/notifications/{id}",
        scope: "profile.write",
        bucket: "write",
        summary: [
          "Marca uma como lida. Fazer duas vezes não move a hora: a segunda chamada responde a que a primeira escreveu.",
          "Marks one as read. Doing it twice does not move the time: the second call answers with what the first one wrote.",
          "Marca una como leída. Hacerlo dos veces no mueve la hora: la segunda llamada responde con lo que escribió la primera.",
        ],
      },
      {
        method: "PATCH",
        path: "/api/v1/notifications/preferences",
        scope: "profile.write",
        bucket: "write",
        summary: [
          "Liga e desliga o que merece um aviso. Mande só o que muda.",
          "Turns on and off what is worth being told about. Send only what changes.",
          "Enciende y apaga lo que merece un aviso. Envía solo lo que cambia.",
        ],
        body: [
          { name: "follows_enabled", type: "boolean", note: SWITCH },
          { name: "review_likes_enabled", type: "boolean", note: SWITCH },
          { name: "list_likes_enabled", type: "boolean", note: SWITCH },
          { name: "comments_enabled", type: "boolean", note: SWITCH },
          { name: "screenshots_enabled", type: "boolean", note: SWITCH },
          { name: "journal_likes_enabled", type: "boolean", note: SWITCH },
          { name: "releases_enabled", type: "boolean", note: SWITCH },
          { name: "missions_enabled", type: "boolean", note: SWITCH },
          { name: "badges_enabled", type: "boolean", note: SWITCH },
        ],
      },
      {
        method: "GET",
        path: "/api/v1/notifications/devices",
        scope: "profile.read",
        bucket: "read",
        summary: [
          "Os navegadores registrados para receber push, do mais recente ao mais antigo.",
          "The browsers registered to be pushed to, newest first.",
          "Los navegadores registrados para recibir push, del más reciente al más antiguo.",
        ],
      },
      {
        method: "POST",
        path: "/api/v1/notifications/devices",
        scope: "profile.write",
        bucket: "write",
        summary: [
          "Registra um navegador. Reinscrever no mesmo navegador devolve o mesmo endpoint, então repetir atualiza a inscrição em vez de criar outra; um endpoint que já é de outra conta responde 409.",
          "Registers a browser. Re-subscribing in the same browser returns the same endpoint, so repeating updates the registration rather than making a second one; an endpoint that already belongs to another account answers 409.",
          "Registra un navegador. Volver a suscribirse en el mismo navegador devuelve el mismo endpoint, así que repetir actualiza el registro en vez de crear otro; un endpoint que ya es de otra cuenta responde 409.",
        ],
        body: [
          {
            name: "endpoint",
            type: "string",
            required: true,
            note: [
              "O endereço que o serviço de push deu a este navegador.",
              "The address the push service gave this browser.",
              "La dirección que el servicio de push dio a este navegador.",
            ],
          },
          {
            name: "p256dh",
            type: "string",
            required: true,
            note: [
              "A chave pública da inscrição.",
              "The subscription's public key.",
              "La clave pública de la suscripción.",
            ],
          },
          {
            name: "auth",
            type: "string",
            required: true,
            note: [
              "O segredo de autenticação da inscrição.",
              "The subscription's authentication secret.",
              "El secreto de autenticación de la suscripción.",
            ],
          },
          {
            name: "device_label",
            type: "string",
            note: [
              "Um nome curto só para reconhecer o aparelho na lista.",
              "A short name, only so the device can be recognised in the list.",
              "Un nombre corto, solo para reconocer el dispositivo en la lista.",
            ],
          },
        ],
      },
      {
        method: "DELETE",
        path: "/api/v1/notifications/devices/{id}",
        scope: "profile.write",
        bucket: "write",
        summary: [
          "Esquece um aparelho. O navegador dele continua inscrito no serviço de push até se desinscrever, o que só ele mesmo pode fazer.",
          "Forgets a device. Its browser stays subscribed with the push service until it unsubscribes, which only it can do.",
          "Olvida un dispositivo. Su navegador sigue suscrito al servicio de push hasta que se dé de baja, lo que solo él puede hacer.",
        ],
      },
    ],
  },
  {
    slug: "history",
    title: ["Histórico", "History", "Historial"],
    blurb: [
      'O que o dono olhou. Segue a conta e não o navegador, que é o ponto: um "visto recentemente" guardado num aparelho é uma lista diferente em cada aparelho.',
      'What the owner looked at. It follows the account rather than the browser, which is the point: a "recently viewed" kept on one device is a different list on every device.',
      'Lo que el dueño miró. Sigue a la cuenta y no al navegador, que es el punto: un "visto recientemente" guardado en un aparato es una lista distinta en cada aparato.',
    ],
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/discovery/history",
        scope: "profile.read",
        bucket: "read",
        summary: [
          "Jogos vistos recentemente e recomendações do solicitante.",
          "Recently viewed games and recommendations for the caller.",
          "Juegos vistos recientemente y recomendaciones del solicitante.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/history",
        scope: "profile.read",
        bucket: "read",
        summary: [
          "Os jogos vistos, do mais recente ao mais antigo.",
          "The games looked at, newest first.",
          "Los juegos vistos, del más reciente al más antiguo.",
        ],
        query: [
          {
            name: "limit",
            type: "integer",
            note: [
              "Quantos trazer, de 1 a 50. O padrão é 6.",
              "How many to bring, 1 to 50. The default is 6.",
              "Cuántos traer, de 1 a 50. Por defecto 6.",
            ],
          },
        ],
      },
      {
        method: "DELETE",
        path: "/api/v1/history",
        scope: "profile.write",
        bucket: "write",
        summary: [
          "Apaga o histórico e diz quantas linhas saíram.",
          "Clears the history and says how many rows went.",
          "Borra el historial y dice cuántas filas salieron.",
        ],
      },
    ],
  },
  {
    slug: "people",
    title: ["Pessoas", "People", "Personas"],
    blurb: [
      "O pouco que se lê sobre outra conta: a quem ela está ligada, os minerais dela, e quem respondeu pela verificação dela. Tudo isso já está na página de perfil para quem abrir; nada aqui diz mais do que ela. Os níveis (standing, levels, o level de cada grant e GET /api/v1/profiles/levels) estão descontinuados: o uloggd deixou de mostrá-los em 21 de outubro de 2026, e eles continuam só por compatibilidade até sair na v2.",
      "The little that is read about somebody else: who they are connected to, their minerals, and who vouched for their badge. All of it is already on the profile page for anyone who opens it; nothing here says more than that. Levels (standing, levels, each grant's level and GET /api/v1/profiles/levels) are deprecated: uloggd stopped showing them on 21 October 2026, and they remain only for compatibility until they are removed in v2.",
      "Lo poco que se lee sobre otra cuenta: con quién está conectada, sus minerales, y quién respondió por su verificación. Todo eso ya está en la página de perfil para quien la abra; nada aquí dice más que ella. Los niveles (standing, levels, el level de cada grant y GET /api/v1/profiles/levels) están obsoletos: uloggd dejó de mostrarlos el 21 de octubre de 2026, y siguen solo por compatibilidad hasta salir en la v2.",
    ],
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/profiles/{username}/social",
        scope: "profile.read",
        bucket: "read",
        summary: [
          "Relações, conversa do perfil e membros da organização. A carteira do visitante vem apenas com sua própria sessão ou chave. Em comments, a conversa do perfil, body é o mesmo Markdown das respostas de GET /api/v1/comments: mostre-o da mesma forma, ou como texto simples. Cada uma traz também gif, o GIF da resposta ou null, como lá, e pode ser só o GIF, com body vazio; uma removida nunca tem GIF.",
          "Relationships and the profile conversation. The visitor wallet is returned only for its own session or key. In comments, the profile conversation, body is the same Markdown as in the replies of GET /api/v1/comments: draw it the same way, or show it as plain text. Each one also carries gif, the reply's GIF or null, as there, and may be the GIF alone, with an empty body; a removed one never has a GIF.",
          "Relaciones, conversación del perfil y miembros de la organización. La cartera del visitante requiere su propia sesión o llave. En comments, la conversación del perfil, body es el mismo Markdown de las respuestas de GET /api/v1/comments: muéstralo de la misma forma, o como texto plano. Cada una trae también gif, el GIF de la respuesta o null, como allí, y puede ser solo el GIF, con body vacío; una eliminada nunca tiene GIF.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/profiles/{username}/lists",
        scope: "lists.read",
        bucket: "read",
        summary: join(
          [
            "Prévias de listas e contagens visíveis. Filtros: visibility, mode, sort, limit (1 a 48), offset, before, q, folder. mode é ALL (o padrão), COLLECTION, RANKED, TIERLIST (faixas e pirâmides) ou BINGO. folder é o public_id de uma pasta, ou NONE para as que não estão em nenhuma, que é uma resposta diferente de não perguntar. sort é recent (o padrão), oldest, name, likes ou size: size põe primeiro as listas com mais jogos, contados como o count de cada prévia (numa tierlist, os jogos ranqueados que o quadro ainda mostra), e desempata pela atualização mais recente. offset pagina qualquer ordem. before deixa só as listas atualizadas antes daquele instante, e só serve de cursor para recent.",
            "List previews and visible counts. Filters: visibility, mode, sort, limit (1 to 48), offset, before, q, folder. mode is ALL (the default), COLLECTION, RANKED, TIERLIST (rows and pyramids) or BINGO. folder is a folder's public_id, or NONE for the ones in no folder, which is a different answer from not asking. sort is recent (the default), oldest, name, likes or size: size puts the lists with the most games first, counted as each preview's count (on a tier list, the ranked games its board still shows), and breaks ties by the most recent update. offset pages any order. before keeps only the lists updated before that instant, and is a cursor for recent alone.",
            "Vistas previas y recuentos visibles. Filtros: visibility, mode, sort, limit (1 a 48), offset, before, q, folder. mode es ALL (por defecto), COLLECTION, RANKED, TIERLIST (filas y pirámides) o BINGO. folder es el public_id de una carpeta, o NONE para las que no están en ninguna, que es una respuesta distinta de no preguntar. sort es recent (por defecto), oldest, name, likes o size: size pone primero las listas con más juegos, contados como el count de cada vista previa (en una tierlist, los juegos clasificados que el tablero aún muestra), y desempata por la actualización más reciente. offset pagina cualquier orden. before deja solo las listas actualizadas antes de ese instante, y solo sirve de cursor para recent.",
          ],
          LIST_PREVIEW_SHAPES,
        ),
      },
      {
        method: "GET",
        path: "/api/v1/profiles/{username}/lists/folders",
        scope: "lists.read",
        bucket: "read",
        summary: [
          "Pastas para navegar nas listas de um perfil. O autor recebe todas; visitantes recebem pastas e contagens das listas que podem ver, incluindo listas para seguidores quando seguem o autor. Pastas vazias ou exclusivamente privadas não são expostas. unfiled conta as listas visíveis sem pasta. Leitura pública, sujeita à visibilidade do perfil; editar pastas exige ser o autor.",
          "Folders for browsing a profile's lists. Owners receive all folders; visitors receive folders and counts for lists they may read, including follower-only lists when following the owner. Empty and exclusively private folders are not exposed. unfiled counts visible lists in no folder. Public read, subject to profile visibility; editing folders requires ownership.",
          "Carpetas para explorar las listas de un perfil. El autor recibe todas; visitantes reciben carpetas y recuentos de listas visibles, incluyendo listas para seguidores cuando siguen al autor. No se exponen carpetas vacías ni exclusivamente privadas. unfiled cuenta las listas visibles sin carpeta. Lectura pública sujeta a la visibilidad del perfil; editar requiere ser el autor.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/activity",
        scope: "profile.read",
        bucket: "read",
        summary: join(
          [
            "Atividade visível. Filtros: profile, profiles, game, kinds, q, rating, spoilers, order, before, limit (1 a 180), offset (uma categoria). kinds=screenshot traz shots e clips. Cada um traz mediaKind (shot ou clip), imageUrl, a imagem inteira (num clip, o pôster), e thumbnailUrl com thumbnailWidth e thumbnailHeight, uma miniatura WebP de até 640 pixels de largura, ou null quando ainda não tem uma; um clip traz também videoUrl e durationMs.",
            "Visible activity. Filters: profile, profiles, game, kinds, q, rating, spoilers, order, before, limit (1 to 180), offset (one kind). kinds=screenshot brings shots and clips. Each carries mediaKind (shot or clip), imageUrl, the whole picture (a clip's poster), and thumbnailUrl with thumbnailWidth and thumbnailHeight, a WebP of at most 640 pixels across, or null when it has none yet; a clip also carries videoUrl and durationMs.",
            "Actividad visible. Filtros: profile, profiles, game, kinds, q, rating, spoilers, order, before, limit (1 a 180), offset (un tipo). kinds=screenshot trae shots y clips. Cada uno trae mediaKind (shot o clip), imageUrl, la imagen entera (en un clip, el póster), y thumbnailUrl con thumbnailWidth y thumbnailHeight, una miniatura WebP de hasta 640 píxeles de ancho, o null cuando todavía no tiene una; un clip trae también videoUrl y durationMs.",
          ],
          CONTENT_TEXT,
        ),
      },
      {
        method: "GET",
        path: "/api/v1/profiles/{username}/reviews",
        scope: "reviews.read",
        bucket: "read",
        summary: [
          "Avaliações e sessões visíveis. Mesmos filtros de atividade, autor fixado pelo nome.",
          "Visible reviews and sessions. Activity filters apply, with the author fixed by username.",
          "Reseñas y sesiones visibles. Filtros de actividad, con autor fijado por nombre.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/profiles/{username}/screenshots",
        scope: "screenshots.read",
        bucket: "read",
        summary: join(
          [
            "A Galeria paginada (48 por página), contagens, jogos e interações. Cada item traz kind (shot ou clip), contains_spoilers e sensitive (verdadeiro quando o autor ou a verificação automática o marcou: mostre atrás de um aviso), e thumbnail_url com thumbnail_width e thumbnail_height, uma miniatura WebP de até 640 pixels de largura para a grade, ou null num shot que ainda não tem uma, e então use image_url. Um clip traz também video_url, video_container, video_codec, audio_codec, duration_ms, frame_rate e video_bytes, e o seu image_url e a sua miniatura são o pôster. Quem lê a própria Galeria recebe também a visibility de cada item. kind (shots ou clips; sem ele, os dois) é a aba: a página, matching, games, total, safe_count e spoiler_count passam a ser só daquele tipo, e shot_count e clip_count contam sempre os dois, para as abas. total, safe_count e spoiler_count contam a Galeria inteira (ou a aba), e matching o que os filtros acham; um item removido pela moderação não entra em nenhum. games são todos os jogos da Galeria (ou da aba), não só os da página, em ordem de nome, cada um com igdb_id, game_slug, name (o nome no catálogo, ou null quando o catálogo já não conhece o jogo) e count, quantos itens dele quem lê pode ver. Filtros: page, q (na descrição, no nome do jogo ou no seu slug, com espaços ou hífens), spoilers (all/safe/spoilers), sort (new/old), game (um game_slug), kind (shots/clips). folder (o id ou o public_id de uma pasta desta Galeria, ou NONE para os itens sem pasta) restringe tudo, as contagens das abas também. Cada item traz folder_id, a pasta em que está, ou null. games=1 acrescenta catalog, a entrada do catálogo de cada jogo da página.",
            "The paged Gallery (48 per page), counts, games and interactions. Each item carries kind (shot or clip), contains_spoilers and sensitive (true when the author or the automatic check marked it: show it behind a warning), and thumbnail_url with thumbnail_width and thumbnail_height, a WebP of at most 640 pixels across for the grid, or null on a shot that has none yet, when image_url is the one to use. A clip also carries video_url, video_container, video_codec, audio_codec, duration_ms, frame_rate and video_bytes, and its image_url and thumbnail are the poster. Whoever reads their own Gallery also gets each item's visibility. kind (shots or clips; without it, both) is the tab: the page, matching, games, total, safe_count and spoiler_count are then of that kind alone, while shot_count and clip_count always count both, for the tabs. total, safe_count and spoiler_count count the whole Gallery (or the tab), and matching what the filters find; an item moderation removed is in none of them. games is every game in the Gallery (or the tab), not only the page's, ordered by name, each with igdb_id, game_slug, name (the catalogue's, or null when the catalogue no longer knows the game) and count, how many of its items the reader may see. Filters: page, q (in the description, the game's name or its slug, with spaces or hyphens), spoilers (all/safe/spoilers), sort (new/old), game (a game_slug), kind (shots/clips). folder (a folder's id or public_id in this Gallery, or NONE for the items in no folder) narrows everything, the tabs' counts included. Each item carries folder_id, the folder it is in, or null. games=1 adds catalog, the catalogue entry of every game on the page.",
            "La Galería paginada (48 por página), recuentos, juegos e interacciones. Cada elemento trae kind (shot o clip), contains_spoilers y sensitive (verdadero cuando el autor o la verificación automática lo marcó: muéstralo tras un aviso), y thumbnail_url con thumbnail_width y thumbnail_height, una miniatura WebP de hasta 640 píxeles de ancho para la cuadrícula, o null en un shot que todavía no tiene una, y entonces usa image_url. Un clip trae también video_url, video_container, video_codec, audio_codec, duration_ms, frame_rate y video_bytes, y su image_url y su miniatura son el póster. Quien lee su propia Galería recibe también la visibility de cada elemento. kind (shots o clips; sin él, los dos) es la pestaña: la página, matching, games, total, safe_count y spoiler_count pasan a ser solo de ese tipo, y shot_count y clip_count cuentan siempre los dos, para las pestañas. total, safe_count y spoiler_count cuentan la Galería entera (o la pestaña), y matching lo que encuentran los filtros; un elemento eliminado por moderación no entra en ninguno. games son todos los juegos de la Galería (o de la pestaña), no solo los de la página, por orden de nombre, cada uno con igdb_id, game_slug, name (el nombre del catálogo, o null cuando el catálogo ya no conoce el juego) y count, cuántos elementos suyos puede ver quien lee. Filtros: page, q (en la descripción, el nombre del juego o su slug, con espacios o guiones), spoilers (all/safe/spoilers), sort (new/old), game (un game_slug), kind (shots/clips). folder (el id o el public_id de una carpeta de esta Galería, o NONE para los elementos sin carpeta) restringe todo, también los recuentos de las pestañas. Cada elemento trae folder_id, la carpeta en la que está, o null. games=1 añade catalog, la entrada del catálogo de cada juego de la página.",
          ],
          DESCRIPTION_TEXT,
        ),
      },
      {
        method: "GET",
        path: "/api/v1/profiles/{username}/screenshots/folders",
        scope: "screenshots.read",
        bucket: "read",
        summary: [
          "As pastas da Galeria de alguém, como quem lê pode vê-las: o mesmo formato de /screenshots/folders. Para qualquer um que não seja o dono, só aparecem as pastas com pelo menos um item que essa pessoa pode ver, e as contagens e as capas contam só esses itens. Pública.",
          "Somebody's Gallery folders as the reader may see them, in the shape of /screenshots/folders. For anyone but the owner, only folders holding at least one item that reader may see are listed, and their counts and covers cover those items alone. Public.",
          "Las carpetas de la Galería de alguien, tal como quien lee puede verlas, con la forma de /screenshots/folders. Para cualquiera que no sea el dueño, solo aparecen las carpetas con al menos un elemento que esa persona puede ver, y los recuentos y las portadas cuentan solo esos elementos. Pública.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/discovery/people",
        scope: "social.read",
        bucket: "read",
        summary: join(
          [
            "Amigos jogando e pessoas com gostos próximos. levels (o nível de cada um) está descontinuado e continua só por compatibilidade até sair na v2: o uloggd não mostra mais níveis desde 21 de outubro de 2026.",
            "Friends playing and people with similar taste. levels (each one's level) is deprecated and remains only for compatibility until it is removed in v2: uloggd has not shown levels since 21 October 2026.",
            "Amigos jugando y personas con gustos similares. levels (el nivel de cada uno) está obsoleto y sigue solo por compatibilidad hasta salir en la v2: uloggd ya no muestra niveles desde el 21 de octubre de 2026.",
          ],
          BIO_TEXT,
        ),
      },
      {
        method: "GET",
        path: "/api/v1/search/companies",
        scope: "catalog.read",
        bucket: "catalog",
        summary: [
          "Empresas do catálogo. q, role: publisher ou developer, status=active, sort: relevance, catalog, name, oldest ou newest; page: 1 a 100. Pública.",
          "Catalogue companies. q, role: publisher or developer, status=active, sort: relevance, catalog, name, oldest or newest; page: 1 to 100. Public.",
          "Empresas del catálogo. q, role: publisher o developer, status=active, sort: relevance, catalog, name, oldest o newest; page: 1 a 100. Pública.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/search/people",
        scope: "profile.read",
        bucket: "read",
        summary: join(
          [
            "Pessoas visíveis e relações com o solicitante. q, verified=1, sort: relevance, newest ou name; page: 1 a 100, 24 por página. Uma conta suspensa fica de fora, inclusive do total, para todos menos a equipe e ela mesma. levels está descontinuado e continua só por compatibilidade até sair na v2: o uloggd não mostra mais níveis desde 21 de outubro de 2026.",
            "Visible people and relationships with the caller. q, verified=1, sort: relevance, newest or name; page: 1 to 100, 24 per page. A suspended account is left out, of the total too, for everyone but staff and itself. levels is deprecated and remains only for compatibility until it is removed in v2: uloggd has not shown levels since 21 October 2026.",
            "Personas visibles y relaciones con el solicitante. q, verified=1, sort: relevance, newest o name; page: 1 a 100, 24 por página. Una cuenta suspendida queda fuera, también del total, para todos salvo el equipo y ella misma. levels está obsoleto y sigue solo por compatibilidad hasta salir en la v2: uloggd ya no muestra niveles desde el 21 de octubre de 2026.",
          ],
          BIO_TEXT,
        ),
      },
      {
        method: "GET",
        path: "/api/v1/search/counts",
        scope: "catalog.read",
        bucket: "read",
        summary: [
          "Quantos resultados cada aba da busca tem para q (jogos, avaliações, listas, tierlists, premiações, pessoas, empresas), contados pelos mesmos critérios de cada aba e limitados a cap (1000). Sem q, o total visível. lists conta coleções e cartelas de bingo; tierlists, as tierlists, pirâmides incluídas. Cache de 60 segundos.",
          "How many results each search tab holds for q (games, reviews, lists, tier lists, awards, people, companies), counted by each tab's own criteria and capped at cap (1000). Without q, the visible total. lists counts collections and bingo cards; tierlists, the tier lists, pyramids included. Cached for 60 seconds.",
          "Cuántos resultados tiene cada pestaña de búsqueda para q (juegos, reseñas, listas, tierlists, premios, personas, empresas), contados con los criterios de cada pestaña y limitados a cap (1000). Sin q, el total visible. lists cuenta colecciones y cartones de bingo; tierlists, las tierlists, pirámides incluidas. Caché de 60 segundos.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/profiles/{username}",
        scope: "profile.read",
        bucket: "read",
        summary: [
          "Perfil publico e nome atual, incluindo aliases. mission_streak traz a sequência de missões em dias, com current e best; é null quando o dono a desligou em Privacidade ou quando quem lê não pode ver as insígnias do perfil (bloqueio, suspensão, perfil só para seguidores).",
          "Public profile and canonical username, including aliases. mission_streak holds the mission streak in days, with current and best; it is null when the owner turned it off in Privacy or when the reader may not see the profile's badges (a block, a suspension, a followers-only profile).",
          "Perfil publico y nombre actual, incluidos alias. mission_streak trae la racha de misiones en días, con current y best; es null cuando el dueño la apagó en Privacidad o cuando quien lee no puede ver las insignias del perfil (bloqueo, suspensión, perfil solo para seguidores).",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/profiles/{username}/summary",
        scope: "profile.read",
        bucket: "read",
        summary: [
          "Contagens visíveis e relação com o visitante. viewer_follows diz se quem lê segue o perfil, e follows_viewer se o perfil segue quem lê (falso sem sessão e no próprio perfil). played, playing, backlog e wishlist contam as prateleiras da biblioteca como a página da biblioteca as filtra, dentro do que quem lê pode ver dela: played é o status COMPLETED, a prateleira Jogados; playing e backlog são as marcações; wishlist é a marcação ou o status WISHLIST. Um jogo rejogado conta em played e em playing.",
          "Visible counts and the visitor relationship. viewer_follows says whether the reader follows the profile, and follows_viewer whether the profile follows the reader (false signed out and on one's own profile). played, playing, backlog and wishlist count the library's shelves the way the library page filters them, within what the reader may see of it: played is the COMPLETED status, the Played shelf; playing and backlog are the flags; wishlist is the flag or the WISHLIST status. A game being replayed counts in both played and playing.",
          "Recuentos visibles y relación con el visitante. viewer_follows dice si quien lee sigue al perfil, y follows_viewer si el perfil sigue a quien lee (falso sin sesión y en el propio perfil). played, playing, backlog y wishlist cuentan los estantes de la biblioteca como la página de la biblioteca los filtra, dentro de lo que quien lee puede ver de ella: played es el estado COMPLETED, el estante Jugados; playing y backlog son las marcas; wishlist es la marca o el estado WISHLIST. Un juego que se rejuega cuenta en played y en playing.",
        ],
        example: `{
  "data": {
    "library": 42, "played": 18, "playing": 2, "backlog": 9, "wishlist": 7,
    "lists": 3, "reviews": 12, "diary": 30, "journeys": 20,
    "screenshots": 15, "screenshot_games": 6, "screenshot_spoilers": 1,
    "followers": 10, "following": 8,
    "viewer_follows": true, "follows_viewer": false
  }
}`,
      },
      {
        method: "GET",
        path: "/api/v1/profiles/{username}/layout",
        scope: "profile.read",
        bucket: "read",
        summary: [
          "O layout com que o perfil é desenhado: o publicado pelo dono no Profile Studio, ou o padrão. Nunca o rascunho, nem para o próprio dono. customized diz se veio de um layout publicado. Um perfil que o leitor não pode ver por inteiro responde com o padrão, como um perfil sem layout. media resolve, pelo id, só as imagens que o documento publicado cita (url, width, height, animated); uma imagem enviada para o rascunho não aparece até ser publicada.",
          "The layout the profile is drawn with: the one its owner published in Profile Studio, or the default. Never the draft, not even for the owner. customized says whether it came from a published layout. A profile the reader may not see in full answers with the default, like a profile with no layout. media resolves, by id, only the images the published document names (url, width, height, animated); an image uploaded for the draft does not appear until it is published.",
          "El layout con el que se dibuja el perfil: el publicado por el dueño en Profile Studio, o el de por defecto. Nunca el borrador, ni para el propio dueño. customized dice si vino de un layout publicado. Un perfil que el lector no puede ver entero responde con el de por defecto, como un perfil sin layout. media resuelve, por id, solo las imágenes que cita el documento publicado (url, width, height, animated); una imagen subida para el borrador no aparece hasta publicarse.",
        ],
        example: `{
  "data": {
    "layout": { "schema": 2, "page": { ... }, "sections": [ ... ] },
    "customized": true,
    "media": {
      "k3Jd8Qp2Lm": {
        "url": "https://media.uloggd.com/layout/.../....avif",
        "width": 1600, "height": 900, "animated": false
      }
    }
  }
}`,
      },
      {
        method: "GET",
        path: "/api/v1/profiles/{username}/library",
        scope: "library.read",
        bucket: "read",
        summary: [
          "A biblioteca de qualquer pessoa, pelo nome, com a sua chave: devolve o que essa pessoa mostra para você (tudo numa biblioteca pública, nada numa privada, e uma só para seguidores só se você segue). profile traz o nome atual, útil quando o pedido usou um nome antigo. has_more indica a próxima página.",
          "Anyone's library, by username, with your own key: it returns what that person shows you (everything for a public library, nothing for a private one, and a followers-only one only if you follow them). profile carries the current username, useful when the request used an old one. has_more signals another page.",
          "La biblioteca de cualquier persona, por nombre, con tu propia clave: devuelve lo que esa persona te muestra (todo en una biblioteca pública, nada en una privada, y una solo para seguidores solo si la sigues). profile trae el nombre actual, útil cuando el pedido usó uno antiguo. has_more indica otra página.",
        ],
        query: [
          { name: "page", type: "integer", note: PAGE_1000 },
          {
            name: "limit",
            type: "integer",
            note: [
              "1 a 1000, padrão 100.",
              "1 to 1000, default 100.",
              "1 a 1000, predeterminado 100.",
            ],
          },
          {
            name: "status",
            type: "string",
            note: [
              "Só um status: COMPLETED, PLAYING, ON_HOLD, DROPPED, BACKLOG ou WISHLIST.",
              "One status only: COMPLETED, PLAYING, ON_HOLD, DROPPED, BACKLOG or WISHLIST.",
              "Solo un estado: COMPLETED, PLAYING, ON_HOLD, DROPPED, BACKLOG o WISHLIST.",
            ],
          },
          {
            name: "playing, backlog, wishlist, liked",
            type: "boolean",
            note: [
              "true para só os jogos com essa marca. Combinam entre si.",
              "true for only the games with that flag. They combine.",
              "true para solo los juegos con esa marca. Se combinan.",
            ],
          },
          {
            name: "sort",
            type: "string",
            note: [
              "updated (padrão, o mais recente primeiro) ou rating (a nota mais alta primeiro).",
              "updated (default, most recent first) or rating (highest rating first).",
              "updated (predeterminado, lo más reciente primero) o rating (la nota más alta primero).",
            ],
          },
          {
            name: "games",
            type: "integer",
            note: [
              "1 para trazer nome, capa e slug de cada jogo em games, na mesma resposta.",
              "1 to include each game's name, cover and slug in games, in the same answer.",
              "1 para traer nombre, portada y slug de cada juego en games, en la misma respuesta.",
            ],
          },
        ],
        example: `curl "{{siteUrl}}/api/v1/profiles/ada/library?playing=true&games=1" \\
  -H "Authorization: Bearer ulg_live_..."`,
      },
      {
        method: "GET",
        path: "/api/v1/profiles/{username}/stats",
        scope: "profile.read",
        bucket: "read",
        summary: [
          "Tudo que a pessoa já jogou, somado: totais, ano a ano, dias da semana, jogos com mais tempo, plataformas das cópias e a distribuição das notas. Tudo contado no banco, e só o que o leitor pode ver entra na conta. taste traz os ids visíveis com os minutos de cada um, até mil, porque gênero, estúdio e publicadora não estão no banco: quem quiser essas contas pergunta ao catálogo uma vez com esses ids.",
          "Everything the person has played, added up: totals, year by year, days of the week, the games with the most time, the copies' platforms and how the ratings fall. All counted in the database, and only what the reader can see is in it. taste carries the visible ids with each one's minutes, up to a thousand, because genre, studio and publisher are not in the database: anything wanting those counts asks the catalog once with those ids.",
          "Todo lo que la persona jugó, sumado: totales, año a año, días de la semana, juegos con más tiempo, plataformas de las copias y la distribución de las notas. Todo contado en la base, y solo lo que el lector puede ver entra en la cuenta. taste trae los ids visibles con los minutos de cada uno, hasta mil, porque género, estudio y editora no están en la base: quien quiera esas cuentas le pregunta al catálogo una vez con esos ids.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/profiles/{username}/stats/days",
        scope: "profile.read",
        bucket: "read",
        query: [
          {
            name: "days",
            type: "integer",
            note: [
              "30, 90, 180 ou 365, 90 por padrão.",
              "30, 90, 180 or 365, 90 by default.",
              "30, 90, 180 o 365, 90 por defecto.",
            ],
          },
        ],
        summary: [
          "O que a pessoa fez em cada um dos últimos dias: { from, to, days: [{ day, sessions, reviews, shots }] }, só com os dias que tiveram algo. Sessões contam no dia em que foram jogadas, avaliações e shots no dia em que foram publicados, em dias de America/Sao_Paulo, e só o que o leitor pode ver entra na conta. É o que o mapa de atividade do perfil desenha.",
          "What the person did on each of their last days: { from, to, days: [{ day, sessions, reviews, shots }] }, with only the days that held something. Sessions count on the day they were played, reviews and shots on the day they were posted, in America/Sao_Paulo days, and only what the reader can see is counted. The profile's activity map draws it.",
          "Lo que la persona hizo en cada uno de sus últimos días: { from, to, days: [{ day, sessions, reviews, shots }] }, solo con los días que tuvieron algo. Las sesiones cuentan el día en que se jugaron, las reseñas y los shots el día en que se publicaron, en días de America/Sao_Paulo, y solo lo que el lector puede ver entra en la cuenta. Es lo que dibuja el mapa de actividad del perfil.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/profiles/{username}/stats/genres",
        scope: "profile.read",
        bucket: "read",
        query: [
          {
            name: "limit",
            type: "integer",
            note: [
              "1 a 8, 6 por padrão.",
              "1 to 8, 6 by default.",
              "1 a 8, 6 por defecto.",
            ],
          },
        ],
        summary: [
          "Os gêneros dos jogos que a pessoa jogou, pelo catálogo dos jogos da biblioteca, com mais jogos primeiro: { genres: [{ name, games, minutes }], games }. A biblioteca é lida como o leitor, então uma biblioteca fechada para ele responde sem gêneros. É o que o gráfico de gêneros do perfil desenha.",
          "The genres of the games the person played, from the catalog entries of their library, most games first: { genres: [{ name, games, minutes }], games }. The library is read as the reader, so a library closed to them answers with no genres. The profile's genre chart draws it.",
          "Los géneros de los juegos que la persona jugó, según el catálogo de los juegos de su biblioteca, con más juegos primero: { genres: [{ name, games, minutes }], games }. La biblioteca se lee como el lector, así que una biblioteca cerrada para él responde sin géneros. Es lo que dibuja el gráfico de géneros del perfil.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/profiles/{username}/badges",
        scope: "profile.read",
        bucket: "read",
        summary: [
          "As insígnias da pessoa: { earned: [{ slug, earned_at, hidden }], holders: { slug: número }, progress }. earned vem da mais recente para a mais antiga e traz só o que o leitor pode ver: o perfil segue a sua visibilidade, bloqueios e suspensão, e as insígnias de jogos jogados seguem também a visibilidade da biblioteca. hidden é uma insígnia que a moderação ocultou, que só a dona e a moderação leem. holders diz quantos membros têm cada insígnia. progress só vem para a dona do perfil: [{ slug, current, target }] na unidade de cada uma (uma contagem, minutos para as horas jogadas, dias de conta para os aniversários); para qualquer outra pessoa é null. Os nomes e as regras das insígnias estão no site, em /u/{username}/badges.",
          "The person's badges: { earned: [{ slug, earned_at, hidden }], holders: { slug: number }, progress }. earned is newest first and holds only what the reader may see: the profile's visibility, blocks and suspension apply, and the played games badges also follow the library's visibility. hidden is a badge moderation hid, read only by its owner and the moderators. holders says how many members hold each badge. progress comes only for the profile's owner: [{ slug, current, target }] in each badge's unit (a count, minutes for hours played, days as a member for the anniversaries); for anybody else it is null. The badges' names and rules are on the site, at /u/{username}/badges.",
          "Las insignias de la persona: { earned: [{ slug, earned_at, hidden }], holders: { slug: número }, progress }. earned va de la más reciente a la más antigua y trae solo lo que el lector puede ver: se aplican la visibilidad del perfil, los bloqueos y la suspensión, y las insignias de juegos jugados siguen también la visibilidad de la biblioteca. hidden es una insignia que la moderación ocultó, que solo leen su dueña y la moderación. holders dice cuántos miembros tienen cada insignia. progress solo llega para la dueña del perfil: [{ slug, current, target }] en la unidad de cada una (un recuento, minutos para las horas jugadas, días de cuenta para los aniversarios); para cualquier otra persona es null. Los nombres y las reglas de las insignias están en el sitio, en /u/{username}/badges.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/profiles/{username}/journeys",
        scope: "journal.read",
        bucket: "read",
        query: [
          {
            name: "page",
            type: "integer",
            note: ["1 a 200.", "1 to 200.", "1 a 200."],
          },
          {
            name: "limit",
            type: "integer",
            note: [
              "1 a 48, 24 por padrão.",
              "1 to 48, 24 by default.",
              "1 a 48, 24 por defecto.",
            ],
          },
        ],
        summary: [
          "As jornadas visíveis da pessoa, mais recentes primeiro, com os jogos do catálogo junto, no formato de /api/v1/games. Uma jornada é uma passagem por um jogo: estado, datas, dificuldade, até onde foi e a cópia em que foi jogada. A regra de visibilidade é a mesma de sempre: uma jornada é tão visível quanto o que há dentro dela, e sempre visível para quem a escreveu, então um estranho vê as que têm algo público e os totais dessa parte pública.",
          "The person's visible runs, newest first, with the catalog rows beside them, in the shape of /api/v1/games. A run is one pass through a game: its state, dates, difficulty, how far it got and the copy it was played on. The visibility rule is the usual one: a run is as visible as what is inside it and always visible to its author, so a stranger sees the ones with something public in them and the totals of that public part.",
          "Los recorridos visibles de la persona, del más reciente al más antiguo, con los juegos del catálogo al lado, con la forma de /api/v1/games. Un recorrido es un paso por un juego: estado, fechas, dificultad, hasta dónde llegó y la copia en que se jugó. La regla de visibilidad es la de siempre: un recorrido es tan visible como lo que hay dentro, y siempre visible para quien lo escribió.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/profiles/{username}/year/{year}",
        scope: "profile.read",
        bucket: "read",
        summary: [
          "O ano de alguém, de 2000 até o ano atual, com o que a pessoa que lê pode ver: sessions, reviews, library, lists, screenshots, journeys e totals. library traz as linhas da biblioteca que se moveram no ano (terminadas, começadas, adicionadas ou alteradas), cada uma com added e played. played diz se é um jogo jogado naquele ano: terminado ou começado no ano, adicionado no ano já num estado jogado (PLAYING, COMPLETED, DROPPED, ON_HOLD), ou ainda marcado como jogando e alterado pela última vez no ano. Pôr na lista de desejos ou no backlog, dar outra nota ou trocar a capa move a linha, mas não é jogar: conte os jogos do ano pelas sessões e pelas linhas com played.",
          "Somebody's year, from 2000 through the current one, with what the reader may see: sessions, reviews, library, lists, screenshots, journeys and totals. library holds the library rows that moved in the year (finished, started, added or changed), each with added and played. played says whether it is a game played that year: finished or started in it, added in it already in a played state (PLAYING, COMPLETED, DROPPED, ON_HOLD), or still marked as being played and last changed in it. Wishlisting, backlogging, rating again or changing a cover moves a row but is not playing: count the year's games from the sessions and the rows with played.",
          "El año de alguien, de 2000 hasta el actual, con lo que quien lee puede ver: sessions, reviews, library, lists, screenshots, journeys y totals. library trae las filas de la biblioteca que se movieron en el año (terminadas, empezadas, añadidas o cambiadas), cada una con added y played. played dice si es un juego jugado ese año: terminado o empezado en él, añadido en él ya en un estado jugado (PLAYING, COMPLETED, DROPPED, ON_HOLD), o todavía marcado como jugando y cambiado por última vez en él. Añadir a deseados o al backlog, cambiar la nota o la portada mueve la fila, pero no es jugar: cuenta los juegos del año por las sesiones y las filas con played.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/profiles/{username}/minerals",
        scope: "profile.read",
        bucket: "read",
        summary: [
          "Saldo público de minerais e grants, os minerais que a atividade da conta sorteou, sem o histórico de transferências. standing e o level de cada grant estão descontinuados: o uloggd não mostra mais níveis desde 21 de outubro de 2026, e eles continuam só por compatibilidade até sair na v2.",
          "Public mineral balances and grants, the minerals the account's activity drew, without the transfer ledger. standing and each grant's level are deprecated: uloggd has not shown levels since 21 October 2026, and they remain only for compatibility until they are removed in v2.",
          "Saldos públicos de minerales y grants, los minerales que sorteó la actividad de la cuenta, sin el historial de transferencias. standing y el level de cada grant están obsoletos: uloggd ya no muestra niveles desde el 21 de octubre de 2026, y siguen solo por compatibilidad hasta salir en la v2.",
        ],
      },
      {
        method: "GET",
        path: "/api/v1/profiles/{username}/connections",
        scope: "social.read",
        bucket: "read",
        summary: join(
          [
            "Quem segue alguém, ou quem essa pessoa segue. Paginado por created_at e não por deslocamento: a lista está sendo rolada enquanto contas seguem e deixam de seguir, e um deslocamento pularia ou repetiria uma linha toda vez que as de cima se mexessem. O cursor é o created_at do último item devolvido.",
            "Who follows somebody, or who they follow. Paged on created_at rather than by offset: the list is being scrolled while accounts follow and unfollow, and an offset would skip or repeat a row every time the ones above it moved. The cursor is the created_at of the last item returned.",
            "Quién sigue a alguien, o a quién sigue esa persona. Paginado por created_at y no por desplazamiento: la lista se recorre mientras hay cuentas siguiendo y dejando de seguir, y un desplazamiento saltaría o repetiría una fila cada vez que se movieran las de arriba. El cursor es el created_at del último elemento devuelto.",
          ],
          BIO_TEXT,
        ),
        query: [
          {
            name: "tab",
            type: "string",
            note: [
              "followers ou following. O padrão é followers.",
              "followers or following. The default is followers.",
              "followers o following. Por defecto followers.",
            ],
          },
          {
            name: "before",
            type: "string",
            note: [
              "O created_at do último item da página anterior.",
              "The created_at of the last item on the previous page.",
              "El created_at del último elemento de la página anterior.",
            ],
          },
          {
            name: "limit",
            type: "integer",
            note: [
              "De 1 a 50. O padrão é 20.",
              "1 to 50. The default is 20.",
              "De 1 a 50. Por defecto 20.",
            ],
          },
          {
            name: "q",
            type: "string",
            note: [
              "Filtra por nome de usuário ou nome de exibição.",
              "Filters by username or display name.",
              "Filtra por nombre de usuario o nombre visible.",
            ],
          },
        ],
      },
      {
        method: "GET",
        path: "/api/v1/profiles/{username}/verification",
        scope: null,
        bucket: "read",
        summary: [
          'Quem respondeu pela verificação de uma conta, e quando. Sem escopo: o selo já está no perfil para quem quiser ver, e isto só diz o que ele significa. Uma conta que nunca foi verificada responde null, e não uma recusa: "não" é uma resposta aqui, não um segredo. Aceita o username ou o id, porque um é o que tem quem lê um perfil e o outro é o que tem quem já carregou a linha.',
          'Who vouched for an account\'s badge, and when. No scope: the badge is already on the profile for anyone to see, and this only says what it means. An account that was never verified answers null rather than a refusal: "no" is an answer here, not a secret. It takes the username or the id, because one is what somebody reading a profile has and the other is what a page that already loaded the row has.',
          'Quién respondió por la verificación de una cuenta, y cuándo. Sin permiso: la insignia ya está en el perfil para quien quiera verla, y esto solo dice qué significa. Una cuenta que nunca fue verificada responde null, y no un rechazo: "no" es una respuesta aquí, no un secreto. Acepta el username o el id, porque uno es lo que tiene quien lee un perfil y el otro lo que tiene una página que ya cargó la fila.',
        ],
      },
      {
        method: "GET",
        path: "/api/v1/profiles/levels",
        scope: null,
        bucket: "read",
        summary: [
          "Descontinuada. O nível de várias contas de uma vez (level, xp e de onde ele veio). O uloggd não mostra mais níveis desde 21 de outubro de 2026: a rota continua respondendo só por compatibilidade até sair na v2, e nada novo deve depender dela.",
          "Deprecated. Standing for several accounts at once (level, xp and where it came from). uloggd has not shown levels since 21 October 2026: the route keeps answering only for compatibility until it is removed in v2, and nothing new should depend on it.",
          "Obsoleta. El nivel de varias cuentas a la vez (level, xp y de dónde vino). uloggd ya no muestra niveles desde el 21 de octubre de 2026: la ruta sigue respondiendo solo por compatibilidad hasta salir en la v2, y nada nuevo debe depender de ella.",
        ],
        query: [
          {
            name: "ids",
            type: "string",
            required: true,
            note: [
              "De 1 a 100 ids de conta, separados por vírgula.",
              "1 to 100 account ids, separated by commas.",
              "De 1 a 100 ids de cuenta, separados por comas.",
            ],
          },
        ],
      },
    ],
  },
  {
    slug: "minerals",
    title: ["Minerais", "Minerals", "Minerales"],
    blurb: [
      "A carteira: o que a atividade sorteou e o que trocou de mãos. Cada atividade escrita (na biblioteca, no diário, nas avaliações, nas listas, na galeria ou nos comentários) soma pontos por trás, e cada marca alcançada sorteia um mineral, pago pelo banco quando a atividade é gravada. O level das linhas de grants está descontinuado: o uloggd não mostra mais níveis desde 21 de outubro de 2026, e o campo continua só por compatibilidade até sair na v2.",
      "The wallet: what activity drew and what has changed hands. Every activity written (in the library, the journal, reviews, lists, the gallery or comments) adds points behind the scenes, and each threshold reached draws one mineral, paid by the database when the activity is written. The level on grant rows is deprecated: uloggd has not shown levels since 21 October 2026, and the field remains only for compatibility until it is removed in v2.",
      "La cartera: lo que sorteó la actividad y lo que cambió de manos. Cada actividad escrita (en la biblioteca, el diario, las reseñas, las listas, la galería o los comentarios) suma puntos por detrás, y cada marca alcanzada sortea un mineral, que la base paga cuando se graba la actividad. El level de las filas de grants está obsoleto: uloggd ya no muestra niveles desde el 21 de octubre de 2026, y el campo sigue solo por compatibilidad hasta salir en la v2.",
    ],
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/minerals",
        scope: "profile.read",
        bucket: "read",
        summary: [
          "Os minerais que a atividade da conta sorteou (grants) e as últimas cinquenta transferências em que ela aparece, de um lado ou do outro. O level de cada grant está descontinuado e sai na v2. Cada transferência traz também opened_at (quando quem recebeu abriu o presente; null enquanto fechado), confirmed (quem enviou confirmou que era ele), sender_avatar_url e recipient_avatar_url. Uma conta apagada deixa a transferência no lugar com o lado dela vazio (null): o que foi dado continua dado.",
          "The minerals the account's activity drew (grants), and the last fifty transfers it appears in, on either side. Each grant's level is deprecated and will be removed in v2. Each transfer also carries opened_at (when its recipient opened the gift; null while closed), confirmed (its sender confirmed it was them), sender_avatar_url and recipient_avatar_url. A deleted account leaves the transfer in place with its side empty (null): what was given stays given.",
          "Los minerales que sorteó la actividad de la cuenta (grants) y las últimas cincuenta transferencias en las que aparece, de un lado o del otro. El level de cada grant está obsoleto y sale en la v2. Cada transferencia trae también opened_at (cuándo quien la recibió abrió el regalo; null mientras está cerrado), confirmed (quien envió confirmó que era él), sender_avatar_url y recipient_avatar_url. Una cuenta eliminada deja la transferencia en su lugar con su lado vacío (null): lo dado sigue dado.",
        ],
      },
      {
        method: "POST",
        path: "/api/v1/minerals",
        scope: "profile.write",
        bucket: "write",
        summary: [
          "Recolhe algum sorteio que a atividade da conta ainda deva. O banco já paga cada sorteio quando a atividade é gravada, então o comum é uma lista vazia. Pedir duas vezes não cobra duas vezes: cada sorteio é chaveado pela conta e pelo seu level, então a segunda chamada não insere nada e responde uma lista vazia. O level de cada linha está descontinuado: o uloggd não mostra mais níveis desde 21 de outubro de 2026, e o campo continua só por compatibilidade até sair na v2.",
          "Collects any draw the account's activity is still owed. The database already pays each draw when the activity is written, so the usual answer is an empty list. Asking twice does not pay twice: each draw is keyed on the account and its level, so the second call inserts nothing and answers an empty list. Each row's level is deprecated: uloggd has not shown levels since 21 October 2026, and the field remains only for compatibility until it is removed in v2.",
          "Recoge algún sorteo que la actividad de la cuenta todavía deba. La base ya paga cada sorteo cuando se graba la actividad, así que lo común es una lista vacía. Pedir dos veces no paga dos veces: cada sorteo está indexado por la cuenta y su level, así que la segunda llamada no inserta nada y responde una lista vacía. El level de cada fila está obsoleto: uloggd ya no muestra niveles desde el 21 de octubre de 2026, y el campo sigue solo por compatibilidad hasta salir en la v2.",
        ],
      },
      {
        method: "POST",
        path: "/api/v1/minerals/transfers",
        scope: "profile.write",
        bucket: "write",
        summary: [
          "Envia minérios para outra conta. Tudo ou nada: se faltar qualquer um, nada sai. Responde 201 com id, username e replayed. O banco decide cada regra e recusa com o motivo em error.reason: a conta que envia precisa ter pelo menos 7 dias (account_too_new, com available_at) e e-mail confirmado (email_unverified), e não pode estar suspensa (account_suspended); quem recebe não pode ser você (cannot_send_to_self), ter bloqueado ou sido bloqueado (blocked), estar suspenso ou ser uma conta privada que não aceitou você (recipient_unavailable). Cada envio leva até 10 minérios (too_many_minerals); faltando saldo, insufficient_balance diz em mineral qual faltou. Em 24 horas corridas: 10 envios (transfer_limit), 30 minérios no total (daily_limit) e 15 para a mesma pessoa (pair_limit), cada um com 429 e retry_after. Um envio de 5 minérios ou mais, ou com rubi, pede que o dono confirme que é ele: 403 com reason password_required, reauthentication_required (second_factor diz se um code serve), password_incorrect ou code_incorrect, e o mesmo pedido de novo com password ou code. Uma chave não confirma presença, então por chave só saem envios menores (confirmation_required). Mandar a mesma request_key de novo devolve o envio já feito, com replayed verdadeiro, sem mover nada; a mesma chave para outro envio é 409 (request_key_reused). Quem recebe é avisado e encontra um presente fechado na carteira.",
          "Sends minerals to another account. All or nothing: if any is short, nothing moves. Answers 201 with id, username and replayed. The database decides every rule and refuses with the rule in error.reason: the sending account must be at least 7 days old (account_too_new, with available_at) with a confirmed email (email_unverified), and not suspended (account_suspended); the recipient cannot be yourself (cannot_send_to_self), have blocked you or been blocked (blocked), be suspended or be a private account that has not accepted you (recipient_unavailable). One send carries at most 10 minerals (too_many_minerals); when the balance is short, insufficient_balance names the mineral in mineral. In a rolling 24 hours: 10 sends (transfer_limit), 30 minerals in total (daily_limit) and 15 to the same person (pair_limit), each a 429 with retry_after. A send of 5 minerals or more, or with a ruby, asks its owner to confirm it is them: 403 with reason password_required, reauthentication_required (second_factor says whether a code would do), password_incorrect or code_incorrect, then the same request again with password or code. A key cannot confirm presence, so a key only makes the smaller sends (confirmation_required). Sending the same request_key again answers with the send already made, replayed true, and moves nothing; the same key for a different send is a 409 (request_key_reused). The recipient is notified and finds a wrapped gift in their wallet.",
          "Envía minerales a otra cuenta. Todo o nada: si falta cualquiera, nada sale. Responde 201 con id, username y replayed. La base decide cada regla y rechaza con el motivo en error.reason: la cuenta que envía debe tener al menos 7 días (account_too_new, con available_at) y el correo confirmado (email_unverified), y no estar suspendida (account_suspended); quien recibe no puede ser uno mismo (cannot_send_to_self), haber bloqueado o sido bloqueado (blocked), estar suspendido o ser una cuenta privada que no te aceptó (recipient_unavailable). Cada envío lleva hasta 10 minerales (too_many_minerals); si falta saldo, insufficient_balance dice en mineral cuál faltó. En 24 horas corridas: 10 envíos (transfer_limit), 30 minerales en total (daily_limit) y 15 a la misma persona (pair_limit), cada uno con 429 y retry_after. Un envío de 5 minerales o más, o con rubí, pide que el dueño confirme que es él: 403 con reason password_required, reauthentication_required (second_factor dice si sirve un code), password_incorrect o code_incorrect, y la misma petición otra vez con password o code. Una clave no confirma presencia, así que por clave solo salen los envíos menores (confirmation_required). Enviar la misma request_key otra vez devuelve el envío ya hecho, con replayed verdadero, sin mover nada; la misma clave para otro envío es 409 (request_key_reused). Quien recibe recibe un aviso y encuentra un regalo cerrado en su cartera.",
        ],
        body: [
          {
            name: "username",
            type: "string",
            required: true,
            note: ["Quem recebe.", "Who receives them.", "Quién los recibe."],
          },
          {
            name: "items",
            type: "object",
            required: true,
            note: [
              "Um mineral para cada quantidade inteira acima de zero, até 10 no total.",
              "One mineral to each whole amount above zero, 10 at most in all.",
              "Un mineral por cada cantidad entera mayor que cero, hasta 10 en total.",
            ],
          },
          {
            name: "note",
            type: "string",
            note: [
              "Opcional. Uma linha de até 140 caracteres, sem links.",
              "Optional. One line of up to 140 characters, with no links.",
              "Opcional. Una línea de hasta 140 caracteres, sin enlaces.",
            ],
          },
          {
            name: "request_key",
            type: "string",
            note: [
              "Opcional, de 8 a 100 letras, dígitos, hífens ou sublinhados: torna o envio seguro de repetir. O cabeçalho Idempotency-Key também serve.",
              "Optional, 8 to 100 letters, digits, hyphens or underscores: makes the send safe to retry. The Idempotency-Key header works too.",
              "Opcional, de 8 a 100 letras, dígitos, guiones o guiones bajos: hace el envío seguro de repetir. La cabecera Idempotency-Key también sirve.",
            ],
          },
          {
            name: "password",
            type: "string",
            note: [
              "Só quando um envio grande pede: a senha da conta.",
              "Only when a large send asks for it: the account's password.",
              "Solo cuando un envío grande lo pide: la contraseña de la cuenta.",
            ],
          },
          {
            name: "code",
            type: "string",
            note: [
              "Só quando um envio grande pede, para uma conta sem senha com verificação em duas etapas: seis dígitos do app ou um código de recuperação.",
              "Only when a large send asks for it, for an account with no password and two-factor on: six digits from the app or a recovery code.",
              "Solo cuando un envío grande lo pide, para una cuenta sin contraseña y con verificación en dos pasos: seis dígitos de la app o un código de recuperación.",
            ],
          },
        ],
      },
      {
        method: "GET",
        path: "/api/v1/minerals/transfers/allowance",
        scope: "profile.read",
        bucket: "read",
        summary: [
          "Antes de um envio: recipient (id, username, display_name, avatar_url, verified e created_at de quem receberia, para distinguir um nome parecido), allowance (reason diz por que nada pode sair agora, ou null, e available_at quando isso passa; per_transfer, confirm_from, day_minerals_left, day_transfers_left, pair_minerals_left e note_max) e wallet, o saldo de quem pergunta. É só uma orientação: o envio confere tudo de novo.",
          "Before a send: recipient (id, username, display_name, avatar_url, verified and created_at of who would receive, to tell a lookalike name apart), allowance (reason says why nothing can be sent now, or null, and available_at when that lifts; per_transfer, confirm_from, day_minerals_left, day_transfers_left, pair_minerals_left and note_max) and wallet, the caller's balances. Advice only: the send checks everything again.",
          "Antes de un envío: recipient (id, username, display_name, avatar_url, verified y created_at de quien recibiría, para distinguir un nombre parecido), allowance (reason dice por qué nada puede salir ahora, o null, y available_at cuándo pasa; per_transfer, confirm_from, day_minerals_left, day_transfers_left, pair_minerals_left y note_max) y wallet, el saldo de quien pregunta. Es solo una orientación: el envío lo comprueba todo otra vez.",
        ],
        query: [
          {
            name: "username",
            type: "string",
            required: true,
            note: ["Quem receberia.", "Who would receive.", "Quién recibiría."],
          },
        ],
      },
      {
        method: "POST",
        path: "/api/v1/minerals/transfers/opened",
        scope: "profile.write",
        bucket: "write",
        summary: [
          "Abre presentes: marca transferências recebidas como abertas, uma vez só. Sem ids, abre todas; ids de outra pessoa não abrem nada. Responde opened, quantas ainda estavam fechadas. GET /minerals diz em opened_at quando cada uma foi aberta (null enquanto fechada).",
          "Opens gifts: marks received transfers as opened, once. Without ids it opens them all; somebody else's ids open nothing. Answers opened, how many were still closed. GET /minerals says in opened_at when each was opened (null while closed).",
          "Abre regalos: marca transferencias recibidas como abiertas, una sola vez. Sin ids, abre todas; los ids de otra persona no abren nada. Responde opened, cuántas seguían cerradas. GET /minerals dice en opened_at cuándo se abrió cada una (null mientras está cerrada).",
        ],
        body: [
          {
            name: "ids",
            type: "string[]",
            note: [
              "Opcional, de 1 a 50 ids de transferência.",
              "Optional, 1 to 50 transfer ids.",
              "Opcional, de 1 a 50 ids de transferencia.",
            ],
          },
        ],
      },
    ],
  },
  {
    slug: "comments",
    title: ["Comentários", "Comments", "Comentarios"],
    blurb: [
      "As respostas sob uma publicação e sob um perfil. São duas tabelas no banco, por causa da ordem em que foram construídas, e um recurso só aqui, porque a diferença não é de quem lê.",
      "The replies under a post and under a profile. They are two tables in the database, an accident of the order they were built in, and one resource here, because the difference is not the reader's.",
      "Las respuestas bajo una publicación y bajo un perfil. Son dos tablas en la base, por el orden en que se construyeron, y un solo recurso aquí, porque la diferencia no es de quien lee.",
    ],
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/comments",
        scope: "comments.read",
        bucket: "read",
        summary: join(
          [
            "As respostas em algo, das mais antigas para as mais novas, com o autor de cada uma e a contagem de curtidas. Uma resposta removida continua no lugar, com body vazio e deleted_at preenchido, para que as respostas a ela não percam a conversa; removed_by_staff diz se foi a moderação que a removeu, e não o autor ou o dono do que ela comenta. contains_spoilers diz que a resposta revela algo, para perguntar antes de mostrar: é verdadeiro quando o autor ou a moderação a marcou como spoiler. As duas marcas vêm também separadas, author_spoilers a do autor e staff_spoilers a da moderação, que o autor não desfaz.",
            "The replies on something, oldest first, with each one's author and its like count. A removed reply stays in its place, with an empty body and deleted_at set, so the replies to it keep their thread; removed_by_staff says whether moderation removed it, rather than its author or the owner of what it sits under. contains_spoilers says the reply gives something away, to ask before showing it: it is true when its author or moderation marked it as a spoiler. The two marks also come apart, author_spoilers the author's and staff_spoilers moderation's, which the author cannot undo.",
            "Las respuestas en algo, de las más antiguas a las más nuevas, con el autor de cada una y su cuenta de me gusta. Una respuesta eliminada sigue en su lugar, con body vacío y deleted_at lleno, para que las respuestas a ella no pierdan el hilo; removed_by_staff dice si la eliminó moderación, y no su autor o el dueño de lo que comenta. contains_spoilers dice que la respuesta revela algo, para preguntar antes de mostrarla: es verdadero cuando su autor o moderación la marcó como spoiler. Las dos marcas vienen también por separado, author_spoilers la del autor y staff_spoilers la de moderación, que el autor no puede deshacer.",
          ],
          COMMENT_MARKDOWN,
          COMMENT_GIF,
        ),
        query: [
          {
            name: "on",
            type: "string",
            required: true,
            note: [
              "review, list, screenshot, diary, award ou profile.",
              "review, list, screenshot, diary, award or profile.",
              "review, list, screenshot, diary, award o profile.",
            ],
          },
          {
            name: "id",
            type: "string",
            required: true,
            note: [
              "O id do conteúdo. Com on=profile é o username, porque é o único nome que um perfil tem por aqui.",
              "The content's id. With on=profile it is the username, because that is the only name a profile has here.",
              "El id del contenido. Con on=profile es el username, porque es el único nombre que un perfil tiene aquí.",
            ],
          },
        ],
      },
      {
        method: "GET",
        path: "/api/v1/comments/{id}",
        scope: "comments.read",
        bucket: "read",
        summary: join(
          [
            "Uma resposta com a conversa em volta: o que a página de um comentário mostra. id é o uuid da resposta ou o public_id de 10 caracteres dos links; outra coisa é 400 invalid_request. Os public_id são únicos em cada uma das duas tabelas, não entre elas: se um dia um coincidir, vale a resposta sob uma publicação. data é a resposta, com on, o tipo do que ela comenta (o mesmo on do POST). ancestors são as respostas acima dela, da primeira da conversa até a que ela responde, e replies, todas as respostas abaixo dela, das mais antigas para as mais novas, numa lista só com parent_id. Todas têm os campos das linhas de GET /api/v1/comments, com like_count como número. Uma resposta removida também é respondida, com body vazio e deleted_at preenchido, porque as respostas a ela continuam lá. Uma resposta, ou o que ela comenta, que quem lê não pode ver (o autor está bloqueado ou suspenso, a publicação é privada ou só para seguidores, a sessão ainda está aberta) é 404 not_found, igual a uma que não existe. ancestors para na primeira resposta acima que quem lê não pode ver (aí a primeira de ancestors, ou a própria data, ainda tem parent_id), e uma resposta abaixo de uma escondida fica de fora de replies. target é o que ela comenta: on e id são o que o POST /api/v1/comments recebe para responder ali (o uuid da publicação, ou o username num perfil); path é a página, sem o prefixo de idioma; variant é shot ou clip numa screenshot, collection, tierlist ou bingo numa lista, e null no resto; title é o nome do item ou, sem um, o nome do jogo (um shot ou clip tem como nome as palavras da descrição, a menos que esteja marcado como spoiler); thumbnail_url é a capa do jogo numa avaliação ou sessão, a imagem de um shot ou clip e a foto num perfil; ele e game vêm null quando não há. comments_scope (null em premiações e perfis), author.comment_scope e viewer_follows_author são o que decide se quem lê pode responder, mas é o banco que decide, no POST.",
            "One reply with the conversation around it: what a comment's own page shows. id is the reply's uuid or the 10-character public_id its links carry; anything else is 400 invalid_request. Public ids are unique within each of the two tables, not across them: should one ever match in both, the reply under a post wins. data is the reply, with on, the kind of thing it sits under (the POST's on). ancestors are the replies above it, from the first of the conversation down to the one it answers, and replies is every reply below it, oldest first, in one list with parent_id. All of them carry the fields of GET /api/v1/comments's rows, with like_count as a number. A removed reply is answered too, with an empty body and deleted_at set, because the replies to it are still there. A reply, or what it sits under, that the reader may not see (its author is blocked or suspended, the post is private or for followers only, the session is still open) is 404 not_found, the same as one that does not exist. ancestors stops at the first reply above that the reader may not see (the first of ancestors, or data itself, then still has a parent_id), and a reply below a hidden one is left out of replies. target is what it sits under: on and id are what POST /api/v1/comments takes to reply there (the post's uuid, or the username on a profile); path is its page, without the language prefix; variant is shot or clip on a screenshot, collection, tierlist or bingo on a list, and null otherwise; title is the item's name or, without one, its game's name (a shot's or clip's name is its description's words, unless it is marked as a spoiler); thumbnail_url is the game's cover on a review or a session, a shot's or clip's picture, and the picture on a profile; it and game are null when there is none. comments_scope (null on awards and profiles), author.comment_scope and viewer_follows_author are what decides whether the reader may reply, but the database decides, on the POST.",
            "Una respuesta con la conversación alrededor: lo que muestra la página de un comentario. id es el uuid de la respuesta o el public_id de 10 caracteres de los enlaces; cualquier otra cosa es 400 invalid_request. Los public_id son únicos en cada una de las dos tablas, no entre ellas: si algún día uno coincidiera, gana la respuesta bajo una publicación. data es la respuesta, con on, el tipo de lo que comenta (el on del POST). ancestors son las respuestas por encima de ella, desde la primera de la conversación hasta la que ella responde, y replies, todas las respuestas por debajo, de las más antiguas a las más nuevas, en una sola lista con parent_id. Todas tienen los campos de las filas de GET /api/v1/comments, con like_count como número. Una respuesta eliminada también se devuelve, con body vacío y deleted_at lleno, porque las respuestas a ella siguen ahí. Una respuesta, o lo que comenta, que quien lee no puede ver (su autor está bloqueado o suspendido, la publicación es privada o solo para seguidores, la sesión sigue abierta) es 404 not_found, igual que una que no existe. ancestors se detiene en la primera respuesta de arriba que quien lee no puede ver (entonces la primera de ancestors, o la propia data, aún tiene parent_id), y una respuesta por debajo de una oculta queda fuera de replies. target es lo que comenta: on e id son lo que POST /api/v1/comments recibe para responder ahí (el uuid de la publicación, o el username en un perfil); path es su página, sin el prefijo de idioma; variant es shot o clip en una screenshot, collection, tierlist o bingo en una lista, y null en lo demás; title es el nombre del elemento o, sin uno, el nombre del juego (el nombre de un shot o clip son las palabras de su descripción, salvo que esté marcado como spoiler); thumbnail_url es la portada del juego en una reseña o sesión, la imagen de un shot o clip y la foto en un perfil; él y game vienen null cuando no hay. comments_scope (null en premiaciones y perfiles), author.comment_scope y viewer_follows_author son lo que decide si quien lee puede responder, pero quien decide es la base, en el POST.",
          ],
          COMMENT_MARKDOWN,
          COMMENT_GIF,
        ),
        example: `{
  "data": {
    "id": "6f1d2c34-...",
    "public_id": "9kQ2mV7xRt",
    "parent_id": "0b7e9a12-...",
    "author_id": "3c5a...",
    "body": "Same here, the last boss took me **ages**.",
    "deleted_at": null,
    "created_at": "2026-10-25T14:32:00.000Z",
    "updated_at": "2026-10-25T14:32:00.000Z",
    "like_count": 2,
    "liked_by_viewer": false,
    "username": "ada",
    "display_name": "Ada",
    "avatar_url": null,
    "verified": false,
    "contains_spoilers": false,
    "removed_by_staff": false,
    "author_spoilers": false,
    "staff_spoilers": false,
    "gif": null,
    "on": "review"
  },
  "target": {
    "on": "review",
    "id": "a41f...",
    "public_id": "aB3xY7kQ2m",
    "path": "review/aB3xY7kQ2m",
    "variant": null,
    "title": "Hades",
    "game": { "igdb_id": 113112, "name": "Hades" },
    "thumbnail_url": "https://images.igdb.com/igdb/image/upload/t_cover_big/...jpg",
    "contains_spoilers": false,
    "sensitive": false,
    "comments_scope": "EVERYONE",
    "author": {
      "id": "8d2e...",
      "username": "ana",
      "display_name": "Ana",
      "avatar_url": null,
      "verified": false,
      "comment_scope": "EVERYONE"
    },
    "viewer_follows_author": false
  },
  "ancestors": [{ "...": "the same fields as data, without on" }],
  "replies": [
    {
      "public_id": "Hn4sWq8ZeP",
      "parent_id": "6f1d2c34-...",
      "body": "",
      "gif": {
        "provider": "klipy",
        "slug": "victory-dance",
        "title": "Victory dance",
        "width": 220,
        "height": 124,
        "mp4": "https://static.klipy.com/...mp4",
        "webp": "https://static.klipy.com/...webp",
        "poster": "https://static.klipy.com/...jpg"
      },
      "...": "the same fields as data, without on"
    }
  ]
}`,
      },
      {
        method: "POST",
        path: "/api/v1/comments",
        scope: "comments.write",
        bucket: "write",
        summary: [
          "Responde. Quem publicou decide quem pode: um espaço fechado responde 403 forbidden e a mensagem diz que foi isso. A resposta volta com gif, o GIF guardado ou null.",
          "Reply. The author decides who may: a closed space answers 403 forbidden and the message says so. The reply comes back with gif, the GIF stored or null.",
          "Responde. Quien publicó decide quién puede: un espacio cerrado responde 403 forbidden y el mensaje lo dice. La respuesta vuelve con gif, el GIF guardado o null.",
        ],
        body: [
          {
            name: "on",
            type: "string",
            required: true,
            note: [
              "O mesmo do GET.",
              "The same as the GET's.",
              "El mismo del GET.",
            ],
          },
          {
            name: "id",
            type: "string",
            required: true,
            note: [
              "O mesmo do GET.",
              "The same as the GET's.",
              "El mismo del GET.",
            ],
          },
          {
            name: "body",
            type: "string",
            note: join(COMMENT_BODY, [
              "Obrigatório, a menos que gif venha junto: com um GIF, body pode faltar, vir vazio ou só com espaços e quebras de linha, e a resposta é só o GIF.",
              "Required unless gif comes with it: with a GIF, body may be left out, empty or only spaces and line breaks, and the reply is the GIF alone.",
              "Obligatorio, salvo que gif venga con él: con un GIF, body puede faltar, venir vacío o solo con espacios y saltos de línea, y la respuesta es solo el GIF.",
            ]),
          },
          {
            name: "parent_id",
            type: "string",
            note: [
              "A resposta a que esta responde. A conversa tem um limite de profundidade, e passar dele é 400.",
              "The reply this one answers. A conversation has a depth limit, and going past it is a 400.",
              "La respuesta a la que esta contesta. La conversación tiene un límite de profundidad, y pasarlo es un 400.",
            ],
          },
          {
            name: "contains_spoilers",
            type: "boolean",
            note: [
              "true quando a resposta revela algo, para que quem lê seja avisado antes de abri-la. É a marca do próprio autor; por padrão, false.",
              "true when the reply gives something away, so readers are asked before it opens. It is the author's own mark; false by default.",
              "true cuando la respuesta revela algo, para que quien lee sea avisado antes de abrirla. Es la marca del propio autor; false por defecto.",
            ],
          },
          {
            name: "gif",
            type: "object",
            note: join(COMMENT_GIF_SHAPE, [
              "Um por resposta, no máximo. Sem ele, ou com null, a resposta não tem GIF.",
              "One per reply, at most. Without it, or with null, the reply has no GIF.",
              "Uno por respuesta, como máximo. Sin él, o con null, la respuesta no tiene GIF.",
            ]),
          },
        ],
      },
      {
        method: "PATCH",
        path: "/api/v1/comments/{id}",
        scope: "comments.write",
        bucket: "write",
        summary: [
          "Reescreve uma resposta sua. id é o uuid da resposta, não o public_id. O id basta: as duas tabelas tiram os ids do mesmo gerador, então não é preciso dizer de qual delas ele é. A resposta volta com gif, o GIF que ficou ou null.",
          "Rewrite one of your replies. id is the reply's uuid, not its public_id. The id is enough: both tables take their ids from the same generator, so there is no need to say which one it belongs to. The reply comes back with gif, the GIF it kept or null.",
          "Reescribe una respuesta tuya. id es el uuid de la respuesta, no el public_id. El id basta: ambas tablas sacan sus ids del mismo generador, así que no hace falta decir de cuál es. La respuesta vuelve con gif, el GIF que quedó o null.",
        ],
        body: [
          {
            name: "body",
            type: "string",
            required: true,
            note: join(COMMENT_BODY, [
              "Obrigatório, e pode vir vazio, ou só com espaços e quebras de linha, quando a resposta fica com um GIF, o que já tinha ou um novo: ela passa a ser só o GIF.",
              "Required, and it may be empty, or only spaces and line breaks, when the reply is left with a GIF, the one it had or a new one: it becomes the GIF alone.",
              "Obligatorio, y puede venir vacío, o solo con espacios y saltos de línea, cuando la respuesta se queda con un GIF, el que ya tenía o uno nuevo: pasa a ser solo el GIF.",
            ]),
          },
          {
            name: "contains_spoilers",
            type: "boolean",
            note: [
              "A marca de spoiler do autor. Sem ele, ou com null, a marca fica como está. false tira só a do autor: uma resposta que a moderação marcou continua com contains_spoilers verdadeiro.",
              "The author's spoiler mark. Without it, or with null, the mark stays as it is. false removes only the author's: a reply moderation marked keeps contains_spoilers true.",
              "La marca de spoiler del autor. Sin él, o con null, la marca queda como está. false quita solo la del autor: una respuesta que moderación marcó sigue con contains_spoilers verdadero.",
            ],
          },
          {
            name: "gif",
            type: "object",
            note: join(
              [
                "O GIF da resposta, no formato do POST. Sem ele, o GIF fica como está; null o tira; um GIF o troca. Não é a regra de contains_spoilers, em que null mantém a marca: aqui null quer dizer tirar. Tirar o GIF de uma resposta sem palavras é 400 invalid_request, porque ela ficaria vazia.",
                "The reply's GIF, in the POST's shape. Without it the GIF stays as it is; null removes it; a GIF replaces it. This is not contains_spoilers' rule, where null keeps the mark: here null means remove. Removing the GIF from a reply with no words is 400 invalid_request, since it would be left empty.",
                "El GIF de la respuesta, en el formato del POST. Sin él, el GIF queda como está; null lo quita; un GIF lo cambia. No es la regla de contains_spoilers, en la que null mantiene la marca: aquí null quiere decir quitar. Quitar el GIF de una respuesta sin palabras es 400 invalid_request, porque quedaría vacía.",
              ],
              COMMENT_GIF_SHAPE,
            ),
          },
        ],
      },
      {
        method: "DELETE",
        path: "/api/v1/comments/{id}",
        scope: "comments.write",
        bucket: "write",
        summary: [
          "Remove uma resposta sua, ou uma resposta sob algo seu. id é o uuid da resposta, não o public_id. A resposta perde as palavras e o GIF e fica no lugar como removida, com deleted_at preenchido, como os GET a mostram.",
          "Remove one of your replies, or a reply under something of yours. id is the reply's uuid, not its public_id. The reply loses its words and its GIF and stays in its place as removed, with deleted_at set, as the GETs show it.",
          "Elimina una respuesta tuya, o una respuesta bajo algo tuyo. id es el uuid de la respuesta, no el public_id. La respuesta pierde sus palabras y su GIF y queda en su lugar como eliminada, con deleted_at lleno, como la muestran los GET.",
        ],
      },
    ],
  },
  {
    slug: "likes",
    title: ["Curtidas", "Likes", "Me gusta"],
    blurb: [
      "Curtir é separado de responder de propósito. Não são o mesmo ato: um deixa palavras no nome de alguém e o outro não.",
      "Liking is separate from replying on purpose. They are not the same act: one leaves words under somebody's name and the other does not.",
      "Dar me gusta está separado de responder a propósito. No son el mismo acto: uno deja palabras en el nombre de alguien y el otro no.",
    ],
    endpoints: [
      {
        method: "POST",
        path: "/api/v1/likes",
        scope: "likes.write",
        bucket: "write",
        summary: [
          "Vira a curtida do outro lado e diz qual lado ficou. Não é PUT nem DELETE porque o banco tem uma instrução só que troca e conta na mesma transação; fingir dois verbos exigiria ler o estado antes de escrever o contrário, e dois toques seguidos correriam um contra o outro.",
          "Turns the like over and says which side came up. It is not a PUT and a DELETE because the database has one statement that flips and counts in the same transaction; faking two verbs would mean reading the state before writing the opposite, and two quick taps would race each other.",
          "Da vuelta el me gusta y dice qué lado quedó. No es PUT ni DELETE porque la base tiene una sola instrucción que cambia y cuenta en la misma transacción; fingir dos verbos exigiría leer el estado antes de escribir lo contrario, y dos toques seguidos competirían entre sí.",
        ],
        body: [
          {
            name: "on",
            type: "string",
            required: true,
            note: [
              "review, list, screenshot, diary, content_comment ou profile_comment.",
              "review, list, screenshot, diary, content_comment or profile_comment.",
              "review, list, screenshot, diary, content_comment o profile_comment.",
            ],
          },
          {
            name: "id",
            type: "string",
            required: true,
            note: [
              "O id do que está sendo curtido.",
              "The id of what is being liked.",
              "El id de lo que se está marcando.",
            ],
          },
        ],
        example: `{
  "data": { "on": "review", "id": "...", "liked": true, "like_count": 12 }
}`,
      },
    ],
  },
  {
    slug: "missions",
    title: ["Missões", "Missions", "Misiones"],
    blurb: [
      'As missões diárias de quem chama: três por dia, as mesmas para todo mundo, num dia contado em America/Sao_Paulo (renovam à meia-noite de Brasília). Só o banco marca uma missão como feita, quando a escrita acontece (uma sessão no diário, um jogo na biblioteca, uma nota, um jogo numa lista, uma avaliação de pelo menos 80 caracteres, uma captura ou clipe na Galeria); nenhuma rota aceita "concluí". Refazer a mesma coisa no mesmo dia não conta duas vezes, importações não contam, e escritas por chave de API contam como as do site. A sequência conta os dias com pelo menos uma missão feita; a cada 7 dias seguidos vem uma proteção (até 2), que cobre sozinha um dia perdido. Há também um desafio por semana e um por mês; quem participa e completa recebe sorteios de minério, como os de nível, e as sequências de 7, 30, 100 e 365 dias pagam um sorteio cada.',
      "The caller's daily missions: three a day, the same for everybody, on a day counted in America/Sao_Paulo (they renew at midnight in Brasília). Only the database marks a mission done, when the write happens (a journal session, a game in the library, a rating, a game on a list, a review of at least 80 characters, a shot or clip in the Gallery); no route accepts \"I did it\". Doing the same thing again the same day does not count twice, imports do not count, and writes made with an API key count like the site's. The streak counts the days with at least one mission done; every 7 days in a row bring a protection (up to 2), which covers a missed day on its own. There is also a challenge a week and one a month; whoever joins and completes one earns mineral draws, like the level ones, and streaks of 7, 30, 100 and 365 days pay one draw each.",
      'Las misiones diarias de quien llama: tres por día, las mismas para todos, en un día contado en America/Sao_Paulo (se renuevan a la medianoche de Brasilia). Solo la base marca una misión como hecha, cuando ocurre la escritura (una sesión en el diario, un juego en la biblioteca, una nota, un juego en una lista, una reseña de al menos 80 caracteres, una captura o clip en la Galería); ninguna ruta acepta "la hice". Repetir lo mismo el mismo día no cuenta dos veces, las importaciones no cuentan y las escrituras con una clave de API cuentan como las del sitio. La racha cuenta los días con al menos una misión hecha; cada 7 días seguidos llega una protección (hasta 2), que cubre sola un día perdido. También hay un desafío por semana y uno por mes; quien participa y lo completa recibe sorteos de mineral, como los de nivel, y las rachas de 7, 30, 100 y 365 días pagan un sorteo cada una.',
    ],
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/missions",
        scope: "profile.read",
        bucket: "read",
        summary: [
          "Hoje: day (AAAA-MM-DD em São Paulo), time_zone, resets_at (quando começam as do dia seguinte), daily (slug, position, goal, progress e done de cada uma das três), done e complete (quantas estão feitas e se todas estão), streak (current, best, protections, protections_max e today, se hoje já conta), challenges (os desafios em andamento hoje: slug, period WEEK ou MONTH, kind, genre (num desafio GENRE, o gênero como o catálogo o chama; null nos outros), goal, starts_on, ends_on, reward_draws, joined, progress no período todo, participando ou não, completed e people, quantos participam e completaram, sem dizer quem) e rewards (ready, os sorteios alcançados e ainda não pagos; waiting, por que esperam, se esperam; available_at; e owed, cada prêmio com reward_key, source challenge ou streak, challenge, period, mark, draws e paid). Um slug ou um tipo de desafio que o seu cliente não conhece pode aparecer: missões novas entram no catálogo sem mudar a resposta. Com a Loja, daily traz rerolled (a missão entrou hoje por uma troca e conta só o que foi feito depois dela), streak traz bought (held, max e ready: as proteções compradas guardadas e se uma cobriria hoje) e shop traz reroll (mineral, price, used, reason) e repair (mineral, price, day, restored, until, reason, available_at), com reason null quando dá para comprar agora.",
          "Today: day (YYYY-MM-DD in São Paulo), time_zone, resets_at (when the next day's begin), daily (slug, position, goal, progress and done of each of the three), done and complete (how many are done and whether all are), streak (current, best, protections, protections_max and today, whether today already counts), challenges (those running today: slug, period WEEK or MONTH, kind, genre (on a GENRE challenge, the genre as the catalogue names it; null on the others), goal, starts_on, ends_on, reward_draws, joined, progress over the whole period whether joined or not, completed and people, how many joined and completed, never who) and rewards (ready, the draws reached and not paid yet; waiting, why they wait, if they do; available_at; and owed, each reward with reward_key, source challenge or streak, challenge, period, mark, draws and paid). A slug or a challenge kind your client does not know may appear: new missions join the catalogue without changing the answer. With the shop, daily carries rerolled (the mission came in today through a swap and counts only what was done after it), streak carries bought (held, max and ready: the bought protections held and whether one would cover today) and shop carries reroll (mineral, price, used, reason) and repair (mineral, price, day, restored, until, reason, available_at), with reason null when it can be bought now.",
          "Hoy: day (AAAA-MM-DD en São Paulo), time_zone, resets_at (cuándo empiezan las del día siguiente), daily (slug, position, goal, progress y done de cada una de las tres), done y complete (cuántas están hechas y si lo están todas), streak (current, best, protections, protections_max y today, si hoy ya cuenta), challenges (los desafíos en curso hoy: slug, period WEEK o MONTH, kind, genre (en un desafío GENRE, el género como lo llama el catálogo; null en los demás), goal, starts_on, ends_on, reward_draws, joined, progress en todo el período, participando o no, completed y people, cuántos participan y completaron, sin decir quién) y rewards (ready, los sorteos alcanzados y aún no pagados; waiting, por qué esperan, si esperan; available_at; y owed, cada premio con reward_key, source challenge o streak, challenge, period, mark, draws y paid). Puede aparecer un slug o un tipo de desafío que tu cliente no conoce: las misiones nuevas entran al catálogo sin cambiar la respuesta. Con la Tienda, daily trae rerolled (la misión entró hoy por un cambio y cuenta solo lo que se hizo después), streak trae bought (held, max y ready: las protecciones compradas guardadas y si una cubriría hoy) y shop trae reroll (mineral, price, used, reason) y repair (mineral, price, day, restored, until, reason, available_at), con reason null cuando se puede comprar ahora.",
        ],
        example: `{
  "data": {
    "day": "2026-12-06",
    "time_zone": "America/Sao_Paulo",
    "resets_at": "2026-12-07T03:00:00.000Z",
    "daily": [
      { "slug": "log-session", "position": 1, "goal": 1, "progress": 1, "done": true },
      { "slug": "add-game", "position": 2, "goal": 1, "progress": 0, "done": false },
      { "slug": "add-to-list", "position": 3, "goal": 1, "progress": 0, "done": false }
    ],
    "done": 1,
    "complete": false,
    "streak": { "current": 8, "best": 12, "protections": 1, "protections_max": 2, "today": true },
    "challenges": [
      {
        "slug": "week-2026-11-30", "period": "WEEK", "kind": "COMPLETE_DAYS", "genre": null, "goal": 4,
        "starts_on": "2026-11-30", "ends_on": "2026-12-06", "reward_draws": 1,
        "joined": true, "progress": 4, "completed": true,
        "people": { "joined": 31, "completed": 9 }
      }
    ],
    "rewards": {
      "ready": 1, "waiting": null, "available_at": null,
      "owed": [
        {
          "reward_key": "challenge:week-2026-11-30", "source": "challenge",
          "challenge": "week-2026-11-30", "period": "WEEK", "mark": null, "draws": 1, "paid": 0
        }
      ]
    }
  }
}`,
      },
      {
        method: "GET",
        path: "/api/v1/missions/history",
        scope: "profile.read",
        bucket: "read",
        summary: [
          "Um mês do calendário de missões: month, today e days, só os dias com algo a mostrar, cada um com done (quantas missões do dia foram feitas), complete (todas) e covered (um dia perdido que uma proteção cobriu), com covered_by: earned (ganha), bought (comprada) ou repair (reparo).",
          "A month of the mission calendar: month, today and days, only the days with something to show, each with done (how many of the day's missions were done), complete (all of them) and covered (a missed day a protection covered), with covered_by: earned, bought or repair.",
          "Un mes del calendario de misiones: month, today y days, solo los días con algo que mostrar, cada uno con done (cuántas misiones del día se hicieron), complete (todas) y covered (un día perdido que cubrió una protección), con covered_by: earned (ganada), bought (comprada) o repair (reparación).",
        ],
        query: [
          {
            name: "month",
            type: "string",
            note: [
              "AAAA-MM. O mês corrente em São Paulo quando falta.",
              "YYYY-MM. The current month in São Paulo when absent.",
              "AAAA-MM. El mes en curso en São Paulo cuando falta.",
            ],
          },
        ],
      },
      {
        method: "GET",
        path: "/api/v1/missions/following",
        scope: "profile.read",
        bucket: "read",
        summary: [
          "Quem chama entre as pessoas que segue: day, week (starts_on e ends_on, a semana de São Paulo, de segunda a domingo) e people, em ordem de sequência de missões, depois de missões diárias feitas na semana, depois de username. Cada pessoa vem com place, username, display_name, avatar_url, streak, week_done e you (a linha de quem chama). No máximo 20 linhas, e a de quem chama além delas quando fica abaixo. Não há ranking de todo mundo: só entra quem você segue e pode ver, como as insígnias do perfil (bloqueios dos dois lados, contas suspensas e perfis só para seguidores que você não segue ficam de fora), quem não desligou a sequência em Privacidade e quem tem uma sequência ou missões na semana. Quem chama sempre aparece.",
          "The caller among the people they follow: day, week (starts_on and ends_on, the São Paulo week, Monday to Sunday) and people, ordered by mission streak, then by daily missions done this week, then by username. Each person comes with place, username, display_name, avatar_url, streak, week_done and you (the caller's own row). At most 20 rows, and the caller's own besides when it falls below them. There is no ranking of everybody: only people you follow and may see are in it, as with a profile's badges (blocks either way, suspended accounts and followers-only profiles you do not follow are left out), who have not turned their streak off in Privacy, and who have a streak or missions this week. The caller is always in it.",
          "Quien llama entre las personas que sigue: day, week (starts_on y ends_on, la semana de São Paulo, de lunes a domingo) y people, ordenadas por racha de misiones, luego por misiones diarias hechas en la semana, luego por username. Cada persona trae place, username, display_name, avatar_url, streak, week_done y you (la fila de quien llama). Como máximo 20 filas, y la de quien llama además cuando queda debajo. No hay ranking de todos: solo entran las personas que sigues y puedes ver, como las insignias del perfil (bloqueos en los dos sentidos, cuentas suspendidas y perfiles solo para seguidores que no sigues quedan fuera), que no apagaron la racha en Privacidad y que tienen una racha o misiones en la semana. Quien llama siempre aparece.",
        ],
        example: `{
  "data": {
    "day": "2026-12-06",
    "week": { "starts_on": "2026-11-30", "ends_on": "2026-12-06" },
    "people": [
      {
        "place": 1, "username": "ana", "display_name": "Ana", "avatar_url": null,
        "streak": 12, "week_done": 9, "you": false
      },
      {
        "place": 2, "username": "bruno", "display_name": null, "avatar_url": null,
        "streak": 8, "week_done": 7, "you": true
      }
    ]
  }
}`,
      },
      {
        method: "POST",
        path: "/api/v1/missions/challenges/{slug}",
        scope: "profile.write",
        bucket: "write",
        summary: [
          "Participa de um desafio em andamento hoje. Responde com slug e joined. Participar duas vezes não muda nada; o que você já fez no período conta. Um desafio que não existe é 404, um que não está em andamento é 400.",
          "Joins a challenge running today. Answers with slug and joined. Joining twice changes nothing; what you already did in the period counts. A challenge that does not exist is a 404, one not running today is a 400.",
          "Participa en un desafío en curso hoy. Responde con slug y joined. Participar dos veces no cambia nada; lo que ya hiciste en el período cuenta. Un desafío que no existe es 404, uno que no está en curso es 400.",
        ],
        example: `{
  "data": { "slug": "week-2026-11-30", "joined": true }
}`,
      },
      {
        method: "DELETE",
        path: "/api/v1/missions/challenges/{slug}",
        scope: "profile.write",
        bucket: "write",
        summary: [
          "Sai de um desafio. Um desafio completo fica (400): ele já pagou ou vai pagar. Sair de um de que você não participa não muda nada.",
          "Leaves a challenge. A completed challenge stays (400): it has paid or will. Leaving one you have not joined changes nothing.",
          "Sale de un desafío. Un desafío completado se queda (400): ya pagó o pagará. Salir de uno en el que no participas no cambia nada.",
        ],
      },
      {
        method: "POST",
        path: "/api/v1/missions/rewards",
        scope: "profile.write",
        bucket: "write",
        summary: [
          "Recebe os prêmios alcançados e ainda não pagos: um sorteio de minério por sorteio devido, com as chances dos minérios de nível. Responde com paid, cada sorteio com reward_key, draw e mineral; pedir de novo não paga nada e responde paid vazio. Segue as regras dos minérios: enquanto a conta tem menos de 7 dias (account_too_new, com available_at), o e-mail não foi confirmado (email_unverified) ou a conta está suspensa (account_suspended), é 403 com o motivo em error.reason, e o que foi alcançado espera.",
          "Claims the rewards reached and not paid yet: one mineral draw for each draw owed, at the level minerals' odds. Answers with paid, each draw with reward_key, draw and mineral; asking again pays nothing and answers with an empty paid. It follows the mineral rules: while the account is under 7 days old (account_too_new, with available_at), the email is not confirmed (email_unverified) or the account is suspended (account_suspended), it is a 403 with the rule in error.reason, and what was reached waits.",
          "Recibe los premios alcanzados y aún no pagados: un sorteo de mineral por cada sorteo debido, con las probabilidades de los minerales de nivel. Responde con paid, cada sorteo con reward_key, draw y mineral; pedirlo de nuevo no paga nada y responde paid vacío. Sigue las reglas de los minerales: mientras la cuenta tiene menos de 7 días (account_too_new, con available_at), el correo no está confirmado (email_unverified) o la cuenta está suspendida (account_suspended), es 403 con el motivo en error.reason, y lo alcanzado espera.",
        ],
        example: `{
  "data": {
    "paid": [
      { "reward_key": "challenge:week-2026-11-30", "draw": 1, "mineral": "IRON" }
    ]
  }
}`,
      },
      {
        method: "POST",
        path: "/api/v1/missions/reroll",
        scope: "profile.write",
        bucket: "write",
        summary: [
          "Troca uma das missões de hoje, ainda não feita, por outra do conjunto, só para quem chama: o item mission-reroll da Loja. Uma troca guardada (comprada antes na Loja ou recebida de presente) é gasta primeiro, sem cobrar; sem nenhuma guardada, uma é paga na hora (1 cobre). Uma vez por dia. A nova missão é fixa para a pessoa e o dia, e conta só o que for feito depois da troca; a trocada deixa de contar. Responde 201 com purchase_id, item, replayed, gift_to (null) e used_held (true quando uma guardada foi gasta). Recusas com reason: mission_done, reroll_used, no_other_mission, invalid_position, insufficient_balance (com mineral) e as de confiança (account_too_new com available_at, email_unverified, account_suspended).",
          "Swaps one of today's missions, not done yet, for another from the pool, for the caller alone: the shop's mission-reroll item. A held swap (bought ahead in the shop or received as a gift) is spent first, for nothing; with none held, one is paid on the spot (1 copper). Once a day. The new mission is fixed for the person and the day, and counts only what is done after the swap; the one swapped out stops counting. Answers 201 with purchase_id, item, replayed, gift_to (null) and used_held (true when a held one was spent). Refusals carry reason: mission_done, reroll_used, no_other_mission, invalid_position, insufficient_balance (with mineral) and the trust ones (account_too_new with available_at, email_unverified, account_suspended).",
          "Cambia una de las misiones de hoy, aún no hecha, por otra del conjunto, solo para quien llama: el artículo mission-reroll de la Tienda. Un cambio guardado (comprado antes en la Tienda o recibido de regalo) se gasta primero, sin cobrar; sin ninguno guardado, se paga uno en el momento (1 cobre). Una vez por día. La nueva misión es fija para la persona y el día, y cuenta solo lo que se haga después del cambio; la cambiada deja de contar. Responde 201 con purchase_id, item, replayed, gift_to (null) y used_held (true cuando se gastó uno guardado). Rechazos con reason: mission_done, reroll_used, no_other_mission, invalid_position, insufficient_balance (con mineral) y los de confianza (account_too_new con available_at, email_unverified, account_suspended).",
        ],
        body: [
          {
            name: "position",
            type: "integer",
            required: true,
            note: [
              "O lugar da missão entre as de hoje, a partir de 1 (position em GET /missions).",
              "The mission's place among today's, from 1 (position in GET /missions).",
              "El lugar de la misión entre las de hoy, desde 1 (position en GET /missions).",
            ],
          },
          {
            name: "request_key",
            type: "string",
            note: [
              "Opcional, 8 a 100 letras, dígitos, hífens ou sublinhados (ou o cabeçalho Idempotency-Key). A mesma chave responde com a compra já feita, replayed true, sem cobrar de novo; a mesma chave para outra compra é conflict com reason request_key_reused.",
              "Optional, 8 to 100 letters, digits, hyphens or underscores (or the Idempotency-Key header). The same key answers with the purchase already made, replayed true, and charges nothing again; the same key for another purchase is conflict with reason request_key_reused.",
              "Opcional, 8 a 100 letras, dígitos, guiones o guiones bajos (o la cabecera Idempotency-Key). La misma llave responde con la compra ya hecha, replayed true, sin cobrar de nuevo; la misma llave para otra compra es conflict con reason request_key_reused.",
            ],
          },
        ],
        example: `{ "data": { "purchase_id": "...", "item": "mission-reroll", "replayed": false, "gift_to": null, "used_held": true } }`,
      },
      {
        method: "POST",
        path: "/api/v1/missions/repair",
        scope: "profile.write",
        bucket: "write",
        summary: [
          "Restaura a sequência de missões que quebrou: o item streak-repair da Loja. Um reparo guardado (comprado antes ou recebido de presente) é gasto primeiro, sem cobrar; sem nenhum guardado, um é pago na hora (1 ouro). Responde 201 como POST /missions/reroll, com used_held. Só uma sequência de 3 dias ou mais, quebrada ontem, ou anteontem com ontem feito (até 48 horas depois da quebra), uma vez a cada 30 dias, e numa semana sem outra cobertura comprada. O dia perdido fica coberto e a sequência segue sem crescer. GET /missions diz se há oferta em shop.repair. Recusas com reason: no_break, repair_recent (com available_at), week_covered, insufficient_balance e as de confiança.",
          "Restores a mission streak that broke: the shop's streak-repair item. A held repair (bought ahead or received as a gift) is spent first, for nothing; with none held, one is paid on the spot (1 gold). Answers 201 as POST /missions/reroll does, with used_held. Only a streak of 3 days or more, broken yesterday, or the day before with yesterday done (up to 48 hours after the break), once every 30 days, and in a week with no other bought cover. The missed day is covered and the streak carries on without growing. GET /missions says whether there is an offer in shop.repair. Refusals carry reason: no_break, repair_recent (with available_at), week_covered, insufficient_balance and the trust ones.",
          "Restaura la racha de misiones que se rompió: el artículo streak-repair de la Tienda. Una reparación guardada (comprada antes o recibida de regalo) se gasta primero, sin cobrar; sin ninguna guardada, se paga una en el momento (1 oro). Responde 201 como POST /missions/reroll, con used_held. Solo una racha de 3 días o más, rota ayer, o anteayer con ayer hecho (hasta 48 horas después de la ruptura), una vez cada 30 días, y en una semana sin otra cobertura comprada. El día perdido queda cubierto y la racha sigue sin crecer. GET /missions dice si hay oferta en shop.repair. Rechazos con reason: no_break, repair_recent (con available_at), week_covered, insufficient_balance y los de confianza.",
        ],
        body: [
          {
            name: "request_key",
            type: "string",
            note: [
              "Opcional, 8 a 100 letras, dígitos, hífens ou sublinhados (ou o cabeçalho Idempotency-Key). A mesma chave responde com a compra já feita, replayed true, sem cobrar de novo; a mesma chave para outra compra é conflict com reason request_key_reused.",
              "Optional, 8 to 100 letters, digits, hyphens or underscores (or the Idempotency-Key header). The same key answers with the purchase already made, replayed true, and charges nothing again; the same key for another purchase is conflict with reason request_key_reused.",
              "Opcional, 8 a 100 letras, dígitos, guiones o guiones bajos (o la cabecera Idempotency-Key). La misma llave responde con la compra ya hecha, replayed true, sin cobrar de nuevo; la misma llave para otra compra es conflict con reason request_key_reused.",
            ],
          },
        ],
        example: `{ "data": { "purchase_id": "...", "item": "streak-repair", "replayed": false, "gift_to": null, "used_held": false } }`,
      },
    ],
  },
  {
    slug: "shop",
    title: ["Loja", "Shop", "Tienda"],
    blurb: [
      "A Loja: itens para a sequência de missões, pagos com minérios. O saldo continua calculado (profile_minerals desconta as compras), e só o banco cobra: cada compra confere o saldo do minério do item, trava a conta e pode ser repetida com segurança por request_key. Só compram contas que as regras dos minérios aceitam (e-mail confirmado, 7 dias de conta, sem suspensão). A fase 1 tem três consumíveis: proteção extra (2 cobre; uma comprada guardada por vez, gasta depois das ganhas, no máximo uma cobertura comprada por semana), troca de missão (1 cobre, uma por dia, em POST /missions/reroll) e reparo de sequência (1 ouro, uma vez a cada 30 dias, em POST /missions/repair). A fase 2 traz oito molduras de avatar, cosméticos que ficam com a conta para sempre (uma de cada), podem ser dadas de presente e se usam pelo PATCH /profile com avatar_frame. Nada rende minérios.",
      "The shop: items for the mission streak, paid with minerals. The balance is still derived (profile_minerals subtracts purchases), and only the database charges: each purchase checks the balance of the item's mineral, locks the account and can be retried safely with request_key. Only accounts the mineral rules trust can buy (a confirmed email, a 7-day-old account, not suspended). Phase 1 has three consumables: extra protection (2 copper; one bought held at a time, spent after the earned ones, at most one bought cover a week), mission swap (1 copper, once a day, at POST /missions/reroll) and streak repair (1 gold, once every 30 days, at POST /missions/repair). Phase 2 adds eight avatar frames, cosmetics the account keeps for good (one of each), which can be given as gifts and are worn through PATCH /profile with avatar_frame. Nothing earns minerals.",
      "La Tienda: artículos para la racha de misiones, pagados con minerales. El saldo sigue calculado (profile_minerals descuenta las compras), y solo la base cobra: cada compra revisa el saldo del mineral del artículo, bloquea la cuenta y se puede repetir con seguridad con request_key. Solo compran las cuentas que las reglas de los minerales aceptan (correo confirmado, 7 días de cuenta, sin suspensión). La fase 1 tiene tres consumibles: protección extra (2 cobre; una comprada guardada a la vez, gastada después de las ganadas, como máximo una cobertura comprada por semana), cambio de misión (1 cobre, uno por día, en POST /missions/reroll) y reparación de racha (1 oro, una vez cada 30 días, en POST /missions/repair). La fase 2 trae ocho marcos de avatar, cosméticos que quedan con la cuenta para siempre (uno de cada), se pueden regalar y se usan por PATCH /profile con avatar_frame. Nada da minerales.",
    ],
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/shop",
        scope: "profile.read",
        bucket: "read",
        summary: [
          "O catálogo: items, cada um com slug, mineral, price, hold_max (quantos comprados e não gastos se pode guardar; null para o que é usado na hora), held (quantos quem lê guarda), reason (por que não pode comprar agora; null quando pode), available_at, giftable (true em todo item) e bought_in (shop em todo item: a troca e o reparo comprados na Loja ficam guardados até serem usados em Missões; missions só vinha antes disso); balance, os minérios de quem lê; e featured, o item em destaque na semana de São Paulo (segunda a domingo), o mesmo para todos, com ends_at, quando a semana acaba. Aberto a visitantes, que recebem reason authentication_required em todo item e balance null. Cada item traz também kind (consumable ou frame) e sold_until (até quando uma moldura sazonal é vendida; null para as outras); uma moldura que quem lê já tem vem com held 1 e reason already_owned, e uma cuja venda acabou sai do catálogo. equipped_frame é a moldura que quem lê usa (null para nenhuma) e wearer (username, display_name, avatar_url) é quem lê, para as prévias; os dois vêm null para visitantes.",
          "The catalogue: items, each with slug, mineral, price, hold_max (how many bought and not spent may be held; null for what is used at once), held (how many the reader holds), reason (why the reader cannot buy it now; null when they can), available_at, giftable (true for every item) and bought_in (shop for every item: a swap or a repair bought in the shop is held until it is used in Missions; missions only came before that); balance, the reader's minerals; and featured, the item featured this São Paulo week (Monday to Sunday), the same for everybody, with ends_at, when the week ends. Open to visitors, who get reason authentication_required on every item and a null balance. Each item also carries kind (consumable or frame) and sold_until (until when a seasonal frame is sold; null for the others); a frame the reader already owns comes with held 1 and reason already_owned, and one whose sale has ended leaves the catalogue. equipped_frame is the frame the reader wears (null for none) and wearer (username, display_name, avatar_url) is the reader, for the previews; both are null for visitors.",
          "El catálogo: items, cada uno con slug, mineral, price, hold_max (cuántos comprados y no gastados se pueden guardar; null para lo que se usa en el momento), held (cuántos guarda quien lee), reason (por qué no puede comprarlo ahora; null cuando puede), available_at, giftable (true en todo artículo) y bought_in (shop en todo artículo: el cambio y la reparación comprados en la Tienda quedan guardados hasta usarse en Misiones; missions solo venía antes de eso); balance, los minerales de quien lee; y featured, el artículo destacado de la semana de São Paulo (lunes a domingo), el mismo para todos, con ends_at, cuando termina la semana. Abierto a visitantes, que reciben reason authentication_required en todo artículo y balance null. Cada artículo trae también kind (consumable o frame) y sold_until (hasta cuándo se vende un marco de temporada; null para los demás); un marco que quien lee ya tiene viene con held 1 y reason already_owned, y uno cuya venta terminó sale del catálogo. equipped_frame es el marco que usa quien lee (null para ninguno) y wearer (username, display_name, avatar_url) es quien lee, para las vistas previas; los dos vienen null para visitantes.",
        ],
        example: `{
  "data": {
    "items": [
      {
        "slug": "streak-protection", "mineral": "COPPER", "price": 2, "hold_max": 1, "held": 0,
        "reason": null, "available_at": null, "giftable": true, "bought_in": "shop",
        "kind": "consumable", "sold_until": null
      },
      {
        "slug": "streak-repair", "mineral": "GOLD", "price": 1, "hold_max": 2, "held": 1,
        "reason": null, "available_at": null, "giftable": true, "bought_in": "shop",
        "kind": "consumable", "sold_until": null
      },
      {
        "slug": "frame-goty-2026", "mineral": "GOLD", "price": 3, "hold_max": 1, "held": 1,
        "reason": "already_owned", "available_at": null, "giftable": true, "bought_in": "shop",
        "kind": "frame", "sold_until": "2026-12-16T03:00:00.000Z"
      }
    ],
    "balance": [{ "mineral": "COPPER", "amount": 5, "weight": 45, "rank": 1 }],
    "featured": { "item": "streak-protection", "ends_at": "2026-12-07T03:00:00.000Z" },
    "equipped_frame": "frame-goty-2026",
    "wearer": { "username": "ana", "display_name": "Ana", "avatar_url": null }
  }
}`,
      },
      {
        method: "GET",
        path: "/api/v1/shop/inventory",
        scope: "profile.read",
        bucket: "read",
        summary: [
          "O inventário de quem chama, uma página por vez: entries, cada coisa da Loja, com id, item, category (protections, repairs, rerolls ou cosmetics), state (available, guardada; used, gasta; gift_sent, dada a alguém), source (bought ou gift, recebida de presente), acquired_at, person (quem deu ou quem recebeu um presente; null fora disso), used_on (o dia de missão em que agiu: o dia coberto, reparado ou trocado), paid (mineral e price; null para um presente recebido), restored (num reparo, o tamanho da sequência) e reroll (from e to, as missões trocadas). Também summary (as proteções guardadas contra os tetos: earned e bought, cada uma com held e max, e reroll_used_today) e counts (quantas coisas há em cada categoria e estado, sem filtro). next_cursor leva à próxima página; null na última. Uma moldura fica em cosmetics, available para sempre (ter uma nunca se gasta); equipped_frame e wearer são como em GET /shop.",
          "The caller's inventory, one page at a time: entries, each thing from the shop, with id, item, category (protections, repairs, rerolls or cosmetics), state (available, held; used, spent; gift_sent, given to somebody), source (bought, or gift for one received), acquired_at, person (who gave or who received a gift; null otherwise), used_on (the mission day it acted on: the day covered, repaired or swapped), paid (mineral and price; null for a gift received), restored (for a repair, how long the streak was) and reroll (from and to, the missions swapped). Also summary (the protections held against their ceilings: earned and bought, each with held and max, and reroll_used_today) and counts (how many things fall under each category and state, unfiltered). next_cursor leads to the next page; null on the last. A frame sits under cosmetics, available for good (owning one is never spent); equipped_frame and wearer are as in GET /shop.",
          "El inventario de quien llama, una página a la vez: entries, cada cosa de la Tienda, con id, item, category (protections, repairs, rerolls o cosmetics), state (available, guardada; used, gastada; gift_sent, dada a alguien), source (bought, o gift para una recibida de regalo), acquired_at, person (quien regaló o quien recibió un regalo; null fuera de eso), used_on (el día de misión en que actuó: el día cubierto, reparado o cambiado), paid (mineral y price; null para un regalo recibido), restored (en una reparación, cuánto medía la racha) y reroll (from y to, las misiones cambiadas). También summary (las protecciones guardadas frente a sus topes: earned y bought, cada una con held y max, y reroll_used_today) y counts (cuántas cosas hay en cada categoría y estado, sin filtro). next_cursor lleva a la página siguiente; null en la última. Un marco queda en cosmetics, available para siempre (tener uno nunca se gasta); equipped_frame y wearer son como en GET /shop.",
        ],
        query: [
          {
            name: "category",
            type: "string",
            note: [
              "all (padrão), protections, repairs, rerolls ou cosmetics (as molduras).",
              "all (default), protections, repairs, rerolls or cosmetics (the frames).",
              "all (por defecto), protections, repairs, rerolls o cosmetics (los marcos).",
            ],
          },
          {
            name: "state",
            type: "string",
            note: [
              "all (padrão), available, used, gift_received (proteções recebidas de presente, guardadas ou gastas) ou gift_sent.",
              "all (default), available, used, gift_received (protections received as gifts, held or spent) or gift_sent.",
              "all (por defecto), available, used, gift_received (protecciones recibidas de regalo, guardadas o gastadas) o gift_sent.",
            ],
          },
          {
            name: "sort",
            type: "string",
            note: [
              "recent (padrão, a mais recente primeiro) ou name (pelo nome do item na língua de lang, depois a mais recente).",
              "recent (default, newest first) or name (by the item's name in lang, then newest).",
              "recent (por defecto, la más reciente primero) o name (por el nombre del artículo en lang, después la más reciente).",
            ],
          },
          {
            name: "q",
            type: "string",
            note: [
              "Busca, até 40 caracteres: o nome de um item ou de uma missão trocada, na língua de lang, ou o nome de usuário de quem deu ou recebeu um presente.",
              "A search, up to 40 characters: an item's name or a swapped mission's, in lang, or the username of who gave or received a gift.",
              "Búsqueda, hasta 40 caracteres: el nombre de un artículo o de una misión cambiada, en lang, o el nombre de usuario de quien dio o recibió un regalo.",
            ],
          },
          {
            name: "lang",
            type: "string",
            note: [
              "pt-BR, en (padrão) ou es: a língua dos nomes para sort=name e q.",
              "pt-BR, en (default) or es: the language of names for sort=name and q.",
              "pt-BR, en (por defecto) o es: el idioma de los nombres para sort=name y q.",
            ],
          },
          {
            name: "cursor",
            type: "string",
            note: [
              "O next_cursor da página anterior, com os mesmos filtros.",
              "The previous page's next_cursor, with the same filters.",
              "El next_cursor de la página anterior, con los mismos filtros.",
            ],
          },
          {
            name: "limit",
            type: "integer",
            note: [
              "1 a 50; padrão 20.",
              "1 to 50; default 20.",
              "1 a 50; por defecto 20.",
            ],
          },
        ],
        example: `{
  "data": {
    "summary": {
      "protections": { "earned": { "held": 2, "max": 2 }, "bought": { "held": 1, "max": 1 } },
      "reroll_used_today": false
    },
    "counts": {
      "all": 3, "protections": 2, "repairs": 0, "rerolls": 1, "cosmetics": 0,
      "available": 1, "used": 1, "gift_received": 0, "gift_sent": 1
    },
    "entries": [
      {
        "id": "...", "item": "streak-protection", "category": "protections", "state": "available",
        "source": "bought", "acquired_at": "2026-12-06T18:20:00.000Z", "person": null, "used_on": null,
        "paid": { "mineral": "COPPER", "price": 2 }, "restored": null, "reroll": null
      }
    ],
    "equipped_frame": null,
    "wearer": { "username": "ana", "display_name": "Ana", "avatar_url": null }
  },
  "next_cursor": null
}`,
      },
      {
        method: "POST",
        path: "/api/v1/shop/purchases",
        scope: "profile.write",
        bucket: "write",
        summary: [
          "Compra qualquer item da Loja para quem chama ou de presente, e responde 201 com purchase_id, item, replayed e gift_to. O presente vai para alguém que segue quem chama de volta, sob as regras de envio de minérios (bloqueio dos dois lados, conta suspensa, perfil privado), até 3 a cada 24 horas, e chega como o aviso shop_gift. Recusas com reason: hold_limit, recipient_hold_limit, insufficient_balance (com mineral), not_mutual, blocked, recipient_unavailable, cannot_gift_self, gift_limit (429 com retry_after), request_key_reused e as de confiança (account_too_new com available_at, email_unverified, account_suspended). Uma moldura também se compra aqui, para si ou de presente, sob as mesmas regras; ela fica com a conta para sempre e é recusada com already_owned (quem chama já tem), recipient_owns (quem recebe já tem) e sale_ended (com sold_until, para uma sazonal que saiu da Loja).",
          "Buys any shop item for the caller or as a gift, and answers 201 with purchase_id, item, replayed and gift_to. A gift goes to somebody who follows the caller back, under the mineral sending rules (blocks either way, a suspended account, a private profile), up to 3 every 24 hours, and arrives as the shop_gift notice. Refusals carry reason: hold_limit, recipient_hold_limit, insufficient_balance (with mineral), not_mutual, blocked, recipient_unavailable, cannot_gift_self, gift_limit (429 with retry_after), request_key_reused and the trust ones (account_too_new with available_at, email_unverified, account_suspended). A frame is bought here too, for oneself or as a gift, under the same rules; the account keeps it for good, and it is refused with already_owned (the caller has it), recipient_owns (the recipient has it) and sale_ended (with sold_until, for a seasonal one that left the shop).",
          "Compra cualquier artículo de la Tienda para quien llama o de regalo, y responde 201 con purchase_id, item, replayed y gift_to. El regalo va a alguien que sigue de vuelta a quien llama, bajo las reglas de envío de minerales (bloqueo en los dos sentidos, cuenta suspendida, perfil privado), hasta 3 cada 24 horas, y llega como el aviso shop_gift. Rechazos con reason: hold_limit, recipient_hold_limit, insufficient_balance (con mineral), not_mutual, blocked, recipient_unavailable, cannot_gift_self, gift_limit (429 con retry_after), request_key_reused y los de confianza (account_too_new con available_at, email_unverified, account_suspended). Un marco también se compra aquí, para uno mismo o de regalo, con las mismas reglas; queda con la cuenta para siempre y se rechaza con already_owned (quien llama ya lo tiene), recipient_owns (quien recibe ya lo tiene) y sale_ended (con sold_until, para uno de temporada que salió de la Tienda).",
        ],
        body: [
          {
            name: "item",
            type: "string",
            required: true,
            note: [
              "Qualquer item do catálogo: streak-protection, mission-reroll, streak-repair ou uma moldura (frame-copper, frame-neon...). Uma troca ou um reparo comprado aqui fica guardado (até 5 trocas e 2 reparos, com hold_limit ou recipient_hold_limit no teto) e é gasto por POST /missions/reroll e /missions/repair.",
              "Any item in the catalogue: streak-protection, mission-reroll, streak-repair or a frame (frame-copper, frame-neon...). A swap or a repair bought here is held (up to 5 swaps and 2 repairs, with hold_limit or recipient_hold_limit at the ceiling) and spent by POST /missions/reroll and /missions/repair.",
              "Cualquier artículo del catálogo: streak-protection, mission-reroll, streak-repair o un marco (frame-copper, frame-neon...). Un cambio o una reparación comprados aquí quedan guardados (hasta 5 cambios y 2 reparaciones, con hold_limit o recipient_hold_limit en el tope) y se gastan con POST /missions/reroll y /missions/repair.",
            ],
          },
          {
            name: "quantity",
            type: "integer",
            note: ["Opcional; só 1.", "Optional; only 1.", "Opcional; solo 1."],
          },
          {
            name: "gift_to",
            type: "string",
            note: [
              "Opcional: o nome de usuário de quem recebe o presente.",
              "Optional: the username of whoever receives the gift.",
              "Opcional: el nombre de usuario de quien recibe el regalo.",
            ],
          },
          {
            name: "request_key",
            type: "string",
            note: [
              "Opcional, 8 a 100 letras, dígitos, hífens ou sublinhados (ou o cabeçalho Idempotency-Key). A mesma chave responde com a compra já feita, replayed true, sem cobrar de novo; a mesma chave para outra compra é conflict com reason request_key_reused.",
              "Optional, 8 to 100 letters, digits, hyphens or underscores (or the Idempotency-Key header). The same key answers with the purchase already made, replayed true, and charges nothing again; the same key for another purchase is conflict with reason request_key_reused.",
              "Opcional, 8 a 100 letras, dígitos, guiones o guiones bajos (o la cabecera Idempotency-Key). La misma llave responde con la compra ya hecha, replayed true, sin cobrar de nuevo; la misma llave para otra compra es conflict con reason request_key_reused.",
            ],
          },
        ],
        example: `{ "data": { "purchase_id": "...", "item": "streak-protection", "replayed": false, "gift_to": "ana" } }`,
      },
    ],
  },
  {
    slug: "contact",
    title: ["Contato", "Contact", "Contacto"],
    blurb: [
      "Uma mensagem para a equipe, da página de contato. É a única escrita da API que não pede conta: quem não entrou também envia. Por isso é o formulário do site e nada mais: uma chave recebe 403 forbidden, e um navegador que diz vir de outro site também.",
      "A message to the team, from the contact page. It is the only write in the API that needs no account: somebody who is not signed in can send one too. That is why it is the site's form and nothing else: a key gets 403 forbidden, and so does a browser that says it came from another site.",
      "Un mensaje para el equipo, desde la página de contacto. Es la única escritura de la API que no pide cuenta: quien no inició sesión también puede enviarlo. Por eso es el formulario del sitio y nada más: una llave recibe 403 forbidden, y un navegador que dice venir de otro sitio también.",
    ],
    endpoints: [
      {
        method: "POST",
        path: "/api/v1/contact",
        scope: null,
        bucket: "write",
        summary: [
          `Guarda a mensagem e a envia por e-mail à equipe, com o endereço de quem escreveu como resposta, e responde 201 com o id. Com sessão, o remetente é a conta; sem sessão, o endereço de onde a mensagem chega. Cada remetente envia até 3 mensagens em 10 minutos e 10 em 24 horas, e quem não entrou, somado, até 30 por hora; além disso, 429 rate_limited com retry_after em segundos. Quando o limite alcançado é o de todos que não entraram, e não o do remetente, a recusa traz também reason busy. Um campo recusado responde 400 invalid_request com reason fields_invalid e field, o nome do campo. Um corpo que se declara maior que ${CONTACT_BODY_MAX_BYTES / 1024} KiB responde 400 invalid_request com reason too_large, sem ser lido. Uma chave recebe 403 forbidden.`,
          `Stores the message and emails it to the team, with the writer's address as the reply-to, and answers 201 with its id. Signed in, the sender is the account; signed out, the address the message comes from. Each sender may send 3 messages in 10 minutes and 10 in 24 hours, and everybody signed out, together, 30 an hour; past that, 429 rate_limited with retry_after in seconds. When the limit reached is the one for everybody signed out, not the sender's own, the refusal also carries reason busy. A refused field answers 400 invalid_request with reason fields_invalid and field, the field's name. A body that declares more than ${CONTACT_BODY_MAX_BYTES / 1024} KiB answers 400 invalid_request with reason too_large, unread. A key gets 403 forbidden.`,
          `Guarda el mensaje y lo envía por correo al equipo, con la dirección de quien escribió como respuesta, y responde 201 con el id. Con sesión, el remitente es la cuenta; sin sesión, la dirección desde la que llega el mensaje. Cada remitente envía hasta 3 mensajes en 10 minutos y 10 en 24 horas, y todos los que no iniciaron sesión, sumados, hasta 30 por hora; más allá, 429 rate_limited con retry_after en segundos. Cuando el límite alcanzado es el de todos los que no iniciaron sesión, y no el del remitente, el rechazo trae también reason busy. Un campo rechazado responde 400 invalid_request con reason fields_invalid y field, el nombre del campo. Un cuerpo que declara más de ${CONTACT_BODY_MAX_BYTES / 1024} KiB responde 400 invalid_request con reason too_large, sin leerse. Una llave recibe 403 forbidden.`,
        ],
        body: [
          {
            name: "subject",
            type: "string",
            required: true,
            note: [
              "support, bug, suggestion, account, press ou other.",
              "support, bug, suggestion, account, press or other.",
              "support, bug, suggestion, account, press u other.",
            ],
          },
          {
            name: "name",
            type: "string",
            note: [
              `Como chamar quem escreveu. Até ${CONTACT_NAME_MAX} caracteres, em uma linha.`,
              `What to call the writer. Up to ${CONTACT_NAME_MAX} characters, on one line.`,
              `Cómo llamar a quien escribió. Hasta ${CONTACT_NAME_MAX} caracteres, en una línea.`,
            ],
          },
          {
            name: "email",
            type: "string",
            required: true,
            note: [
              `Para onde a resposta vai. Um endereço de e-mail de até ${CONTACT_EMAIL_MAX} caracteres, com um ponto no domínio.`,
              `Where the answer goes. An email address of up to ${CONTACT_EMAIL_MAX} characters, with a dot in the domain.`,
              `Adónde va la respuesta. Una dirección de correo de hasta ${CONTACT_EMAIL_MAX} caracteres, con un punto en el dominio.`,
            ],
          },
          {
            name: "message",
            type: "string",
            required: true,
            note: [
              `De ${CONTACT_MESSAGE_MIN} a ${CONTACT_MESSAGE_MAX} caracteres, sem contar os espaços e quebras de linha nas pontas. As quebras de linha no meio ficam.`,
              `${CONTACT_MESSAGE_MIN} to ${CONTACT_MESSAGE_MAX} characters, not counting the spaces and line breaks at either end. Line breaks in between are kept.`,
              `De ${CONTACT_MESSAGE_MIN} a ${CONTACT_MESSAGE_MAX} caracteres, sin contar los espacios y saltos de línea en los extremos. Los saltos de línea en medio se mantienen.`,
            ],
          },
        ],
        example: `{ "data": { "id": "..." } }`,
      },
    ],
  },
];

export const ERROR_CODES: { code: string; status: number; note: Text }[] = [
  {
    code: "unauthorized",
    status: 401,
    note: [
      "A requisição não trouxe identidade nenhuma: nem chave, nem sessão desta origem.",
      "The request carried no identity: no key, and no session from this origin.",
      "La petición no trajo identidad alguna: ni llave, ni sesión de este origen.",
    ],
  },
  {
    code: "forbidden",
    status: 403,
    note: [
      "A identidade está certa e a regra recusou mesmo assim: um bloqueio, uma conta privada, um espaço de comentários fechado. Quando a recusa é uma dessas, a mensagem diz qual.",
      "The identity is fine and a rule refused anyway: a block, a private account, a closed comment section. When the refusal is one of those, the message says which.",
      "La identidad es correcta y una regla lo rechazó igual: un bloqueo, una cuenta privada, un espacio de comentarios cerrado. Cuando el rechazo es uno de esos, el mensaje dice cuál.",
    ],
  },
  {
    code: "invalid_key",
    status: 401,
    note: [
      "Desconhecida, revogada ou expirada. As três não são distinguidas.",
      "Unknown, revoked or expired. The three are not told apart.",
      "Desconocida, revocada o expirada. Las tres no se distinguen.",
    ],
  },
  {
    code: "insufficient_scope",
    status: 403,
    note: [
      "A chave não tem o escopo, que vem nomeado no corpo.",
      "The key does not hold the scope, which is named in the body.",
      "La llave no tiene el permiso, que viene nombrado en el cuerpo.",
    ],
  },
  {
    code: "not_found",
    status: 404,
    note: [
      "Não existe, ou não é algo que o dono possa ver.",
      "No such resource, or none the owner can see.",
      "No existe, o no es algo que el dueño pueda ver.",
    ],
  },
  {
    code: "invalid_request",
    status: 400,
    note: [
      "Falta um campo ou ele não é aceito. A mensagem diz qual.",
      "A field is missing or not allowed. The message says which.",
      "Falta un campo o no se acepta. El mensaje dice cuál.",
    ],
  },
  {
    code: "conflict",
    status: 409,
    note: ["Isso já existe.", "That already exists.", "Eso ya existe."],
  },
  {
    code: "rate_limited",
    status: 429,
    note: [
      "Traz retry_after em segundos.",
      "Carries retry_after in seconds.",
      "Trae retry_after en segundos.",
    ],
  },
  {
    code: "internal",
    status: 500,
    note: [
      "Algo falhou aqui. Nada sobre o schema é dito.",
      "Something failed here. Nothing about the schema is said.",
      "Algo falló aquí. No se dice nada sobre el esquema.",
    ],
  },
];

export const BUCKETS: { name: string; ceiling: number; note: Text }[] = [
  {
    name: "read",
    ceiling: RATE_CEILINGS.read,
    note: [
      "Toda leitura fora do catálogo.",
      "Every read outside the catalog.",
      "Toda lectura fuera del catálogo.",
    ],
  },
  {
    name: "write",
    ceiling: RATE_CEILINGS.write,
    note: [
      "Toda criação, alteração e remoção.",
      "Every create, change and removal.",
      "Toda creación, cambio y eliminación.",
    ],
  },
  {
    name: "catalog",
    ceiling: RATE_CEILINGS.catalog,
    note: [
      "Consultas ao catálogo, contadas à parte porque custam ao catálogo e não ao banco.",
      "Catalog lookups, counted apart because they cost the catalog rather than the database.",
      "Consultas al catálogo, contadas aparte porque cuestan al catálogo y no a la base.",
    ],
  },
];

export const DOCS_GUIDES = [
  "authentication",
  "scopes",
  "limits",
  "errors",
  "pagination",
  "versioning",
];

/**
 * Every path under /developers that exists, one segment or two.
 *
 * The proxy answers an unknown one, because a page that calls notFound() after
 * the layout has begun streaming renders a 404 body with a 200 status. A unit
 * test holds this against the files on disk, so a page can be added without
 * being reachable only by remembering to add it here too.
 */
export const DOCS_SECTIONS = new Set([
  ...DOCS_GUIDES,
  "resources",
  ...RESOURCES.map((resource) => "resources/" + resource.slug),
]);
