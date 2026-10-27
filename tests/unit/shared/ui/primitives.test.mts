import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LayoutGrid } from "lucide-react";
import {
  buttonClass,
  iconButtonClass,
  type ButtonSize,
  type ButtonTone,
} from "@/components/ui/button.ts";
import {
  fieldClass,
  fieldLabelClass,
  selectTriggerClass,
} from "@/components/ui/field.ts";
import { eyebrowClass } from "@/components/ui/eyebrow.ts";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogCloseClass,
} from "@/components/ui/dialog-skin.ts";
import {
  PageHeader,
  PageHeaderSkeleton,
  pageHeadingClass,
  primaryActionClass,
  secondaryActionClass,
  sectionLinkClass,
  sectionRowClass,
  sectionTitleClass,
} from "@/components/shared/page-sections.tsx";
import {
  EmptyState,
  emptyStateClass,
} from "@/components/shared/empty-state.tsx";
import { Avatar } from "@/components/shared/avatar.tsx";
import {
  settingsButtonClass,
  settingsDangerButtonClass,
  settingsPrimaryButtonClass,
  settingsRemoveButtonClass,
} from "@/features/settings/components/settings-card.tsx";
import {
  SettingsFactCard,
  settingsIconButtonClass,
} from "@/features/settings/components/settings-parts.tsx";
import {
  consoleButtonClass,
  consoleEmptyClass,
  consoleEyebrowClass,
} from "@/features/moderation/components/console-classes.ts";
import { menuLabelClass } from "@/components/ui/dropdown-menu.tsx";
import {
  fieldLabelClass as studioFieldLabelClass,
  panelHeadingClass,
  panelLabelClass,
} from "@/features/profile/studio/studio-ui.ts";
import {
  portalDanger,
  portalPrimary,
  portalSecondary,
} from "@/features/developers/components/portal/portal-ui.ts";

/**
 * The shared primitives of the one standard (2026-10-16): the buttons,
 * fields, page and section titles, empty states and avatars, and the areas'
 * own names for them, which are calls into them now rather than copies that
 * drift (nine button sets had grown three heights, three radii, four type
 * sizes and two neutral hovers).
 */

const ROOT = process.cwd();
const classes = (value: string) => value.split(/\s+/).filter(Boolean);
const has = (value: string, ...wanted: string[]) => {
  const all = classes(value);
  for (const one of wanted)
    assert.ok(all.includes(one), `${one} is missing from "${value}"`);
};
const lacks = (value: string, ...unwanted: string[]) => {
  const all = classes(value);
  for (const one of unwanted)
    assert.ok(!all.includes(one), `${one} should not be in "${value}"`);
};

const TONES: ButtonTone[] = ["primary", "neutral", "quiet", "danger"];
const SIZES: ButtonSize[] = ["sm", "md", "lg"];

test("a button is 32px small (40px under a finger), 40px by default and 44px large", () => {
  has(buttonClass({ size: "sm" }), "min-h-8", "pointer-coarse:min-h-10");
  has(buttonClass(), "min-h-10", "rounded-8", "text-12");
  lacks(buttonClass(), "pointer-coarse:min-h-10");
  has(buttonClass({ size: "lg" }), "min-h-11", "rounded-10", "text-13");
  // The radius stays on the control tier at every size.
  for (const size of SIZES)
    for (const tone of TONES) {
      const value = buttonClass({ tone, size });
      assert.match(value, /\brounded-(8|10)\b/, `${tone} ${size}`);
      // A ring with its style, so outline-none cannot hide it.
      has(value, "focus-visible:outline-solid", "focus-visible:outline-2");
    }
});

test("one neutral hover and one danger, a tinted fill", () => {
  for (const size of SIZES) {
    const neutral = buttonClass({ tone: "neutral", size });
    has(
      neutral,
      "border-control",
      "bg-raised",
      "text-fg",
      "hover:not-disabled:border-dim",
      "hover:not-disabled:bg-hover",
    );
    assert.doesNotMatch(neutral, /hover:(not-disabled:)?border-brand\b/);
    const danger = buttonClass({ tone: "danger", size });
    has(
      danger,
      "border-danger/40",
      "bg-danger/10",
      "text-danger",
      "hover:not-disabled:bg-danger/20",
      "focus-visible:outline-danger",
    );
  }
  has(buttonClass({ tone: "primary" }), "bg-brand", "text-white");
  has(buttonClass({ tone: "quiet" }), "border-transparent", "bg-transparent");
  // A caller's class replaces the default it conflicts with.
  const wide = buttonClass({ className: "w-full min-h-12" });
  has(wide, "w-full", "min-h-12");
  lacks(wide, "min-h-10");
});

