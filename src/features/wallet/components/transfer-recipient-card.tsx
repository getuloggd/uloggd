import { CalendarDays } from "lucide-react";
import { Avatar } from "@/components/shared/avatar";
import { VerifiedMark } from "@/features/profile/components/verified-badge";
import type { TransferRecipient } from "@/features/wallet/mineral-transfer";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/**
 * Who receives, as the send dialog shows them on both of its steps: the
 * picture, the name they chose, the @ nobody else can have, the badge, and
 * how long the account has existed.
 *
 * A display name is free text, so anybody can call themselves anything; the
 * @ and the account's age are what tell a lookalike from the person, and a
 * week-old copy of somebody with years on the site says so here.
 */
export function TransferRecipientCard({
  recipient,
  lang,
  large = false,
}: {
  recipient: TransferRecipient;
  lang: UiLang;
  /** The review's version: a bigger picture, the name on its own line. */
  large?: boolean;
}) {
  const since = new Date(recipient.created_at);
  const joined = Number.isNaN(since.getTime())
    ? null
    : since.toLocaleDateString(lang, { month: "long", year: "numeric" });
  return (
    <div
      className={cn(
        "flex min-w-0 items-center gap-3 rounded-12 border border-edge bg-panel",
        large ? "px-4 py-3.5" : "px-3 py-2.5",
      )}
      data-transfer-recipient={recipient.username}
    >
      <Avatar person={recipient} size={large ? "xl" : "lg"} />
      <span className="grid min-w-0 flex-1 gap-0.5">
        <strong
          className={cn(
            "flex min-w-0 items-center gap-1.5 font-semibold text-fg",
            large ? "text-16" : "text-14",
          )}
        >
          <span className="truncate">
            {recipient.display_name || `@${recipient.username}`}
          </span>
          {recipient.verified && <VerifiedMark size={large ? 18 : 16} />}
        </strong>
        <span className="truncate text-13 font-semibold text-brand-bright">
          @{recipient.username}
        </span>
        {joined && (
          <span className="flex min-w-0 items-center gap-1 text-12 text-muted">
            <CalendarDays size={12} aria-hidden className="flex-none" />
            <span className="truncate">
              {tri(
                lang,
                `No uloggd desde ${joined}`,
                `On uloggd since ${joined}`,
                `En uloggd desde ${joined}`,
              )}
            </span>
          </span>
        )}
      </span>
    </div>
  );
}

/** The card's place while the recipient is being read, at its height. */
export function TransferRecipientCardSkeleton() {
  return (
    <div
      className="flex min-w-0 items-center gap-3 rounded-12 border border-edge bg-panel px-3 py-2.5"
      aria-hidden="true"
    >
      <span className="skeleton-block size-10 flex-none rounded-full" />
      <span className="grid min-w-0 flex-1 gap-1.5">
        <span className="skeleton-block h-3.5 w-32 rounded-4" />
        <span className="skeleton-block h-3 w-24 rounded-4" />
        <span className="skeleton-block h-3 w-40 rounded-4" />
      </span>
    </div>
  );
}
