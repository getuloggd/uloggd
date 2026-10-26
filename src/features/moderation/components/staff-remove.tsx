"use client";

import { cva, type VariantProps } from "class-variance-authority";
import { LoaderCircle, ShieldX } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import * as Dialog from "@/components/ui/dialog";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogDescriptionClass,
  dialogFooterClass,
  dialogMarkClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import * as Popover from "@/components/ui/popover";
import { menuPanelClass } from "@/components/ui/dropdown-menu";
import { Tooltip } from "@/components/ui/tooltip";
import { savedReasons } from "@/features/moderation/saved-reasons";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  consoleButtonClass,
  consoleFieldClass,
  consoleLabelClass,
} from "./console-classes";
import { moderate } from "./moderation-request";
import { useStaff } from "./staff-context";

/**
 * Everything moderation can take down, by the words the database uses. An
 * Arcade game (`ARCADE_APP`) is not here on purpose: it lives on the
 * developer's own site, so nothing of it can be deleted; it is suspended in
 * the console's Arcade view, which keeps its evidence.
 */
export type StaffRemovableKind =
  | "REVIEW"
  | "DIARY"
  | "LIST"
  | "SCREENSHOT"
  | "PROFILE_COMMENT"
  | "CONTENT_COMMENT";

/**
 * The control's look. Red from the start, unlike the author's own remove:
 * this one takes down something that is not yours, so it reads as the serious
 * thing it is before it is pressed rather than after.
 *
 * Compact beside a post's or a comment's own small actions, with its word.
 * On a card (`icon`) it is the shield alone, in the card's row of buttons
 * after the like, the comment and the report flag, at their 24px and 6px
 * corners (`reaction-classes.ts`, the card size), and over the card's link
 * layer as they are (`relative z-2`). It used to be a dark pill over the
 * card's picture, waiting for the pointer (decided 2026-10-22; the owner:
 * "poderia seguir o mesmo padrão dos cards de review e o botão ficar ali em
 * baixo junto de curtidas [...] só os icones"), as the feed's review card
 * already kept it in its row.
 */
const staffRemoveVariants = cva(
  [
    "inline-flex min-h-8 items-center gap-1.5 rounded-8 border px-2.5 text-11 font-[620] whitespace-nowrap",
    "border-danger/35 bg-transparent text-danger hover:not-disabled:border-danger hover:not-disabled:bg-danger/12 data-armed:border-danger data-armed:bg-danger/18",
    "transition-[background-color,border-color,opacity] duration-(--motion-quick) ease-(--ease-out)",
    "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
    "disabled:cursor-progress disabled:opacity-60 pointer-coarse:min-h-10",
  ],
  {
    variants: {
      compact: { true: "min-h-7 px-2 text-10", false: "" },
      icon: {
        true: "relative z-2 size-6 min-h-6 flex-none justify-center gap-0 rounded-6 px-0 pointer-coarse:min-h-6",
        false: "",
      },
    },
    defaultVariants: { compact: false, icon: false },
  },
);

export function staffRemoveClass(
  props: VariantProps<typeof staffRemoveVariants> = {},
) {
  return cn(staffRemoveVariants(props));
}

/** Which shape of request each kind needs from the console's own route. */
function body(kind: StaffRemovableKind, id: string, reason: string | null) {
  if (kind === "SCREENSHOT")
    return { do: "screenshot", screenshot: id, reason };
  if (kind === "PROFILE_COMMENT" || kind === "CONTENT_COMMENT")
    return { do: "comment", comment: id, table: kind, reason };
  return { do: "post", kind, post: id, reason };
}

/**
 * Whether the reader may take a post down as staff: staff, and not their
 * own post. Their own post carries the author's own controls; two removes
 * side by side, one of which writes an audit line about yourself, is noise.
 * A comment's more menu asks this to offer "Moderar" among its rows.
 */
export function useStaffRemovable(authorId?: string | null) {
  const { staff, viewerId } = useStaff();
  return staff && !(authorId && viewerId && authorId === viewerId);
}

/**
 * Taking somebody else's post down, as staff, wherever it is shown.
 *
 * It decides for itself whether to appear: it reads the staff flag from the
 * context the layout sets and the author from its own props, so a feed card
 * and a detail page get the same control by rendering the same component,
 * and nothing has to be passed down through four layers of props to make
 * that happen. A comment offers it in its more menu instead
 * (`StaffRemoveDialog`), with every other action on the comment.
 *
 * The press opens a small confirmation with an optional reason. It used to
 * be two presses and always sent no reason, so the author's notice and the
 * audit line never said why the post came down, which is the first thing an
 * appeal asks. The reasons staff write most often are a tap away.
 *
 * Every card draws one now (the list, review and gallery cards' rows), so
 * for anybody who is not staff it stops at the staff check, before the
 * control's state and the router are asked for.
 */