test("an icon button is square at the same heights, a finger's size under a finger", () => {
  has(iconButtonClass({ size: "sm" }), "size-8", "pointer-coarse:size-10");
  has(iconButtonClass(), "size-10", "pointer-coarse:size-11", "rounded-8");
  has(iconButtonClass({ size: "lg" }), "size-11", "rounded-10");
  has(
    iconButtonClass({ tone: "danger" }),
    "text-danger",
    "focus-visible:outline-danger",
  );
});

test("each area's buttons are calls into the shared one", () => {
  // Settings' card buttons, at the middle size.
  assert.equal(settingsButtonClass, buttonClass({ tone: "neutral" }));
  // What takes something away short of destroying it: the neutral button,
  // red under the pointer (settings-buttons.test.mts holds where).
  assert.equal(
    settingsRemoveButtonClass,
    buttonClass({
      tone: "neutral",
      className:
        "hover:not-disabled:border-danger hover:not-disabled:text-danger",
    }),
  );
  assert.equal(settingsDangerButtonClass, buttonClass({ tone: "danger" }));
  assert.equal(settingsPrimaryButtonClass, buttonClass({ tone: "primary" }));
  assert.equal(settingsIconButtonClass(), iconButtonClass({ size: "md" }));
  assert.equal(
    settingsIconButtonClass({ tone: "danger" }),
    iconButtonClass({ tone: "danger", size: "md" }),
  );
  // The portal's, at the middle size.
  assert.equal(portalPrimary, buttonClass({ tone: "primary" }));
  assert.equal(portalSecondary, buttonClass({ tone: "neutral" }));
  assert.equal(portalDanger, buttonClass({ tone: "danger" }));
  // A dialog's answers and a page's call to action, at the large size.
  for (const tone of ["primary", "neutral", "danger"] as const)
    assert.equal(
      dialogActionClass({ tone }),
      buttonClass({ tone, size: "lg" }),
    );
  assert.equal(dialogActionClass(), buttonClass({ size: "lg" }));
  assert.equal(
    primaryActionClass,
    buttonClass({ tone: "primary", size: "lg" }),
  );
  assert.equal(
    secondaryActionClass,
    buttonClass({ tone: "neutral", size: "lg" }),
  );
  // The dialog's X is the icon button, pulled into the corner.
  assert.equal(
    dialogCloseClass,
    iconButtonClass({ size: "md", className: "-mt-1.5 -mr-1.5" }),
  );
});

test("a modal's veil reaches the scrollbar's strip too", async () => {
  // The root keeps a classic scrollbar's room (reset.css), which a fixed
  // backdrop does not cover: with the bar hidden by the modal, the 15px
  // strip at the right edge stayed the page's colour beside the veil. While
  // a backdrop is there the root takes the canvas under black at 55%, the
  // backdrop's own veil, and fades with it.
  const reset = await readFile(path.join(ROOT, "src/styles/reset.css"), "utf8");
  assert.match(reset, /scrollbar-gutter: stable;/);
  const veil = dialogBackdropClass();
  has(
    veil,
    "bg-black/55",
    "[html:has(&:not([data-ending-style]))]:bg-[color-mix(in_srgb,var(--console-canvas)_45%,black)]",
    "[html:has(&)]:transition-[background-color]",
    "[html:has(&)]:duration-(--motion-normal)",
  );
  // A caller's classes keep it.
  has(
    dialogBackdropClass("lg:hidden"),
    "[html:has(&:not([data-ending-style]))]:bg-[color-mix(in_srgb,var(--console-canvas)_45%,black)]",
  );
  // A drawer pinned to the right edge from 621px has the strip beside it,
  // not beside the veil: in the veil's grey it read as a gap between the
  // white drawer and the window's edge. The root takes the drawer's surface
  // there, and keeps the veil under a phone's bottom sheet.
  has(
    dialogBackdropClass(undefined, "drawer"),
    "bg-black/55",
    "[html:has(&:not([data-ending-style]))]:bg-[color-mix(in_srgb,var(--console-canvas)_45%,black)]",
    "sm:[html:has(&:not([data-ending-style]))]:bg-panel",
  );
  // A sheet against the right edge at every width it shows (a moderation
  // case, the whole window on a phone) takes its surface at every width.
  const panel = dialogBackdropClass("lg:hidden", "panel");
  has(panel, "bg-black/55", "[html:has(&:not([data-ending-style]))]:bg-panel");
  assert.doesNotMatch(panel, /color-mix/);
  for (const [file, veil] of [
    ["src/features/catalog/components/catalog-filter-controls.tsx", "drawer"],
    ["src/features/moderation/components/case-sheet.tsx", "panel"],
  ])
    assert.match(
      await readFile(path.join(ROOT, file), "utf8"),
      new RegExp(`dialogBackdropClass\\([^)]*"${veil}"\\)`),
      `${file} stands against the right edge`,
    );
});

