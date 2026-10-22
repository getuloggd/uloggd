"use client";

import { api, ApiError, settle } from "@/shared/api/api-client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import * as Dialog from "@/components/ui/dialog";
import { buttonClass, iconButtonClass } from "@/components/ui/button";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogFooterBarClass,
} from "@/components/ui/dialog-skin";
import { fieldClass, fieldLabelClass } from "@/components/ui/field";
import { EditorDialogHeader } from "@/components/shared/editor-dialog";
import { editorDialogClass } from "@/components/shared/editor-dialog-class";
import { EmptyState } from "@/components/shared/empty-state";
import {
  CheckCircle2,
  Gem,
  HandCoins,
  LoaderCircle,
  Minus,
  Plus,
  Send,
} from "lucide-react";
import { MineralArt } from "@/features/wallet/components/mineral-art";
import { mineralName, type MineralHolding } from "@/features/wallet/minerals";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";

/**
 * The trigger, by where it sits. On a profile, beside the follow button and
 * the profile's links, in their measure (42px, 11px type, the raised fill),
 * which `.send-minerals-trigger` drew from a stylesheet. In the wallet's
 * hero, the page's call to action, as "Nova lista" and "Publicar na
 * galeria" are: the large primary button, the whole row on a phone.
 */
const triggerClass = {
  profile:
    "inline-flex min-h-10.5 cursor-pointer items-center justify-center gap-1.75 rounded-8 border border-control bg-raised px-3 text-11 font-[580] whitespace-nowrap text-dim transition-colors duration-(--motion-quick) hover:border-brand hover:bg-hover hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright focus-visible:outline-solid",
  hero: buttonClass({
    tone: "primary",
    size: "lg",
    className: "max-sm:w-full",
  }),
} as const;

/** The dialog's body between its two bars, the part that scrolls. */
const bodyClass =
  "grid min-h-0 flex-1 content-start gap-4 overflow-y-auto overscroll-contain px-5 py-4.5";

/**
 * Sends minerals to somebody else, from their profile or their wallet.
 *
 * The balance shown is the sender's own, read with the page, and the
 * steppers stop at it. That is a courtesy rather than a control: the
 * database checks every amount again and refuses the whole transfer if any
 * of it is short, because a limit enforced in a browser is a limit the
 * browser can lift.
 *
 * All or nothing on purpose. A transfer that quietly sends the affordable half
 * would leave the sender believing something else happened.
 *
 * The body is utilities between the editors' two bars
 * (`EditorDialogHeader`, `dialogFooterBarClass`); it was a
 * `.social-editor-form` with rows from `profile.css`, in the old variables.
 */
