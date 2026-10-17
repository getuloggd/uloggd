import { mock } from "node:test";
import {
  cloneElement,
  createElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AppRouterContext,
  type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import type { DeviceAccount } from "@/features/auth/device-accounts";

/**
 * Draws "Mudar de conta" for `tests/unit/features/auth/account-switcher.test.mts`
 * and prints the markup. Menus and dialogs are portalled, and a portal draws
 * nothing on the server, so their parts are replaced by plain elements that
 * keep what the component gives them (classes, data and aria marks, a
 * row's disabled state). A child process because the mocks must be in place
 * before the switcher is imported. Everything inside is the real code.
 */

type Props = { children?: ReactNode } & Record<string, unknown>;

function attributes(props: Props) {
  return Object.fromEntries(
    Object.entries(props).filter(
      ([name]) =>
        name === "className" ||
        name === "id" ||
        name === "role" ||
        name === "href" ||
        name === "type" ||
        name.startsWith("data-") ||
        name.startsWith("aria-"),
    ),
  );
}

function through({ children, open }: Props) {
  return open === false ? null : createElement("div", null, children);
}

function part(tag: string, name: string) {
  return function Part({ children, ...props }: Props) {
    return createElement(
      tag,
      { ...attributes(props), "data-part": name },
      children,
    );
  };
}

/** A menu row: its own element, or the link it renders as. */
function Item({ children, asChild, disabled, ...props }: Props) {
  const marks = {
    ...attributes(props),
    "data-part": "item",
    "data-disabled": disabled ? "" : undefined,
  };
  if (asChild && isValidElement(children))
    return cloneElement(
      children as ReactElement<Record<string, unknown>>,
      marks,
    );
  return createElement("div", { role: "menuitem", ...marks }, children);
}

/**
 * The backdrop, and whether it is drawn when its dialog opens inside
 * another one (Base UI's `forceRender`): the phone drawer is a dialog.
 */
function Overlay({ forceRender, ...props }: Props) {
  return createElement("div", {
    ...attributes(props),
    "data-part": "overlay",
    "data-force-render": forceRender ? "" : undefined,
  });
}

mock.module("@/components/ui/dialog", {
  namedExports: {
    Root: through,
    Portal: through,
    Overlay,
    Content: part("div", "dialog"),
    Title: part("h2", "title"),
    Description: part("p", "description"),
    Close: part("button", "close"),
    Trigger: part("button", "trigger"),
  },
});

mock.module("@/components/ui/dropdown-menu", {
  namedExports: {
    Root: through,
    Portal: through,
    Sub: through,
    Group: through,
    Trigger: part("button", "trigger"),
    Content: part("div", "menu"),
    SubContent: part("div", "submenu"),
    SubTrigger: part("div", "subtrigger"),
    Item,
    Separator: () => createElement("hr", { "data-part": "separator" }),
    Label: part("div", "label"),
  },
});

const { AccountsDialog, SignOutEntries, SwitchAccountEntry } =
  await import("@/components/layout/account-switcher");
const { ContinueAs } = await import("@/features/auth/components/continue-as");

const router = {
  back() {},
  forward() {},
  refresh() {},
  push() {},
  replace() {},
  prefetch() {},
} as unknown as AppRouterInstance;

const render = (node: ReactNode) =>
  renderToStaticMarkup(
    createElement(AppRouterContext.Provider, { value: router }, node),
  ).replace(/<!-- -->/g, "");

const ana: DeviceAccount = {
  handle: "session-ana",
  id: "00000000-0000-4000-8000-0000000000a1",
  username: "ana",
  display_name: "Ana Lima",
  avatar_url: "https://media.uloggd.com/avatars/ana.webp",
  verified: true,
  suspended: false,
  active: true,
  second_factor: true,
};
const bia: DeviceAccount = {
  handle: "session-bia",
  id: "00000000-0000-4000-8000-0000000000b2",
  username: "bia",
  display_name: null,
  avatar_url: null,
  verified: false,
  suspended: true,
  active: false,
  second_factor: false,
};
const more = [3, 4].map((n): DeviceAccount => ({
  ...bia,
  handle: `session-${n}`,
  id: `00000000-0000-4000-8000-00000000000${n}`,
  username: `conta${n}`,
  suspended: false,
}));

const quiet = () => {};
const busyNever = async () => false;

/** What the hook hands the parts, for a list in a given state. */
function switcher(
  accounts: DeviceAccount[] | null,
  extra: Record<string, unknown> = {},
) {
  const list = accounts ?? [];
  return {
    read: accounts
      ? { accounts, active: ana.handle, pending: false, limit: 4 }
      : null,
    accounts: list,
    active: list.find((account) => account.active) ?? null,
    several: list.length > 1,
    full: accounts !== null && list.length >= 4,
    failed: false,
    busy: null,
    error: null,
    dialog: null,
    addHref: "/pt-BR/login?add=1&next=%2Fpt-BR%2Fsettings",
    load: quiet,
    switchTo: quiet,
    leave: quiet,
    signOutAll: busyNever,
    signingOutAll: false,
    opened: quiet,
    openDialog: quiet,
    closeDialog: quiet,
    addingAccount: quiet,
    ...extra,
  } as never;
}

const two = [ana, bia];
const four = [ana, bia, ...more];
const markup: Record<string, string> = {};

for (const lang of ["pt-BR", "en", "es"] as const)
  markup[`submenu ${lang}`] = render(
    createElement(SwitchAccountEntry, {
      switcher: switcher(two),
      lang,
      nested: true,
    }),
  );
markup["submenu full"] = render(
  createElement(SwitchAccountEntry, {
    switcher: switcher(four),
    lang: "pt-BR",
    nested: true,
  }),
);
markup["submenu loading"] = render(
  createElement(SwitchAccountEntry, {
    switcher: switcher(null),
    lang: "pt-BR",
    nested: true,
  }),
);
markup["submenu failed"] = render(
  createElement(SwitchAccountEntry, {
    switcher: switcher(null, { failed: true }),
    lang: "pt-BR",
    nested: true,
  }),
);
markup["phone entry"] = render(
  createElement(SwitchAccountEntry, {
    switcher: switcher(two),
    lang: "pt-BR",
    nested: false,
  }),
);
markup["sign out one"] = render(
  createElement(SignOutEntries, { switcher: switcher([ana]), lang: "pt-BR" }),
);
for (const lang of ["pt-BR", "en", "es"] as const)
  markup[`sign out two ${lang}`] = render(
    createElement(SignOutEntries, { switcher: switcher(two), lang }),
  );
markup["manage dialog"] = render(
  createElement(AccountsDialog, {
    switcher: switcher(two, { dialog: "manage" }),
    lang: "pt-BR",
  }),
);
markup["manage dialog full"] = render(
  createElement(AccountsDialog, {
    switcher: switcher(four, { dialog: "manage" }),
    lang: "pt-BR",
  }),
);
markup["switch dialog"] = render(
  createElement(AccountsDialog, {
    switcher: switcher(two, { dialog: "switch" }),
    lang: "pt-BR",
  }),
);
markup["continue as"] = render(
  createElement(ContinueAs, {
    lang: "pt-BR",
    accounts: [
      { ...ana, active: false },
      { ...bia, active: false },
    ],
    next: "/pt-BR",
  }),
);

console.log(JSON.stringify(markup));