test("the console's buttons are the site's, with its own outline danger and tinted step", () => {
  for (const size of ["sm", "md"] as const) {
    assert.equal(
      consoleButtonClass({ size }),
      buttonClass({ size, className: "min-w-0" }),
    );
    assert.equal(
      consoleButtonClass({ tone: "solid", size }),
      buttonClass({ tone: "primary", size, className: "min-w-0" }),
    );
    assert.equal(
      consoleButtonClass({ tone: "quiet", size }),
      buttonClass({ tone: "quiet", size, className: "min-w-0" }),
    );
  }
  // Destructive, and never the loudest thing on screen: an outline.
  const danger = consoleButtonClass({ tone: "danger" });
  has(danger, "border-danger/35", "bg-transparent", "text-danger", "min-h-10");
  lacks(danger, "bg-danger/10");
  const tinted = consoleButtonClass({ tone: "primary", size: "sm" });
  has(tinted, "bg-brand-wash", "text-brand-tonal", "min-h-8");
  lacks(tinted, "bg-raised", "text-fg");
});

test("a field is filled with the field fill, with the 3:1 outline and one bright focus edge, 40px in a toolbar and 44px in a form", () => {
  // The fill is the inset well in the dark themes and white in light, where
  // the grey well looked disabled (2026-10-18); a disabled field takes the
  // well back. Focus is one 2px edge inside the field, never a ring outside
  // it (2026-10-25): a text field's border in the bright step with a 1px
  // outline just inside, a select's trigger a 2px outline over its border.
  for (const make of [fieldClass, selectTriggerClass])
    for (const size of ["md", "lg"] as const) {
      const value = make({ size });
      has(
        value,
        "border-field",
        "bg-(--field-fill)",
        "disabled:bg-inset",
        "hover:border-field-hover",
        "focus-visible:outline-solid",
        "focus-visible:-outline-offset-2",
        "focus-visible:outline-brand-bright",
      );
      has(
        value,
        ...(make === fieldClass
          ? ["focus:border-brand-bright", "focus-visible:outline-1"]
          : ["focus-visible:outline-2"]),
      );
      lacks(
        value,
        "border-control",
        "focus-visible:outline-brand",
        "focus-visible:outline-offset-2",
      );
      // A minimum, never a fixed height: a textarea grows with its text.
      assert.doesNotMatch(value, /(^|\s)h-\d/, value);
      assert.doesNotMatch(value, /resize-/, value);
      has(value, size === "md" ? "min-h-10" : "min-h-11");
    }
  // A form's field by default, a toolbar's select by default.
  assert.equal(fieldClass(), fieldClass({ size: "lg" }));
  assert.equal(selectTriggerClass(), selectTriggerClass({ size: "md" }));
  has(fieldLabelClass, "text-12", "font-semibold", "text-dim");
});

test("a field and a select trigger state their weight, so neither takes its label's semibold", () => {
  // base.css gives inputs, textareas and buttons `font: inherit`, and a
  // field sits inside `fieldLabelClass` (a new list's name and
  // description were drawn at 600). Each size names its own weight.
  const weight = /^font-(?:normal|medium|semibold|bold|\[\d+\])$/;
  for (const make of [fieldClass, selectTriggerClass])
    for (const size of ["md", "lg"] as const) {
      const value = make({ size });
      assert.ok(
        classes(value).some((one) => weight.test(one)),
        value,
      );
      lacks(value, "font-semibold", "font-bold");
    }
  // What was typed reads as text, at the form's size and the toolbar's.
  has(fieldClass({ size: "md" }), "font-normal");
  has(fieldClass({ size: "lg" }), "font-normal");
  // A form's select reads as the field beside it.
  has(selectTriggerClass({ size: "lg" }), "font-normal");
  // The label's weight is the label's, inside it the field's wins.
  const html = renderToStaticMarkup(
    createElement(
      "label",
      { className: fieldLabelClass },
      createElement("span", null, "Nome"),
      createElement("input", { className: fieldClass(), name: "name" }),
    ),
  );
  assert.match(html, /<input class="[^"]*\bfont-normal\b[^"]*" name="name"\/>/);
});