export function SendMinerals({
  lang,
  recipientUsername,
  recipientName,
  wallet,
  variant = "profile",
}: {
  lang: UiLang;
  recipientUsername: string;
  recipientName: string;
  /** The sender's own balances, for the ceilings on each stepper. */
  wallet: MineralHolding[];
  /** Where the trigger sits: a profile's row of actions, or a hero. */
  variant?: keyof typeof triggerClass;
}) {
  const t = uiText(lang);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [amounts, setAmounts] = useState<Record<string, number>>({});
  const [note, setNote] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const spendable = wallet.filter((holding) => holding.amount > 0);
  const total = Object.values(amounts).reduce((sum, value) => sum + value, 0);

  function step(mineral: string, delta: number, ceiling: number) {
    setAmounts((current) => {
      const next = Math.min(
        ceiling,
        Math.max(0, (current[mineral] ?? 0) + delta),
      );
      return { ...current, [mineral]: next };
    });
  }

  async function send(event?: React.FormEvent) {
    event?.preventDefault();
    if (!total || pending) return;
    setPending(true);
    setError(null);
    const items = Object.fromEntries(
      Object.entries(amounts).filter(([, value]) => value > 0),
    );
    const { error: failed } = await settle(
      api.post<{ data: unknown }>("/minerals/transfers", {
        username: recipientUsername,
        items,
        note: note.trim() || null,
      }),
    );
    setPending(false);
    if (failed) {
      // The database says which mineral ran short; that message is more useful
      // than a generic failure, and it is the only place that knows.
      setError(
        failed instanceof ApiError && failed.message.startsWith("not enough")
          ? tri(
              lang,
              "Você não tem tudo isso.",
              "You do not have all of that.",
              "No tienes todo eso.",
            )
          : tri(
              lang,
              "Não foi possível enviar.",
              "Could not send.",
              "No se pudo enviar.",
            ),
      );
      return;
    }
    setSent(true);
    setAmounts({});
    setNote("");
    router.refresh();
  }

  const close = (
    <button
      type="button"
      className={dialogActionClass()}
      onClick={() => setOpen(false)}
      data-ui
    >
      {t.close}
    </button>
  );

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setError(null);
          setSent(false);
        }
      }}
    >
      <Dialog.Trigger asChild>
        <button type="button" className={triggerClass[variant]} data-ui>
          <HandCoins size={variant === "hero" ? 16 : 14} aria-hidden />
          {tri(lang, "Enviar minérios", "Send minerals", "Enviar minerales")}
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className={dialogBackdropClass()} />
        <Dialog.Content
          className={editorDialogClass({
            size: "md",
            className: "send-minerals-dialog",
          })}
          aria-describedby={undefined}
        >
          <EditorDialogHeader
            title={tri(
              lang,
              `Enviar para ${recipientName}`,
              `Send to ${recipientName}`,
              `Enviar a ${recipientName}`,
            )}
            closeLabel={t.close}
            titleClassName="wrap-break-word"
          />

          <form className="flex min-h-0 flex-1 flex-col" onSubmit={send}>
            {sent ? (
              <>
                <div className={bodyClass}>
                  <div
                    className="grid justify-items-center gap-3 py-6 text-center"
                    role="status"
                  >
                    <span
                      className="grid size-12 place-items-center rounded-12 border border-success/30 bg-success/10 text-success"
                      aria-hidden
                    >
                      <CheckCircle2 size={24} />
                    </span>
                    <p className="m-0 max-w-[320px] text-14 leading-relaxed text-pretty text-fg">
                      {tri(
                        lang,
                        "Enviado. Já está na carteira de quem recebeu.",
                        "Sent. It is already in their wallet.",
                        "Enviado. Ya está en su cartera.",
                      )}
                    </p>
                  </div>
                </div>
                <footer className={dialogFooterBarClass}>{close}</footer>
              </>
            ) : !spendable.length ? (
              <>
                <div className={bodyClass}>
                  <EmptyState
                    variant="inline"
                    icon={Gem}
                    title={tri(
                      lang,
                      "Você ainda não tem minérios para enviar.",
                      "You have no minerals to send yet.",
                      "Todavía no tienes minerales para enviar.",
                    )}
                  />
                </div>
                <footer className={dialogFooterBarClass}>{close}</footer>
              </>
            ) : (
              <>
                <div className={bodyClass}>
                  <ul className="m-0 grid min-w-0 list-none overflow-hidden rounded-12 border border-edge p-0">
                    {spendable.map((holding) => {
                      const chosen = amounts[holding.mineral] ?? 0;
                      const name = mineralName(holding.mineral, lang);
                      return (
                        <li
                          key={holding.mineral}
                          data-chosen={chosen > 0 || undefined}
                          className="flex min-w-0 items-center gap-3 bg-panel px-3 py-2.5 transition-colors duration-(--motion-quick) not-first:border-t not-first:border-line data-chosen:bg-brand-wash sm:px-3.5"
                        >
                          <MineralArt
                            mineral={holding.mineral}
                            className="size-8"
                            halo={false}
                            pixels={32}
                          />
                          <span className="grid min-w-0 flex-1 gap-0.5">
                            <strong className="truncate text-13 leading-normal font-semibold text-fg">
                              {name}
                            </strong>
                            <small className="text-12 leading-normal text-muted tabular-nums">
                              {tri(
                                lang,
                                `Você tem ${holding.amount}`,
                                `You have ${holding.amount}`,
                                `Tienes ${holding.amount}`,
                              )}
                            </small>
                          </span>
                          {/* The amount between its two buttons, on a
                              field's fill in the quieter edge of a group of
                              buttons (each rings itself on focus). 32px
                              buttons, 40px under a finger: they get tapped
                              over and over. */}
                          <span className="inline-flex flex-none items-center gap-0.5 rounded-10 border border-control bg-(--field-fill) p-0.5">
                            <button
                              type="button"
                              className={iconButtonClass({ size: "sm" })}
                              onClick={() =>
                                step(holding.mineral, -1, holding.amount)
                              }
                              disabled={chosen === 0}
                              aria-label={tri(
                                lang,
                                `Menos ${name}`,
                                `Less ${name}`,
                                `Menos ${name}`,
                              )}
                              data-ui
                            >
                              <Minus size={14} aria-hidden />
                            </button>
                            <output className="min-w-7 text-center text-13 font-semibold text-fg tabular-nums">
                              {chosen}
                            </output>
                            <button
                              type="button"
                              className={iconButtonClass({ size: "sm" })}
                              onClick={() =>
                                step(holding.mineral, 1, holding.amount)
                              }
                              disabled={chosen >= holding.amount}
                              aria-label={tri(
                                lang,
                                `Mais ${name}`,
                                `More ${name}`,
                                `Más ${name}`,
                              )}
                              data-ui
                            >
                              <Plus size={14} aria-hidden />
                            </button>
                          </span>
                        </li>
                      );
                    })}
                  </ul>

                  <label className={fieldLabelClass}>
                    {tri(lang, "Recado", "Note", "Nota")}
                    <input
                      className={fieldClass()}
                      value={note}
                      onChange={(event) => setNote(event.target.value)}
                      maxLength={140}
                      placeholder={tri(
                        lang,
                        "Opcional",
                        "Optional",
                        "Opcional",
                      )}
                    />
                  </label>

                  {error && (
                    <p className="m-0 text-12 text-danger" role="alert">
                      {error}
                    </p>
                  )}
                </div>

                <footer className={dialogFooterBarClass}>
                  <button
                    type="button"
                    className={dialogActionClass()}
                    onClick={() => setOpen(false)}
                    disabled={pending}
                    data-ui
                  >
                    {t.cancel}
                  </button>
                  <button
                    type="submit"
                    className={dialogActionClass({ tone: "primary" })}
                    disabled={!total || pending}
                    data-ui
                  >
                    {pending ? (
                      <LoaderCircle className="spin" size={15} aria-hidden />
                    ) : (
                      <Send size={15} aria-hidden />
                    )}
                    {total
                      ? tri(
                          lang,
                          `Enviar ${total}`,
                          `Send ${total}`,
                          `Enviar ${total}`,
                        )
                      : tri(lang, "Enviar", "Send", "Enviar")}
                  </button>
                </footer>
              </>
            )}
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
