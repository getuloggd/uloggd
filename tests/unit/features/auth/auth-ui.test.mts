import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { buttonClass } from "@/components/ui/button.ts";
import { eyebrowClass } from "@/components/ui/eyebrow.ts";
import { fieldClass, fieldLabelClass } from "@/components/ui/field.ts";
import { statusPillClass } from "@/components/ui/status-pill.ts";
import {
  accessCardClass,
  authAffixedFieldClass,
  authCardClass,
  authFieldClass,
  authLabelClass,
  authSubmitClass,
} from "@/features/auth/components/auth-ui.ts";
import {
  AuthStepSkeleton,
  OnboardingSteps,
} from "@/features/auth/components/auth-step-frame.tsx";

/**
 * Sign-up on the sign-in page's look (2026-10-16). The login page was a
 * bordered card with 44px fields and a 14px submit; the steps after it
 * (the username, the birth date) and the new password page wore the legacy
 * access sheet, with no card, a 2rem title, 8px fields and a 12px button,
 * so every new account changed look a minute after it was made.
 */

const ROOT = process.cwd();
const read = (file: string) => readFile(path.join(ROOT, file), "utf8");
const COMPONENTS = "src/features/auth/components";
const STEPS = ["username-panel", "birth-date-panel", "reset-password-panel"];

test("the sign-in strings are the shared primitives", () => {
  assert.equal(authLabelClass, fieldLabelClass);
  // The field at its form size; the weight goes back to normal because a
  // field inherits its label's semibold. Under a finger its type is 16px,
  // the size under which iPhone Safari zooms into a field it focuses.
  assert.equal(
    authFieldClass,
    fieldClass({
      size: "lg",
      className: "font-normal pointer-coarse:text-16",
    }),
  );
  assert.match(authFieldClass, /\bmin-h-11\b/);
  assert.match(authFieldClass, /\bfont-normal\b/);
  assert.match(authFieldClass, /(?:^| )pointer-coarse:text-16(?: |$)/);
  assert.match(authAffixedFieldClass, /(?:^| )pointer-coarse:text-16(?: |$)/);
  assert.doesNotMatch(authFieldClass, /\bfont-semibold\b/);
  // The "@" and the calendar sit over the field's start, which keeps its
  // own outline and focus edge (the 1px outline inside its border).
  assert.match(authAffixedFieldClass, /\bpl-10$|\bpl-10 /);
  assert.match(authAffixedFieldClass, /\bborder-field\b/);
  assert.match(authAffixedFieldClass, /focus-visible:outline-1/);
  assert.match(authAffixedFieldClass, /focus-visible:-outline-offset-2/);
  assert.equal(
    authSubmitClass,
    buttonClass({ tone: "primary", size: "lg", className: "w-full" }),
  );
  // The card is the frame's since 2026-10-21 (`(access)/layout.tsx`): a
  // standalone frame at 16px with the line, around the picture and the
  // form; a step's content draws none of its own inside it.
  assert.match(accessCardClass, /\brounded-16\b/);
  assert.match(accessCardClass, /\bborder-line\b/);
  assert.doesNotMatch(authCardClass, /\b(?:rounded|border|bg)-/);
});

test("every step sits in the login's card under the login's title", async () => {
  const login = await read(`${COMPONENTS}/login-panel.tsx`);
  assert.match(login, /<section className=\{authCardClass\}/);
  assert.match(login, /<h1 id="login-title" className=\{authTitleClass\}>/);
  for (const name of STEPS) {
    const source = await read(`${COMPONENTS}/${name}.tsx`);
    assert.match(
      source,
      /<section className=\{authCardClass\} aria-labelledby="[\w-]+-title">/,
      name,
    );
    assert.match(source, /<h1 id="[\w-]+-title" className=\{authTitleClass\}>/);
    assert.match(source, /<form className=\{authFormClass\}/, name);
    assert.match(source, /className=\{authSubmitClass\}/, name);
    assert.match(source, /className=\{authErrorClass\} role="alert"/, name);
    // No class that points at the legacy sheet.
    assert.doesNotMatch(
      source,
      /className="(login-|auth-|field-|username-|birth-date-|onboarding-)/,
      name,
    );
  }
  // The two onboarding steps say where sign-up is, from one drawing.
  for (const [name, step] of [
    ["username-panel", 1],
    ["birth-date-panel", 2],
  ] as const)
    assert.match(
      await read(`${COMPONENTS}/${name}.tsx`),
      new RegExp(`<OnboardingSteps lang=\\{lang\\} current=\\{${step}\\} />`),
    );
});