export function StaffRemove(props: StaffRemoveProps) {
  if (!useStaffRemovable(props.authorId)) return null;
  return <StaffRemoveControl {...props} />;
}

/** What is taken down, and what follows once it is gone. */
type StaffRemoveTarget = {
  kind: StaffRemovableKind;
  id: string;
  lang: UiLang;
  /** Where to go once it is gone, for a page that is about to not exist. */
  afterRemove?: string;
  /** For a list that can drop the row instead of reloading the page. */
  onRemoved?: () => void;
};

type StaffRemoveProps = StaffRemoveTarget & {
  /** The author, so staff never sees this on their own post. */
  authorId?: string | null;
  compact?: boolean;
  /**
   * The shield alone, at a card's size, in a card's row of buttons; its
   * name and its hint are "Moderar", the word the compact one shows.
   */
  icon?: boolean;
};

/** The confirmation's words, the same in the popover and in the dialog. */
function staffRemoveWords(lang: UiLang) {
  return {
    title: tri(
      lang,
      "Remover (moderação)",
      "Remove (moderation)",
      "Quitar (moderación)",
    ),
    word: tri(lang, "Moderar", "Moderate", "Moderar"),
    description: tri(
      lang,
      "O autor é avisado com o motivo, e a remoção entra na auditoria.",
      "The author is notified with the reason, and the removal enters the audit log.",
      "Se avisa al autor con el motivo, y la retirada entra en la auditoría.",
    ),
  };
}

/**
 * The reason being written and the request, for the popover and the
 * dialog. `remove` answers whether the post came down.
 */
function useStaffRemoval({
  kind,
  id,
  lang,
  afterRemove,
  onRemoved,
}: StaffRemoveTarget) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    if (pending) return false;
    setPending(true);
    setError(null);
    const answer = await moderate(body(kind, id, reason.trim() || null));
    setPending(false);
    if (!answer.ok) {
      // In the confirmation, read out, and the control stays usable: a
      // dropped connection used to leave the button spinning and disabled
      // for good.
      setError(
        answer.error === "not_found"
          ? tri(
              lang,
              "Isto já não existe.",
              "This no longer exists.",
              "Esto ya no existe.",
            )
          : tri(
              lang,
              "Não foi removido. Tente de novo.",
              "Not removed. Try again.",
              "No se quitó. Inténtalo de nuevo.",
            ),
      );
      return false;
    }
    setReason("");
    onRemoved?.();
    if (afterRemove) router.replace(afterRemove);
    router.refresh();
    return true;
  }

  return { reason, setReason, pending, error, setError, remove };
}

type StaffRemoval = ReturnType<typeof useStaffRemoval>;

