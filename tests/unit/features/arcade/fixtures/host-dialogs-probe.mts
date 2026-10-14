import { mock } from "node:test";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

/**
 * Draws the dialogs an Arcade play opens, for
 * `tests/unit/features/arcade/host-dialogs.test.mts`, and prints their
 * markup. A dialog's popup is portalled, and a portal draws nothing on the
 * server, so the dialog parts are replaced by plain elements that keep what
 * the component gives them: the popup's attributes and which text is the
 * description. A child process because the mock must be in place before the
 * dialogs are imported. Everything inside the dialogs is the real code.
 */

type Props = { children?: ReactNode } & Record<string, unknown>;

/** Only what reaches the DOM: classes, ids and the data and aria marks. */
function attributes(props: Props) {
  return Object.fromEntries(
    Object.entries(props).filter(
      ([name]) =>
        name === "className" ||
        name === "id" ||
        name === "role" ||
        name.startsWith("data-") ||
        name.startsWith("aria-"),
    ),
  );
}

function part(tag: string, name: string) {
  return function DialogPart({ children, ...props }: Props) {
    return createElement(
      tag,
      { ...attributes(props), "data-dialog-part": name },
      children,
    );
  };
}

function through({ children, open }: Props) {
  return open === false ? null : createElement("div", null, children);
}

mock.module("@/components/ui/dialog", {
  namedExports: {
    Root: through,
    Portal: through,
    Overlay: () => null,
    Content: part("div", "popup"),
    Title: part("h2", "title"),
    Description: part("div", "description"),
    Close: part("button", "close"),
    Trigger: part("button", "trigger"),
  },
});

const { ArcadeReportDialog } =
  await import("@/features/arcade/components/common/report-dialog");
const { ReportDialog } = await import("@/components/shared/report-dialog");
const { ConsentDialog, NoticeDialog } =
  await import("@/features/arcade/components/player/player-dialogs");

const launch = {
  instance_id: "instance",
  frame_id: "frame",
  mode: "live",
  app_id: "0f1e2d3c-4b5a-4968-8776-655443322110",
  game: { name: "Neon Run", host: "https://neon.faisca.dev", icon_url: null },
  controller: {
    name: "Estúdio Faísca",
    country: "PT",
    privacy_url: "https://faisca.dev/privacy",
  },
  grant: null,
  suggested_nickname: "Raposa Veloz",
  capabilities: [],
};
const arcade = {
  appId: launch.app_id,
  name: "Neon Run",
  instanceId: "instance",
};
const quiet = () => {};

const markup: Record<string, string> = {};
for (const placement of ["bar", "page"] as const)
  markup[`arcade report, ${placement}`] = renderToStaticMarkup(
    createElement(ArcadeReportDialog, {
      open: true,
      onOpenChange: quiet,
      subject: arcade,
      lang: "pt-BR",
      placement,
      container: null,
    }),
  );
markup["profile report"] = renderToStaticMarkup(
  createElement(ReportDialog, {
    open: true,
    onOpenChange: quiet,
    subject: { kind: "PROFILE", id: null, username: "pessoa" },
    lang: "pt-BR",
  }),
);
markup.notice = renderToStaticMarkup(
  createElement(NoticeDialog, {
    open: true,
    container: null,
    launch: launch as never,
    lang: "pt-BR",
    pending: false,
    error: null,
    onPlay: quiet,
    onCancel: quiet,
  }),
);
markup.consent = renderToStaticMarkup(
  createElement(ConsentDialog, {
    open: true,
    container: null,
    launch: launch as never,
    lang: "pt-BR",
    displayName: "Pessoa",
    pending: false,
    error: null,
    onAllow: quiet,
    onCancel: quiet,
  }),
);

console.log(JSON.stringify(markup));