test("the legacy sign-in rules are gone from every sheet", async () => {
  const sheets = [
    "src/features/auth/styles/access.css",
    "src/features/age/styles/access.css",
    "src/features/legal/styles/legal-surfaces.css",
    "src/features/library/styles/interactions.css",
    "src/features/lists/styles/previews.css",
    "src/features/settings/styles/preferences.css",
  ];
  for (const sheet of sheets)
    assert.doesNotMatch(
      await read(sheet),
      /\.(login-shell|login-panel|auth-single|auth-form|auth-primary|auth-text-button|auth-error|username-input|username-panel|field-hint|field-success|field-error|turnstile-wrap|birth-date-(?:panel|input|confirmation|privacy)|onboarding-(?:progress|icon|library)|home-empty-library|form-loading-card|profile-settings-content)\b/,
      sheet,
    );
  // What stays in the auth sheet is shared: the spinner and the modal
  // keyframes other sheets name.
  const auth = await read("src/features/auth/styles/access.css");
  assert.match(auth, /^\.spin \{/m);
  assert.match(auth, /@keyframes modal-sheet-out/);
  // Their owners draw them now: the home page's empty library and the
  // onboarding library step, as utilities.
  assert.doesNotMatch(
    await read("src/features/home/components/empty-library-callout.tsx"),
    /className="home-/,
  );
  for (const file of ["page.tsx", "loading.tsx"]) {
    const source = await read(
      `src/app/[lang]/(platform)/onboarding/library/${file}`,
    );
    assert.match(source, /className=\{onboardingLibraryClass\}/, file);
    assert.doesNotMatch(source, /className="onboarding-/, file);
  }
  assert.ok(existsSync(path.join(ROOT, "src/features/auth/styles/access.css")));
});

test("the login's 'usado por último' is the pill Settings shows", async () => {
  const login = await read(`${COMPONENTS}/login-panel.tsx`);
  assert.match(
    login,
    /const lastUsedClass = statusPillClass\(\{ tone: "brand" \}\);/,
  );
  assert.match(statusPillClass({ tone: "brand" }), /\brounded-full\b/);
});

test("the steps line says where sign-up is in words and draws it for the eye", () => {
  const first = renderToStaticMarkup(
    createElement(OnboardingSteps, { lang: "pt-BR", current: 1 }),
  );
  assert.match(first, /<span class="sr-only">Etapa 1 de 2<\/span>/);
  assert.match(first, /aria-hidden="true"/);
  const second = renderToStaticMarkup(
    createElement(OnboardingSteps, { lang: "es", current: 2 }),
  );
  assert.match(second, /Paso 2 de 2/);
  // The first step is done by then: a check in its place, both reached.
  assert.match(second, /<svg/);
  assert.equal(second.match(/bg-brand-wash/g)?.length, 2);
  assert.equal(first.match(/bg-brand-wash/g)?.length, 1);
});

test("the username step waits as its card: steps, field, hint, button, way out", () => {
  const username = renderToStaticMarkup(
    createElement(AuthStepSkeleton, { step: "username" }),
  );
  const password = renderToStaticMarkup(
    createElement(AuthStepSkeleton, { step: "password" }),
  );
  // The 44px field and button, and the rule over "Sair".
  assert.equal(username.match(/skeleton-block h-11 /g)?.length, 2);
  assert.match(username, /border-t border-line pt-4/);
  assert.match(username, /skeleton-block h-6 w-23 rounded-full/);
  // A second title line and a third help line only where the Portuguese
  // text wraps to them (measured with Inter at the column's width).
  // "Escolha seu nome de usuário" needs 396px on one line, which only the
  // column beside the picture (up to 416px, from 1024px) gives it.
  assert.match(username, /@container\/auth/);
  assert.match(username, /@min-\[24\.75rem\]\/auth:hidden/);
  assert.match(username, /@min-\[20rem\]\/auth:hidden/);
  assert.match(password, /@min-\[17\.125rem\]\/auth:hidden/);
  assert.match(password, /@min-\[21\.875rem\]\/auth:hidden/);
  // Two fields and the button; no steps, no way out.
  assert.equal(password.match(/skeleton-block h-11 /g)?.length, 3);
  assert.doesNotMatch(password, /border-t/);
  assert.doesNotMatch(password, /rounded-full/);
});

test("the suspension screen's labels and actions are the shared ones", async () => {
  const page = await read("src/app/[lang]/(platform)/suspended/page.tsx");
  const countdown = await read(
    "src/app/[lang]/(platform)/suspended/countdown.tsx",
  );
  for (const source of [page, countdown]) {
    assert.match(source, /from "@\/components\/ui\/eyebrow"/);
    assert.doesNotMatch(source, /\btext-9\b/);
  }
  assert.match(
    page,
    /buttonClass\(\{ tone: "primary", className: actionLayout \}\)/,
  );
  assert.match(page, /buttonClass\(\{ className: actionLayout \}\)/);
  assert.match(
    page,
    /buttonClass\(\{ tone: "quiet", className: actionLayout \}\)/,
  );
  // The site's small label, in normal case since 2026-10-26.
  assert.match(eyebrowClass, /\btext-11\b/);
  assert.doesNotMatch(eyebrowClass, /\buppercase\b|\btracking-/);
});
