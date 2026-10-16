"use client";

import { cva, type VariantProps } from "class-variance-authority";
import { LoaderCircle, ShieldX } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import * as Popover from "@/components/ui/popover";
import { menuPanelClass } from "@/components/ui/dropdown-menu";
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
 * Compact beside a card's or a comment's own small actions. Over a picture
 * (the screenshots gallery) or over a card that is one big link
 * (`StaffOverlay`) it sits in the top corner on a dark scrim, in colours
 * that do not change with the theme because the picture under it does not;
 * over a card it waits for the pointer, the keyboard or an open question,
 * except on a touch screen, where there is no hover to wait for.
 */
const staffRemoveVariants = cva(
  [
    "inline-flex min-h-8 items-center gap-1.5 rounded-8 border px-2.5 text-11 font-[620] whitespace-nowrap",
    "transition-[background-color,border-color,opacity] duration-(--motion-quick) ease-(--ease-out)",
    "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
    "disabled:cursor-progress disabled:opacity-60 pointer-coarse:min-h-10",
  ],
  {
    variants: {
      compact: { true: "min-h-7 px-2 text-10", false: "" },
      overlay: {
        none: "border-danger/35 bg-transparent text-danger hover:not-disabled:border-danger hover:not-disabled:bg-danger/12 data-armed:border-danger data-armed:bg-danger/18",
        always:
          "absolute top-2 right-2 z-2 border-white/22 bg-black/65 text-[#ffd9d9] backdrop-blur-[6px] hover:not-disabled:border-danger hover:not-disabled:bg-black/80 data-armed:border-danger data-armed:bg-black/80",
        hover:
          "absolute top-2 right-2 z-3 border-white/22 bg-black/65 text-[#ffd9d9] opacity-0 backdrop-blur-[6px] group-hover/staff:opacity-100 hover:not-disabled:border-danger hover:not-disabled:bg-black/80 focus-visible:opacity-100 data-armed:border-danger data-armed:bg-black/80 data-armed:opacity-100 [@media(hover:none)]:opacity-100",
      },
    },
    defaultVariants: { compact: false, overlay: "none" },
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
 * Taking somebody else's post down, as staff, wherever it is shown.
 *
 * It decides for itself whether to appear: it reads the staff flag from the
 * context the layout sets and the author from its own props, so a feed card, a
 * comment and a detail page all get the same control by rendering the same
 * component, and nothing has to be passed down through four layers of props
 * to make that happen.
 *
 * The press opens a small confirmation with an optional reason. It used to
 * be two presses and always sent no reason, so the author's notice and the
 * audit line never said why the post came down, which is the first thing an
 * appeal asks. The reasons staff write most often are a tap away.
 */
export function StaffRemove({
  kind,
  id,
  lang,
  authorId,
  afterRemove,
  onRemoved,
  compact,
  overlay,
}: {
  kind: StaffRemovableKind;
  id: string;
  lang: UiLang;
  /** The author, so staff never sees this on their own post. */
  authorId?: string | null;
  /** Where to go once it is gone, for a page that is about to not exist. */
  afterRemove?: string;
  /** For a list that can drop the row instead of reloading the page. */
  onRemoved?: () => void;
  compact?: boolean;
  /**
   * Over a picture rather than in a row of actions: "always" shown (the
   * screenshots gallery), or shown on "hover" over a linked card.
   */
  overlay?: "always" | "hover";
}) {
  const t = uiText(lang);
  const fieldId = useId();
  const { staff, viewerId } = useStaff();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!staff) return null;
  // Their own post carries the author's own controls; two removes side by
  // side, one of which writes an audit line about yourself, is noise.
  if (authorId && viewerId && authorId === viewerId) return null;

  async function remove() {
    if (pending) return;
    setPending(true);
    setError(null);
    const answer = await moderate(body(kind, id, reason.trim() || null));
    setPending(false);
    if (!answer.ok) {
      // In the popover, read out, and the control stays usable: a dropped
      // connection used to leave the button spinning and disabled for good.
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
      return;
    }
    setOpen(false);
    setReason("");
    onRemoved?.();
    if (afterRemove) router.replace(afterRemove);
    router.refresh();
  }

  const title = tri(
    lang,
    "Remover (moderação)",
    "Remove (moderation)",
    "Quitar (moderación)",
  );

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        setOpen(next);
        if (!next) setError(null);
      }}
    >
      <Popover.Trigger asChild>
        {/* `staff-remove-action` and `data-armed` are what the e2e specs
            find it by; the look is the utilities. */}
        <button
          type="button"
          className={cn(
            "staff-remove-action",
            staffRemoveClass({ compact, overlay: overlay ?? "none" }),
          )}
          data-context-action="moderate"
          data-armed={open || undefined}
          disabled={pending}
          data-ui
        >
          {pending ? (
            <LoaderCircle className="spin" size={14} aria-hidden />
          ) : (
            <ShieldX size={14} aria-hidden />
          )}
          {compact ? tri(lang, "Moderar", "Moderate", "Moderar") : title}
        </button>
      </Popover.Trigger>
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
            {tri(
              lang,
              "O autor é avisado com o motivo, e a remoção entra na auditoria.",
              "The author is notified with the reason, and the removal enters the audit log.",
              "Se avisa al autor con el motivo, y la retirada entra en la auditoría.",
            )}
          </Popover.Description>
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
              onClick={() => void remove()}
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
 * A card that is one big link, with the staff removal laid over its corner.
 *
 * A button inside a link is neither, so the control cannot live in the card.
 * For everybody who is not staff this renders the card exactly as it was,
 * with no wrapper at all, so the grids it sits in are untouched for every
 * reader but the handful who can act.
 */
export function StaffOverlay({
  kind,
  id,
  lang,
  authorId,
  children,
}: {
  kind: StaffRemovableKind;
  id: string;
  lang: UiLang;
  authorId?: string | null;
  children: React.ReactNode;
}) {
  const { staff, viewerId } = useStaff();
  if (!staff || (authorId && viewerId && authorId === viewerId))
    return <>{children}</>;
  return (
    <span className="group/staff relative block min-w-0">
      {children}
      <StaffRemove
        kind={kind}
        id={id}
        lang={lang}
        authorId={authorId}
        compact
        overlay="hover"
      />
    </span>
  );
}