test("the eyebrow is Settings' fact-card label", () => {
  const html = renderToStaticMarkup(
    createElement(
      SettingsFactCard,
      {
        id: "fact",
        icon: LayoutGrid,
        label: "Como você entra",
      } as Parameters<typeof SettingsFactCard>[0],
      "e-mail",
    ),
  );
  assert.ok(
    html.includes(`<h2 id="fact" class="${eyebrowClass} m-0">`),
    "the fact card no longer draws its label with eyebrowClass",
  );
  has(eyebrowClass, "text-11", "font-semibold", "text-muted");
});

test("small labels are written in normal case, one class for all of them", () => {
  // Small spaced capitals over every group read as decoration (2026-10-26):
  // the eyebrow, a menu's title, the console's section labels and Studio's
  // panel groups are the one normal-case label.
  lacks(eyebrowClass, "uppercase", "text-10");
  assert.doesNotMatch(eyebrowClass, /\btracking-/);
  has(menuLabelClass(), ...classes(eyebrowClass));
  lacks(menuLabelClass(), "uppercase");
  assert.doesNotMatch(menuLabelClass(), /\btracking-/);
  assert.equal(consoleEyebrowClass, eyebrowClass);
  // Studio's small labels over rows (a palette category, a layers column,
  // a group of shortcuts) are the eyebrow in the text's own colour.
  has(panelLabelClass, "text-11", "font-semibold", "text-fg");
  lacks(panelLabelClass, "text-muted", "text-dim", "uppercase");
  assert.doesNotMatch(panelLabelClass, /\btracking-/);
});

test("a group's heading over fields is a size above their labels, not one more label", async () => {
  // Studio's property groups ("Em telas menores" over "No tablet") were
  // the labels' 11px semibold in another colour, and read as two labels of
  // one rank (2026-10-26): the heading is 14px, between the field labels
  // (11px) and the switches' names (12px) under it and the panel's 15px
  // title over it, and never in capitals. At 13px, one step over the
  // switches' names, "Conteúdo" over "Banner" still read as one rank.
  const size = (value: string) =>
    Number(/(?:^|\s)text-(\d+)(?:\s|$)/.exec(value)?.[1]);
  has(panelHeadingClass, "text-14", "font-semibold", "text-fg");
  lacks(panelHeadingClass, "uppercase", "text-muted", "text-dim");
  assert.doesNotMatch(panelHeadingClass, /\btracking-/);
  has(studioFieldLabelClass, "text-11", "font-semibold", "text-dim");
  assert.ok(size(panelHeadingClass) > size(studioFieldLabelClass));
  assert.ok(size(panelHeadingClass) > size(panelLabelClass));
  assert.ok(size(panelHeadingClass) >= 12 + 2, "two steps over the switches");
  assert.ok(size(panelHeadingClass) < 15, "under the panel's title");
  const controls = await readFile(
    path.join(ROOT, "src/features/profile/studio/studio-controls.tsx"),
    "utf8",
  );
  assert.match(controls, /className="text-12 font-medium text-fg"/);
  const properties = await readFile(
    path.join(ROOT, "src/features/profile/studio/studio-properties.tsx"),
    "utf8",
  );
  assert.match(properties, /<h2 className="truncate text-15 font-semibold/);
  // The properties' groups are its only headings over fields; every other
  // panel heading (the palette, the layers, the shortcuts, the properties'
  // name in its bar) is a label over rows.
  const headings = properties.match(/<h3 className=\{panelHeadingClass\}>/g);
  assert.ok(headings && headings.length >= 7, String(headings?.length));
  assert.doesNotMatch(properties, /panelLabelClass/);
  for (const file of [
    "studio-insert.tsx",
    "studio-layers.tsx",
    "studio-dialogs.tsx",
    "studio-workspace.tsx",
  ]) {
    const source = await readFile(
      path.join(ROOT, "src/features/profile/studio", file),
      "utf8",
    );
    assert.match(source, /panelLabelClass/, file);
    assert.doesNotMatch(source, /panelHeadingClass/, file);
  }
});

test("an in-app page opens with one title: 28px, 30px from 621px, at 660", () => {
  has(
    pageHeadingClass,
    "text-28",
    "sm:text-30",
    "font-[660]",
    "leading-8",
    "sm:leading-9",
    "min-w-0",
  );
  const html = renderToStaticMarkup(
    createElement(PageHeader, {
      id: "settings-title",
      title: "Configurações",
      lead: "Sua conta e suas preferências.",
      actions: createElement("button", { type: "button" }, "Buscar"),
    }),
  );
  assert.ok(
    html.includes(
      `<h1 id="settings-title" class="${pageHeadingClass}">Configurações</h1>`,
    ),
    html,
  );
  assert.match(
    html,
    /<p class="[^"]*text-dim">Sua conta e suas preferências\.<\/p>/,
  );
  assert.match(html, /<button type="button">Buscar<\/button>/);
  // Without a lead or actions, nothing empty is drawn for them.
  const bare = renderToStaticMarkup(
    createElement(PageHeader, { title: "Rascunhos" }),
  );
  assert.doesNotMatch(bare, /<p|flex-wrap/);
});

