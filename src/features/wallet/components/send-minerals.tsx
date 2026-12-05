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
import { LoadError } from "@/components/ui/load-error";
import {
  AlertTriangle,
  CheckCircle2,
  Gem,
  HandCoins,
  LoaderCircle,
  Minus,
  PencilLine,
  Plus,
  Send,
  ShieldCheck,
} from "lucide-react";
import { MineralArt } from "@/features/wallet/components/mineral-art";
import {
  TransferRecipientCard,
  TransferRecipientCardSkeleton,
} from "@/features/wallet/components/transfer-recipient-card";
import {
  TransferPresence,
  transferNoticeClass,
} from "@/features/wallet/components/transfer-presence";
import {
  presenceAskFrom,
  presenceBody,
  presenceReady,
  type PresenceAsk,
} from "@/features/settings/components/presence-proof";
import {
  mineralName,
  type MineralHolding,
  type MineralKind,
} from "@/features/wallet/minerals";
import {
  cleanTransferNote,
  isTransferReason,
  needsConfirmation,
  noteHasLink,
  stepperCeiling,
  TRANSFER_NOTE_MAX,
  transferRefusalText,
  type TransferPreview,
  type TransferReceipt,
} from "@/features/wallet/mineral-transfer";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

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

/** A small heading inside the body: "Minérios", "Recado". */
const partTitleClass = "m-0 text-12 font-semibold text-dim";

type Step = "choose" | "review" | "sent";

