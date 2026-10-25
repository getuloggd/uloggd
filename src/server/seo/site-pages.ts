import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * The words of the site's own pages, said once for both places that say
 * them: the page's metadata (its title and description) and its share card
 * (the same title and description, under the eyebrow of the footer group the
 * page sits in). They were written in each page's `generateMetadata`, and a
 * card drawn from a copy is a card that drifts from its page.
 */
export const SITE_PAGES = [
  "about",
  "branding",
  "contact",
  "safety",
  "verification",
  "qirvox",
  "developers",
  "search",
] as const;

export type SitePage = (typeof SITE_PAGES)[number];

export type SitePageWords = {
  /** The footer group the page is under, or what it is. */
  eyebrow: string;
  title: string;
  description: string;
};

export function sitePageWords(page: SitePage, lang: UiLang): SitePageWords {
  const company = tri(lang, "Empresa", "Company", "Empresa");
  const product = tri(lang, "Produto", "Product", "Producto");
  const resources = tri(lang, "Recursos", "Resources", "Recursos");
  switch (page) {
    case "about":
      return {
        eyebrow: company,
        title: tri(lang, "Sobre nós", "About us", "Sobre nosotros"),
        description: tri(
          lang,
          "A história do uloggd: de um Backloggd com tierlist feito entre amigos a um lugar pra registrar sua vida com jogos.",
          "The story of uloggd: from a Backloggd with tier lists built among friends to a place to log your life with games.",
          "La historia de uloggd: de un Backloggd con tier lists hecho entre amigos a un lugar para registrar tu vida con los juegos.",
        ),
      };
    case "branding":
      return {
        eyebrow: company,
        title: tri(lang, "Marca", "Branding", "Marca"),
        description: tri(
          lang,
          "O logo, as cores, a tipografia e as regras para usar a marca do uloggd.",
          "uloggd's logo, colours, typography and the rules for using the brand.",
          "El logo, los colores, la tipografía y las reglas para usar la marca de uloggd.",
        ),
      };
    case "contact":
      return {
        eyebrow: company,
        title: tri(lang, "Contato", "Contact", "Contacto"),
        description: tri(
          lang,
          "Fale com a equipe do uloggd: suporte, um problema, uma sugestão, sua conta ou imprensa e parcerias.",
          "Talk to the uloggd team: support, a problem, a suggestion, your account, or press and partnerships.",
          "Habla con el equipo de uloggd: soporte, un problema, una sugerencia, tu cuenta, o prensa y alianzas.",
        ),
      };
    case "safety":
      return {
        eyebrow: resources,
        title: tri(lang, "Segurança", "Safety", "Seguridad"),
        description: tri(
          lang,
          "Como o uloggd protege sua conta, o que você controla sobre quem vê o quê, e como denunciar um problema.",
          "How uloggd protects your account, what you control about who sees what, and how to report a problem.",
          "Cómo uloggd protege tu cuenta, qué controlas sobre quién ve qué, y cómo denunciar un problema.",
        ),
      };
    case "verification":
      return {
        eyebrow: product,
        title: tri(
          lang,
          "Sobre o selo de verificado",
          "About the verification badge",
          "Sobre la insignia de verificación",
        ),
        description: tri(
          lang,
          "Entenda o que o selo de verificado do uloggd confirma, como funciona a análise e como solicitar a verificação de uma conta.",
          "Learn what the uloggd verification badge confirms, how review works, and how to request account verification.",
          "Entiende qué confirma la insignia de uloggd, cómo funciona la revisión y cómo solicitar la verificación de una cuenta.",
        ),
      };
    case "qirvox":
      return {
        eyebrow: product,
        title: "Qirvox",
        description: tri(
          lang,
          "A engine de busca do uloggd, feita do zero em Rust: entende erros de digitação, siglas, números romanos e títulos pela metade.",
          "uloggd's search engine, built from scratch in Rust: it understands typos, acronyms, roman numerals and half-typed titles.",
          "El buscador de uloggd, hecho desde cero en Rust: entiende errores de escritura, siglas, números romanos y títulos a medias.",
        ),
      };
    case "developers":
      return {
        eyebrow: resources,
        title: tri(lang, "Desenvolvedores", "Developers", "Desarrolladores"),
        description: tri(
          lang,
          "A API pública do uloggd e o Arcade: leia e escreva bibliotecas, avaliações, listas e o catálogo, ou publique um jogo de navegador que você hospeda.",
          "uloggd's public API and Arcade: read and write libraries, reviews, lists and the catalogue, or publish a browser game you host.",
          "La API pública de uloggd y Arcade: lee y escribe bibliotecas, reseñas, listas y el catálogo, o publica un juego de navegador que alojas tú.",
        ),
      };
    case "search":
      return {
        eyebrow: tri(lang, "Busca", "Search", "Búsqueda"),
        title: tri(lang, "Buscar jogos", "Search games", "Buscar juegos"),
        description: tri(
          lang,
          "Encontre jogos, listas, tier lists, premiações, pessoas e empresas no uloggd.",
          "Find games, lists, tier lists, awards, people, and companies on uloggd.",
          "Encuentra juegos, listas, tier lists, premios, personas y empresas en uloggd.",
        ),
      };
  }
}

/** The legal documents' eyebrow: the footer group they are listed under. */
export function legalEyebrow(lang: UiLang) {
  return tri(lang, "Políticas", "Policies", "Políticas");
}

/** The developer documentation's eyebrow, before its section. */
export function docsEyebrow(lang: UiLang) {
  return tri(lang, "Documentação", "Documentation", "Documentación");
}

/**
 * The address of a documentation page's card. The documentation is one
 * optional catch-all route, and Next refuses a metadata image under a
 * catch-all ("Catch-all must be the last part of the URL"), so its cards
 * answer at `developers/docs/card/<page>`, the page's slug joined by `~`
 * (`index` for the documentation's home), and each page names its own.
 */
export function docsCardPath(
  lang: UiLang,
  slug: string[] | undefined,
): `/${string}` {
  return `/${lang}/developers/docs/card/${docsCardKey(slug)}/opengraph-image`;
}

export function docsCardKey(slug: string[] | undefined) {
  return slug?.length ? slug.join("~") : "index";
}

/** The slug a card key names, or null for a key no page could have. */
export function docsCardSlug(key: string): string[] | null {
  if (key === "index") return [];
  if (!/^[a-z0-9-]+(?:~[a-z0-9-]+)*$/.test(key)) return null;
  return key.split("~");
}