test("the workspaces' heroes take the page title scale, and the notes say so", async () => {
  // The owner's decision of 2026-10-16 was about the pages without a banner,
  // and the workspaces' heroes kept a clamp of their own up to 42px beside
  // Settings' and Arcade's 30px. On 2026-10-18 the owner had them take the
  // same title ("resolver tudo que tá errado e inconsistente"). They still
  // open with `WorkspaceHero` (the banner, the avatar, the counters), not
  // with `PageHeader`; the title is the same class.
  for (const file of [
    "src/features/library/components/library-screen.tsx",
    "src/features/lists/components/lists-owner-workspace.tsx",
    "src/features/lists/components/lists-by-username.tsx",
  ]) {
    const source = await readFile(path.join(ROOT, file), "utf8");
    assert.match(source, /<WorkspaceHero\b/, file);
    assert.doesNotMatch(source, /<PageHeader\b/, file);
  }
  const hero = await readFile(
    path.join(ROOT, "src/components/shared/workspace-hero.tsx"),
    "utf8",
  );
  assert.match(hero, /export const heroTitleClass = pageHeadingClass;/);
  const doc = await readFile(
    path.join(ROOT, "docs/architecture/frontend-styling.md"),
    "utf8",
  );
  assert.match(
    doc,
    /\*\*Titles\.\*\* Every in-app page title is `pageHeadingClass`/,
  );
  const pages = doc.match(
    /A page without a banner\s+\(([^)]*)\)\s+opens with\s+`PageHeader`/,
  );
  assert.ok(pages, "the Titles paragraph no longer lists its pages");
  assert.doesNotMatch(pages[1], /librar|\blists?\b|workspace/i, pages[1]);
  assert.match(doc, /`heroTitleClass` being `pageHeadingClass`/);
  assert.doesNotMatch(doc, /keep their larger\s+clamp/);
  const sections = await readFile(
    path.join(ROOT, "src/components/shared/page-sections.tsx"),
    "utf8",
  );
  assert.match(
    sections,
    /The title every in-app page opens with:[^]*?workspaces' heroes\s+(?:\*\s+)?\(`WorkspaceHero`/,
  );
});