/** The reason, the saved reasons a tap away, and what went wrong. */
function StaffRemoveFields({
  removal,
  lang,
}: {
  removal: StaffRemoval;
  lang: UiLang;
}) {
  const fieldId = useId();
  const { reason, setReason, error } = removal;
  return (
    <>
      <label className={consoleLabelClass} htmlFor={fieldId}>
        {tri(
          lang,
          "Motivo (opcional)",
          "Reason (optional)",
          "Motivo (opcional)",
        )}
        <textarea
          id={fieldId}
          className={cn(consoleFieldClass, "text-12")}
          rows={2}
          maxLength={1000}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      </label>
      <div className="flex flex-wrap gap-1.5">
        {savedReasons("REMOVAL", lang).map((chip) => (
          <button
            key={chip}
            type="button"
            className="inline-flex min-h-8 max-w-full items-center rounded-full border border-control bg-raised px-2.5 text-left text-10 text-dim transition-colors duration-(--motion-quick) hover:border-line-strong hover:text-fg aria-pressed:border-brand/45 aria-pressed:bg-brand-wash aria-pressed:text-fg pointer-coarse:min-h-10"
            aria-pressed={reason.trim() === chip}
            data-ui
            onClick={() => setReason(chip)}
          >
            <span className="min-w-0 truncate">{chip}</span>
          </button>
        ))}
      </div>
      {error && (
        <p className="m-0 text-11 text-danger" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

function StaffRemoveControl({ compact, icon, ...target }: StaffRemoveProps) {
  const { lang } = target;
  const t = uiText(lang);
  const removal = useStaffRemoval(target);
  const { pending } = removal;
  const [open, setOpen] = useState(false);
  const { title, word, description } = staffRemoveWords(lang);

  const trigger = (
    <Popover.Trigger asChild>
      {/* `staff-remove-action` and `data-armed` are what the e2e specs
          find it by; the look is the utilities. */}
      <button
        type="button"
        className={cn(
          "staff-remove-action",
          staffRemoveClass({ compact, icon }),
        )}
        data-context-action="moderate"
        data-armed={open || undefined}
        disabled={pending}
        aria-label={icon ? word : undefined}
        data-ui
      >
        {pending ? (
          <LoaderCircle className="spin" size={icon ? 12 : 14} aria-hidden />
        ) : (
          <ShieldX size={icon ? 12 : 14} aria-hidden />
        )}
        {icon ? null : compact ? word : title}
      </button>
    </Popover.Trigger>
  );

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        setOpen(next);
        if (!next) removal.setError(null);
      }}
    >
      {icon ? <Tooltip label={word}>{trigger}</Tooltip> : trigger}
      <Popover.Portal>
        <Popover.Content
          align="end"
          className={menuPanelClass(
            "grid w-[min(340px,calc(100vw-24px))] gap-3 p-3.5",
          )}
          data-staff-remove-popover
        >
          <Popover.Title className="m-0 text-13 font-[640] text-fg">
            {title}
          </Popover.Title>
          <Popover.Description className="m-0 -mt-2 text-11 leading-normal text-muted">
            {description}
          </Popover.Description>
          <StaffRemoveFields removal={removal} lang={lang} />
          <div className="flex justify-end gap-2">
            <Popover.Close
              className={consoleButtonClass({ tone: "quiet" })}
              disabled={pending}
              data-ui
            >
              {t.cancel}
            </Popover.Close>
            <button
              type="button"
              className={consoleButtonClass({ tone: "danger" })}
              disabled={pending}
              data-ui
              onClick={async () => {
                if (await removal.remove()) setOpen(false);
              }}
            >
              {pending && (
                <LoaderCircle className="spin" size={13} aria-hidden />
              )}
              {pending ? t.removing : t.remove}
            </button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/**
 * The same confirmation as a dialog, for a post whose actions live in a
 * menu: a comment's more menu offers "Moderar" among its other rows, and
 * the menu closes as this opens, as a report's dialog opens from it. The
 * thread holds one for all its comments, so `id` is whichever one is being
 * taken down, or none while it is closed. The reader is checked where the
 * menu offers it (`useStaffRemovable`), and the route refuses anybody who
 * is not staff anyway.
 */
export function StaffRemoveDialog({
  open,
  onOpenChange,
  id,
  ...target
}: Omit<StaffRemoveTarget, "id"> & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  id: string | null;
}) {
  const { lang } = target;
  const t = uiText(lang);
  const removal = useStaffRemoval({ ...target, id: id ?? "" });
  const { pending } = removal;
  const { title, description } = staffRemoveWords(lang);
  return (
    <Dialog.Root
      open={open && id !== null}
      onOpenChange={(next) => {
        if (pending) return;
        if (!next) {
          removal.setError(null);
          removal.setReason("");
        }
        onOpenChange(next);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={dialogBackdropClass()} />
        <Dialog.Content
          className={dialogPopupClass({ size: "sm", tone: "danger" })}
          data-staff-remove-dialog
        >
          <span className={dialogMarkClass({ tone: "danger" })} aria-hidden>
            <ShieldX size={20} />
          </span>
          <div className="min-w-0">
            <Dialog.Title className={dialogTitleClass}>{title}</Dialog.Title>
            <Dialog.Description className={dialogDescriptionClass}>
              {description}
            </Dialog.Description>
          </div>
          <StaffRemoveFields removal={removal} lang={lang} />
          <footer className={dialogFooterClass}>
            <Dialog.Close
              className={dialogActionClass()}
              disabled={pending}
              data-ui
            >
              {t.cancel}
            </Dialog.Close>
            <button
              type="button"
              className={dialogActionClass({ tone: "danger" })}
              disabled={pending || id === null}
              aria-busy={pending || undefined}
              data-ui
              onClick={async () => {
                if (id !== null && (await removal.remove()))
                  onOpenChange(false);
              }}
            >
              {pending && (
                <LoaderCircle className="spin" size={15} aria-hidden />
              )}
              {pending ? t.removing : t.remove}
            </button>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