/** A fresh key for one reviewed send, so a retry of it never pays twice. */
function newRequestKey() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * Sends minerals to somebody else, from their profile or their wallet, in two
 * steps: who and what, then a review of exactly what will happen before it
 * does.
 *
 * Opening it reads who receives (their picture, their @, how long the account
 * has existed: a display name alone can be copied) and what the sender may
 * send them right now (`GET /minerals/transfers/allowance`), with the
 * sender's own balances read again beside it. The steppers stop at the
 * balance and at the ceilings; that is a courtesy rather than a control, and
 * the database checks everything again (migration 0146,
 * `docs/architecture/minerals.md`). A refusal is said in words, by its rule.
 *
 * The review shows the recipient's card, each mineral and the total, and the
 * note as it will be kept. A large send (five minerals or more, or a ruby)
 * says there that it will ask the owner to confirm it is them, and asks when
 * the server does. The review mints one request key, kept across every try
 * of that send (a lost answer, a password typed after), so the server makes
 * it once.
 *
 * All or nothing on purpose. A transfer that quietly sends the affordable half
 * would leave the sender believing something else happened.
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
  /** The sender's own balances, read with the page, until the dialog's own read. */
  wallet: MineralHolding[];
  /** Where the trigger sits: a profile's row of actions, or a hero. */
  variant?: keyof typeof triggerClass;
}) {
  const t = uiText(lang);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>("choose");
  const [preview, setPreview] = useState<TransferPreview | null>(null);
  // How long the allowance's refusal had left when it was read, in seconds.
  const [waitAtRead, setWaitAtRead] = useState<number | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [amounts, setAmounts] = useState<Partial<Record<MineralKind, number>>>(
    {},
  );
  const [note, setNote] = useState("");
  const [requestKey, setRequestKey] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ask, setAsk] = useState<PresenceAsk | null>(null);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [receipt, setReceipt] = useState<TransferReceipt | null>(null);

  const holdings = preview?.wallet ?? wallet;
  const allowance = preview?.allowance ?? null;
  const spendable = holdings.filter((holding) => holding.amount > 0);
  const chosen = Object.fromEntries(
    Object.entries(amounts).filter(([, value]) => (value ?? 0) > 0),
  ) as Partial<Record<MineralKind, number>>;
  const total = Object.values(chosen).reduce(
    (sum, value) => sum + (value ?? 0),
    0,
  );
  const noteMax = allowance?.note_max ?? TRANSFER_NOTE_MAX;
  const cleanNote = cleanTransferNote(note);
  const noteLinked = noteHasLink(cleanNote);
  const noteLong = [...cleanNote].length > noteMax;
  const confirming = allowance
    ? needsConfirmation(chosen, allowance.confirm_from)
    : false;
  const roomToday = allowance
    ? Math.min(
        allowance.per_transfer,
        allowance.day_minerals_left,
        allowance.pair_minerals_left,
      )
    : null;

  async function readPreview() {
    setPreviewFailed(false);
    const { data, error: failed } = await settle(
      api.get<{ data: TransferPreview }>(
        `/minerals/transfers/allowance?username=${encodeURIComponent(recipientUsername)}`,
      ),
    );
    if (failed || !data) {
      setPreviewFailed(true);
      return;
    }
    setPreview(data);
    const lifts = data.allowance.available_at;
    setWaitAtRead(
      lifts
        ? Math.max(60, Math.round((Date.parse(lifts) - Date.now()) / 1000))
        : null,
    );
  }

  function reset() {
    setStep("choose");
    setPreview(null);
    setPreviewFailed(false);
    setAmounts({});
    setNote("");
    setRequestKey(null);
    setError(null);
    setAsk(null);
    setPassword("");
    setCode("");
    setReceipt(null);
  }

  function stepAmount(holding: MineralHolding, delta: number) {
    setAmounts((current) => {
      const elsewhere = Object.entries(current).reduce(
        (sum, [mineral, value]) =>
          mineral === holding.mineral ? sum : sum + (value ?? 0),
        0,
      );
      const ceiling = stepperCeiling(holding.amount, elsewhere, allowance);
      const next = Math.min(
        ceiling,
        Math.max(0, (current[holding.mineral] ?? 0) + delta),
      );
      return { ...current, [holding.mineral]: next };
    });
  }

  function review() {
    if (!total || noteLinked || noteLong) return;
    setError(null);
    setAsk(null);
    setRequestKey(newRequestKey());
    setStep("review");
  }

  function edit() {
    setError(null);
    setAsk(null);
    setPassword("");
    setCode("");
    setStep("choose");
  }

  function refusalWords(failed: unknown) {
    if (!(failed instanceof ApiError)) return null;
    const reason = failed.extra?.reason;
    if (!isTransferReason(reason)) return null;
    const extra = failed.extra ?? {};
    const mineral =
      typeof extra.mineral === "string" ? (extra.mineral as MineralKind) : null;
    return transferRefusalText(reason, lang, {
      mineralName: mineral ? mineralName(mineral, lang) : null,
      retryAfter:
        typeof extra.retry_after === "number" ? extra.retry_after : null,
      availableAt:
        typeof extra.available_at === "string" ? extra.available_at : null,
      limit: typeof extra.limit === "number" ? extra.limit : null,
    });
  }

  async function send(event?: React.FormEvent) {
    event?.preventDefault();
    if (!total || pending || !requestKey) return;
    if (ask && !presenceReady(ask, password, code)) return;
    setPending(true);
    setError(null);
    const { data, error: failed } = await settle(
      api.post<{ data: TransferReceipt }>("/minerals/transfers", {
        username: recipientUsername,
        items: chosen,
        note: cleanNote || null,
        request_key: requestKey,
        ...presenceBody(ask, password, code),
      }),
    );
    setPending(false);
    if (failed || !data) {
      const needed = presenceAskFrom(failed);
      if (needed) {
        setAsk(needed);
        if (needed.need === "password" && needed.wrong) setPassword("");
        return;
      }
      if (
        failed instanceof ApiError &&
        failed.extra?.reason === "request_key_reused"
      )
        setRequestKey(newRequestKey());
      setError(
        refusalWords(failed) ??
          tri(
            lang,
            "Não foi possível enviar. Nada saiu da sua carteira.",
            "Could not send. Nothing left your wallet.",
            "No se pudo enviar. Nada salió de tu cartera.",
          ),
      );
      return;
    }
    setReceipt(data);
    setStep("sent");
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

  const recipient = preview?.recipient ?? null;
  const shownName = recipient
    ? recipient.display_name || `@${recipient.username}`
    : recipientName;
  const blocked = allowance?.reason ?? null;

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        setOpen(next);
        if (next) {
          reset();
          void readPreview();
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
          data-step={step}
        >
          <EditorDialogHeader
            kicker={
              step === "review"
                ? tri(lang, "Revisar envio", "Review", "Revisar envío")
                : step === "choose"
                  ? tri(
                      lang,
                      "Enviar minérios",
                      "Send minerals",
                      "Enviar minerales",
                    )
                  : undefined
            }
            title={
              step === "sent"
                ? tri(lang, "Enviado", "Sent", "Enviado")
                : tri(
                    lang,
                    `Enviar para ${shownName}`,
                    `Send to ${shownName}`,
                    `Enviar a ${shownName}`,
                  )
            }
            closeLabel={t.close}
            disabled={pending}
            titleClassName="wrap-break-word"
          />

          <form
            className="flex min-h-0 flex-1 flex-col"
            onSubmit={
              step === "review"
                ? send
                : (event) => {
                    event.preventDefault();
                    review();
                  }
            }
          >
            {step === "sent" && receipt ? (
              <>
                <div className={bodyClass}>
                  <div
                    className="grid justify-items-center gap-3 py-4 text-center"
                    role="status"
                  >
                    <span
                      className="grid size-12 place-items-center rounded-12 border border-success/30 bg-success/10 text-success"
                      aria-hidden
                    >
                      <CheckCircle2 size={24} />
                    </span>
                    <p className="m-0 max-w-[340px] text-14 leading-relaxed text-pretty text-fg">
                      {receipt.replayed
                        ? tri(
                            lang,
                            "Esse envio já tinha sido feito, e só uma vez. Nada saiu duas vezes da sua carteira.",
                            "This send had already gone through, once. Nothing left your wallet twice.",
                            "Este envío ya se había hecho, una sola vez. Nada salió dos veces de tu cartera.",
                          )
                        : tri(
                            lang,
                            `Enviado. ${shownName} vai encontrar um presente na carteira.`,
                            `Sent. ${shownName} will find a gift in their wallet.`,
                            `Enviado. ${shownName} encontrará un regalo en su cartera.`,
                          )}
                    </p>
                    <ul className="m-0 flex list-none flex-wrap justify-center gap-2 p-0">
                      {Object.entries(chosen).map(([mineral, amount]) => (
                        <li
                          key={mineral}
                          className="inline-flex items-center gap-1.5 rounded-full bg-inset py-1 pr-3 pl-1.5 text-13 font-semibold text-fg tabular-nums"
                        >
                          <MineralArt
                            mineral={mineral as MineralKind}
                            className="size-6"
                            halo={false}
                            pixels={24}
                          />
                          {amount}
                          <span className="sr-only">
                            {mineralName(mineral as MineralKind, lang)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
                <footer className={dialogFooterBarClass}>{close}</footer>
              </>
            ) : step === "review" && recipient ? (
              <>
                <div className={bodyClass}>
                  <TransferRecipientCard
                    recipient={recipient}
                    lang={lang}
                    large
                  />
                  <section
                    className="grid gap-2"
                    aria-labelledby="transfer-review-items"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <h3 id="transfer-review-items" className={partTitleClass}>
                        {tri(lang, "Minérios", "Minerals", "Minerales")}
                      </h3>
                      <button
                        type="button"
                        className={buttonClass({ tone: "quiet", size: "sm" })}
                        onClick={edit}
                        disabled={pending}
                        data-ui
                      >
                        <PencilLine size={14} aria-hidden />
                        {t.change}
                      </button>
                    </div>
                    <ul className="m-0 grid list-none overflow-hidden rounded-12 border border-edge p-0">
                      {Object.entries(chosen).map(([mineral, amount]) => (
                        <li
                          key={mineral}
                          className="flex min-w-0 items-center gap-3 bg-panel px-3 py-2.5 not-first:border-t not-first:border-line"
                        >
                          <MineralArt
                            mineral={mineral as MineralKind}
                            className="size-7"
                            halo={false}
                            pixels={28}
                          />
                          <span className="min-w-0 flex-1 truncate text-13 font-semibold text-fg">
                            {mineralName(mineral as MineralKind, lang)}
                          </span>
                          <span className="text-14 font-semibold text-fg tabular-nums">
                            {amount}
                          </span>
                        </li>
                      ))}
                      <li className="flex items-center justify-between gap-3 border-t border-line bg-inset px-3 py-2.5 text-13 font-semibold text-fg">
                        <span>{tri(lang, "Total", "Total", "Total")}</span>
                        <span className="tabular-nums">
                          {tri(
                            lang,
                            `${total} ${total === 1 ? "minério" : "minérios"}`,
                            `${total} ${total === 1 ? "mineral" : "minerals"}`,
                            `${total} ${total === 1 ? "mineral" : "minerales"}`,
                          )}
                        </span>
                      </li>
                    </ul>
                  </section>
                  {cleanNote && (
                    <section
                      className="grid gap-2"
                      aria-labelledby="transfer-review-note"
                    >
                      <h3 id="transfer-review-note" className={partTitleClass}>
                        {tri(lang, "Recado", "Message", "Mensaje")}
                      </h3>
                      <blockquote className="m-0 rounded-10 border border-line bg-inset px-3 py-2.5 text-13 leading-normal wrap-break-word text-fg">
                        {cleanNote}
                      </blockquote>
                    </section>
                  )}
                  <p className="m-0 text-12 leading-normal text-pretty text-muted">
                    {tri(
                      lang,
                      "Um envio não pode ser desfeito. Os minérios saem da sua carteira na hora.",
                      "A send cannot be undone. The minerals leave your wallet at once.",
                      "Un envío no se puede deshacer. Los minerales salen de tu cartera al instante.",
                    )}
                  </p>
                  {confirming && !ask && (
                    <p
                      className={cn(
                        transferNoticeClass,
                        "border-line bg-inset text-dim",
                      )}
                    >
                      <ShieldCheck
                        className="mt-px flex-none text-brand-bright"
                        size={14}
                        aria-hidden
                      />
                      {tri(
                        lang,
                        "Envios a partir de 5 minérios, ou com rubi, pedem que você confirme que é você.",
                        "Sends of 5 minerals or more, or with a ruby, ask you to confirm it is you.",
                        "Los envíos de 5 minerales o más, o con rubí, piden que confirmes que eres tú.",
                      )}
                    </p>
                  )}
                  {ask && (
                    <TransferPresence
                      ask={ask}
                      lang={lang}
                      password={password}
                      code={code}
                      onPassword={setPassword}
                      onCode={setCode}
                      disabled={pending}
                    />
                  )}
                  {error && (
                    <p
                      className={cn(
                        transferNoticeClass,
                        "border-danger/30 bg-danger/10 text-danger",
                      )}
                      role="alert"
                    >
                      <AlertTriangle
                        className="mt-px flex-none"
                        size={14}
                        aria-hidden
                      />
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
                    disabled={
                      pending ||
                      ask?.need === "wait" ||
                      ask?.need === "second_factor" ||
                      (ask !== null && !presenceReady(ask, password, code))
                    }
                    data-ui
                  >
                    {pending ? (
                      <LoaderCircle className="spin" size={15} aria-hidden />
                    ) : (
                      <Send size={15} aria-hidden />
                    )}
                    {tri(
                      lang,
                      `Confirmar envio de ${total}`,
                      `Confirm sending ${total}`,
                      `Confirmar envío de ${total}`,
                    )}
                  </button>
                </footer>
              </>
            ) : previewFailed ? (
              <>
                <div className={bodyClass}>
                  <LoadError
                    lang={lang}
                    onRetry={() => void readPreview()}
                    what={tri(
                      lang,
                      "quem vai receber",
                      "who receives them",
                      "quién los recibe",
                    )}
                  />
                </div>
                <footer className={dialogFooterBarClass}>{close}</footer>
              </>
            ) : !preview ? (
              <>
                <div className={bodyClass} aria-busy="true">
                  <TransferRecipientCardSkeleton />
                  <div className="grid gap-2" aria-hidden="true">
                    <span className="skeleton-block h-3 w-20 rounded-4" />
                    <span className="skeleton-block h-28 w-full rounded-12" />
                  </div>
                </div>
                <footer className={dialogFooterBarClass}>{close}</footer>
              </>
            ) : blocked ? (
              <>
                <div className={bodyClass}>
                  <TransferRecipientCard
                    recipient={preview.recipient}
                    lang={lang}
                  />
                  <p
                    className={cn(
                      transferNoticeClass,
                      "border-line bg-inset text-dim",
                    )}
                    role="status"
                  >
                    <AlertTriangle
                      className="mt-px flex-none text-warning"
                      size={14}
                      aria-hidden
                    />
                    {transferRefusalText(blocked, lang, {
                      availableAt: preview.allowance.available_at,
                      retryAfter: waitAtRead,
                    })}
                  </p>
                </div>
                <footer className={dialogFooterBarClass}>{close}</footer>
              </>
            ) : !spendable.length ? (
              <>
                <div className={bodyClass}>
                  <TransferRecipientCard
                    recipient={preview.recipient}
                    lang={lang}
                  />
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
                  <TransferRecipientCard
                    recipient={preview.recipient}
                    lang={lang}
                  />

                  <section
                    className="grid gap-2"
                    aria-labelledby="transfer-pick"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                      <h3 id="transfer-pick" className={partTitleClass}>
                        {tri(lang, "Minérios", "Minerals", "Minerales")}
                      </h3>
                      {roomToday !== null && (
                        <span className="text-11 text-muted tabular-nums">
                          {tri(
                            lang,
                            `Até ${roomToday} agora para esta pessoa`,
                            `Up to ${roomToday} now to this person`,
                            `Hasta ${roomToday} ahora para esta persona`,
                          )}
                        </span>
                      )}
                    </div>
                    <ul className="m-0 grid min-w-0 list-none overflow-hidden rounded-12 border border-edge p-0">
                      {spendable.map((holding) => {
                        const picked = amounts[holding.mineral] ?? 0;
                        const name = mineralName(holding.mineral, lang);
                        const elsewhere = total - picked;
                        const ceiling = stepperCeiling(
                          holding.amount,
                          elsewhere,
                          allowance,
                        );
                        return (
                          <li
                            key={holding.mineral}
                            data-chosen={picked > 0 || undefined}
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
                                onClick={() => stepAmount(holding, -1)}
                                disabled={picked === 0}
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
                                {picked}
                              </output>
                              <button
                                type="button"
                                className={iconButtonClass({ size: "sm" })}
                                onClick={() => stepAmount(holding, 1)}
                                disabled={picked >= ceiling}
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
                  </section>

                  <label className={fieldLabelClass}>
                    {tri(lang, "Recado", "Message", "Mensaje")}
                    <input
                      className={fieldClass()}
                      value={note}
                      onChange={(event) => setNote(event.target.value)}
                      maxLength={noteMax + 20}
                      placeholder={tri(
                        lang,
                        "Opcional, só quem recebe vê",
                        "Optional, only they see it",
                        "Opcional, solo quien lo recibe lo ve",
                      )}
                      aria-invalid={noteLinked || noteLong || undefined}
                      aria-describedby="transfer-note-help"
                    />
                    <span
                      id="transfer-note-help"
                      className={cn(
                        "flex justify-between gap-3 text-12 font-normal",
                        noteLinked || noteLong ? "text-danger" : "text-muted",
                      )}
                      role={noteLinked || noteLong ? "alert" : undefined}
                    >
                      <span>
                        {noteLinked
                          ? tri(
                              lang,
                              "O recado não pode ter links.",
                              "The message cannot have links.",
                              "El mensaje no puede tener enlaces.",
                            )
                          : tri(
                              lang,
                              "Uma linha, sem links.",
                              "One line, no links.",
                              "Una línea, sin enlaces.",
                            )}
                      </span>
                      <span className="tabular-nums">
                        {[...cleanNote].length}/{noteMax}
                      </span>
                    </span>
                  </label>
                </div>

                <footer className={dialogFooterBarClass}>
                  <button
                    type="button"
                    className={dialogActionClass()}
                    onClick={() => setOpen(false)}
                    data-ui
                  >
                    {t.cancel}
                  </button>
                  <button
                    type="submit"
                    className={dialogActionClass({ tone: "primary" })}
                    disabled={!total || noteLinked || noteLong}
                    data-ui
                  >
                    {tri(lang, "Revisar", "Review", "Revisar")}
                    {total > 0 && (
                      <span className="tabular-nums">
                        {tri(lang, `(${total})`, `(${total})`, `(${total})`)}
                      </span>
                    )}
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