test("the header's skeleton draws the title's and the lead's lines at their own heights", () => {
  // The title's line is 32px (h-8), then 36px (h-9) from 621px; the lead's
  // is 24px (h-6). The skeleton's blocks are those lines.
  has(pageHeadingClass, "leading-8", "sm:leading-9");
  const html = renderToStaticMarkup(
    createElement(PageHeaderSkeleton, { lead: 2 }),
  );
  assert.match(html, /skeleton-block h-8 [^"]*sm:h-9/);
  assert.equal(html.match(/skeleton-block h-6 /g)?.length, 2);
  assert.match(html, /aria-hidden="true"/);
  assert.equal(
    renderToStaticMarkup(createElement(PageHeaderSkeleton)).match(
      /skeleton-block/g,
    )?.length,
    1,
  );
});

test("a section title is 17px, 18px from 621px, in a row with its link", () => {
  has(sectionTitleClass, "text-17", "sm:text-18", "font-[630]", "min-w-0");
  has(sectionRowClass, "flex", "justify-between", "min-w-0");
  has(
    sectionLinkClass,
    "flex-none",
    "whitespace-nowrap",
    "pointer-coarse:min-h-10",
    "focus-visible:outline-solid",
    "focus-visible:outline-2",
  );
});

test("an empty page is a dashed 16px frame with the large tile; an empty card, a dashed 12px box", () => {
  const page = renderToStaticMarkup(
    createElement(EmptyState, {
      icon: LayoutGrid,
      title: "Nenhum aplicativo ainda",
      lead: "Um aplicativo guarda as chaves da sua integração.",
      action: createElement("button", { type: "button" }, "Criar o primeiro"),
    }),
  );
  has(emptyStateClass(), "border-dashed", "border-line-strong", "rounded-16");
  // IconTile's large square, on the standalone tier too.
  assert.match(page, /size-14 rounded-16/);
  assert.match(page, /<h2 class="[^"]*text-17[^"]*">Nenhum aplicativo ainda/);
  assert.match(page, /<p class="[^"]*text-14[^"]*">Um aplicativo/);
  assert.match(page, /<button type="button">Criar o primeiro<\/button>/);

  has(
    emptyStateClass({ variant: "inline" }),
    "border-dashed",
    "border-line-strong",
    "rounded-12",
    "text-muted",
  );
  // The console's empty paragraphs are the inline state.
  assert.equal(consoleEmptyClass, emptyStateClass({ variant: "inline" }));
  const inline = renderToStaticMarkup(
    createElement(EmptyState, {
      variant: "inline",
      title: "Nenhuma denúncia aberta.",
      role: "status",
    }),
  );
  assert.match(inline, /^<div class="[^"]*rounded-12[^"]*" role="status">/);
  assert.match(inline, /<p class="[^"]*">Nenhuma denúncia aberta\.<\/p>/);
});

test("an avatar is a circle at an explicit size, the picture cropped to it", () => {
  const photo = renderToStaticMarkup(
    createElement(Avatar, {
      person: {
        username: "ana",
        avatar_url:
          "avatars/12345678-1234-1234-1234-123456789012/12345678-1234-1234-1234-123456789012.webp",
      },
      size: "xl",
    }),
  );
  assert.match(photo, /^<span class="[^"]*rounded-full[^"]*size-16[^"]*"/);
  assert.match(photo, /aria-hidden="true"/);
  // next/image, drawn at the box's size whatever the photo's proportions.
  assert.match(photo, /<img [^>]*class="size-full object-cover"/);
  assert.match(photo, /width="64" height="64"/);
  assert.match(
    photo,
    /src="https:\/\/[^"]+\/avatars\/12345678-1234-1234-1234-123456789012\//,
  );
  // No picture: the username's letter, the same everywhere.
  const letter = renderToStaticMarkup(
    createElement(Avatar, {
      person: { username: "ébano", display_name: "Zé" },
      size: "sm",
      label: "Zé",
    }),
  );
  assert.match(
    letter,
    /^<span class="[^"]*size-6[^"]*" role="img" aria-label="Zé"/,
  );
  assert.match(letter, />É<\/span>$/);
  const sizes = { xs: "size-4.5", sm: "size-6", md: "size-8", lg: "size-10" };
  for (const [size, box] of Object.entries(sizes))
    assert.match(
      renderToStaticMarkup(
        createElement(Avatar, {
          person: { username: "a" },
          size: size as keyof typeof sizes,
        }),
      ),
      new RegExp(`rounded-full[^"]*${box.replace(".", "\\.")}`),
    );
});

test("the primitives sit on the radius tiers, never a retired one", async () => {
  // 11, 13 and 14 are retired (2026-10-16): 12 for cards, 16 for frames, 9
  // for rows, 8 and 10 for controls.
  for (const file of [
    "src/components/ui/button.ts",
    "src/components/ui/field.ts",
    "src/components/shared/page-sections.tsx",
    "src/components/shared/empty-state.tsx",
    "src/components/shared/avatar.tsx",
  ]) {
    const source = await readFile(path.join(ROOT, file), "utf8");
    assert.doesNotMatch(source, /\brounded-(?:[a-z]+-)?(?:11|13|14)\b/, file);
  }
});

test("no box anywhere is drawn at a retired radius", async () => {
  // The sweep of 2026-10-18 moved the last ones (the long-form pages' cards,
  // the legacy dialogs, the journey dialog's blocks, the search page's box)
  // and took 11 and 14 out of the theme, where a `rounded-14` would now draw
  // a square corner: this names the file instead.
  const failures: string[] = [];
  const entries = await readdir(path.join(ROOT, "src"), { recursive: true });
  for (const entry of entries) {
    const file = path.join("src", entry);
    if (/\.tsx?$/.test(file)) {
      const source = await readFile(path.join(ROOT, file), "utf8");
      if (
        /\brounded-(?:[a-z]+-)?(?:11|13|14|\[(?:11|13|14)px\])(?![\w-])/.test(
          source,
        )
      )
        failures.push(file);
    } else if (file.endsWith(".css")) {
      const source = await readFile(path.join(ROOT, file), "utf8");
      if (/radius\s*:[^;]*\b(?:11|13|14)px/.test(source)) failures.push(file);
    }
  }
  assert.deepEqual(failures, []);
});

test("a control drawn by the shared button carries data-ui, so controls.css leaves it alone", async () => {
  // controls.css's hover outline, press filter and focus ring are unlayered
  // and reach every button, and every link whose class says "control"
  // (`border-control` does), unless it carries data-ui. The home page's
  // empty-library links wore buttonClass() without it, and their focus ring
  // was the legacy grey !important one instead of the bright accent.
  const shared = [
    "buttonClass",
    "iconButtonClass",
    "dialogActionClass",
    "dialogCloseClass",
    "primaryActionClass",
    "secondaryActionClass",
    "settingsButtonClass",
    "settingsRemoveButtonClass",
    "settingsDangerButtonClass",
    "settingsPrimaryButtonClass",
    "settingsIconButtonClass",
    "portalPrimary",
    "portalSecondary",
    "portalDanger",
    "consoleButtonClass",
    "authSubmitClass",
    "authFooterButtonClass",
  ];
  const tagEnd = (source: string, from: number) => {
    let depth = 0;
    let quote = "";
    for (let index = from; index < source.length; index++) {
      const char = source[index];
      if (quote) {
        if (char === quote && source[index - 1] !== "\\") quote = "";
      } else if (char === '"' || char === "'" || char === "`") quote = char;
      else if (char === "{") depth++;
      else if (char === "}") depth--;
      else if (char === ">" && depth === 0) return index;
    }
    return source.length;
  };
  const entries = await readdir(path.join(ROOT, "src"), { recursive: true });
  let found = 0;
  const missing: string[] = [];
  for (const entry of entries.filter((name) => name.endsWith(".tsx"))) {
    const file = path.join("src", entry).replaceAll("\\", "/");
    const source = await readFile(path.join(ROOT, file), "utf8");
    // A file's own name for one: `const actionClass = buttonClass();`.
    const local = [
      ...source.matchAll(
        new RegExp(
          `const (\\w+) =\\s*(?:cn\\()?\\s*(?:${shared.join("|")})\\b`,
          "g",
        ),
      ),
    ].map((match) => match[1]);
    const names = new RegExp(`\\b(?:${[...shared, ...local].join("|")})\\b`);
    for (const match of source.matchAll(
      /<(button|a|Link|ShallowLink|[A-Z]\w*\.(?:Trigger|Close))(?=[\s>])/g,
    )) {
      const tag = source.slice(
        match.index,
        tagEnd(source, match.index + 1) + 1,
      );
      const at = tag.indexOf("className={");
      if (at < 0) continue;
      let depth = 0;
      let end = at + "className=".length;
      for (; end < tag.length; end++) {
        if (tag[end] === "{") depth++;
        else if (tag[end] === "}" && --depth === 0) break;
      }
      if (!names.test(tag.slice(at, end + 1))) continue;
      found++;
      if (!/\sdata-ui\b/.test(tag))
        missing.push(
          `${file}:${source.slice(0, match.index).split("\n").length} <${match[1]}>`,
        );
    }
  }
  // Found, not an empty scan agreeing with itself.
  assert.ok(found > 100, `the scan found only ${found} shared buttons`);
  assert.deepEqual(missing, [], `\n  ${missing.join("\n  ")}`);
});
