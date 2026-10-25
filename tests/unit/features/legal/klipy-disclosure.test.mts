import assert from "node:assert/strict";
import test from "node:test";
import {
  getLegalContent,
  legalLocales,
  type LegalDocument,
} from "@/features/legal/legal-content";

/**
 * Comment GIFs come from KLIPY, straight from the reader's browser: KLIPY's
 * rules forbid routing its API or its media through our servers. So the
 * picker's searches and every GIF a comment shows reach KLIPY with the
 * reader's IP address, signed in or not, and the privacy and cookie
 * policies say so in every language they are written in.
 */

// The documents name the site's contact address, which the site config
// reads from the environment the server runs in.
process.env.NEXT_PUBLIC_SITE_URL ??= "https://uloggd.com";

function paragraphs(lang: string, document: LegalDocument) {
  return getLegalContent(lang, document).sections.flatMap((section) => [
    ...section.paragraphs,
    ...(section.bullets ?? []),
  ]);
}

/** The one paragraph of a document that is about KLIPY. */
function klipy(lang: string, document: LegalDocument) {
  const found = paragraphs(lang, document).filter((text) =>
    text.includes("KLIPY"),
  );
  assert.equal(found.length, 1, `${document} ${lang}: ${found.length}`);
  return found[0];
}

const WORDS = {
  "pt-BR": {
    ip: /endereço IP/,
    search: /termos que você pesquisa/,
    visitors: /inclusive para quem não entrou na conta/,
    identifier: /identificador|pseudônimo/,
    share: /compartilhado/,
    noCookies: /não gravam cookies/,
  },
  en: {
    ip: /IP address/,
    search: /terms you search for/,
    visitors: /including for people who are not signed in/,
    identifier: /identifier|pseudonym/,
    share: /shared/,
    noCookies: /do not currently set cookies/,
  },
} as const;

test("the policies exist in the languages the KLIPY paragraphs are written in", () => {
  assert.deepEqual([...legalLocales].sort(), Object.keys(WORDS).sort());
});

test("the privacy policy names KLIPY and what reaches it", () => {
  for (const lang of legalLocales) {
    const words = WORDS[lang as keyof typeof WORDS];
    const text = klipy(lang, "privacy");
    // Searching sends the IP and the terms, sharing a pick sends the term
    // that led to it, and showing a GIF sends the IP of whoever reads it.
    assert.match(text, words.ip, lang);
    assert.match(text, words.search, lang);
    assert.match(text, words.share, lang);
    assert.match(text, words.visitors, lang);
    // No identifier for the reader: a hash of the profile uuid, which is
    // public in every comment row, could be matched back to the account,
    // so the client sends KLIPY no customer_id at all (pinned in
    // tests/unit/integrations/klipy/klipy-client.test.mts), and the text
    // must not promise a pseudonymous one in its place.
    assert.doesNotMatch(text, words.identifier, lang);
  }
});

test("the cookie policy says KLIPY's connections set no cookies today", () => {
  // Checked on 2026-10-25: neither static.klipy.com (webp, mp4, jpg) nor
  // api.klipy.com answered with a Set-Cookie header. A cookie appearing
  // there is a change to this text and to the consent banner's categories.
  for (const lang of legalLocales) {
    const words = WORDS[lang as keyof typeof WORDS];
    const text = klipy(lang, "cookies");
    assert.match(text, words.noCookies, lang);
    assert.match(text, words.ip, lang);
  }
});

test("each policy has the same shape in both languages", () => {
  // A paragraph added in one language and not the other leaves a reader
  // with a policy that says less than the one they agreed to.
  for (const document of ["privacy", "cookies"] as const) {
    const [pt, en] = legalLocales.map((lang) =>
      getLegalContent(lang, document).sections.map((section) => [
        section.paragraphs.length,
        section.bullets?.length ?? 0,
      ]),
    );
    assert.deepEqual(pt, en, document);
  }
});
