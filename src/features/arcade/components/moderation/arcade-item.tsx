"use client";

import {
  Check,
  Hand,
  LoaderCircle,
  MonitorX,
  Play,
  RefreshCw,
  ShieldCheck,
  Undo2,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type Ref,
} from "react";
import { LoadError } from "@/components/ui/load-error";
import { statusPillClass } from "@/components/ui/status-pill";
import { Checkbox } from "@/components/ui/checkbox";
import {
  ARCADE_CHECKLIST,
  ARCADE_REVIEW_REASONS,
  type ArcadeClaimResult,
  type ArcadeItemKind,
  type ArcadeReviewItem,
  type ArcadeReviewReason,
  type ArcadeStaffCheckResult,
  type UrlCheck,
} from "@/features/arcade/contracts";
import { arcadeReviewHref } from "@/features/arcade/arcade-links";
import { ArcadeIcon } from "@/features/arcade/components/common/arcade-icon";
import { ArcadePlayAnchor } from "@/features/arcade/components/common/play-anchor";
import { arcadeAsciiHost } from "@/features/arcade/components/common/urls";
import {
  consoleButtonClass,
  consoleEyebrowClass,
  consoleFieldClass,
  consoleLabelClass,
} from "@/features/moderation/components/console-classes";
import { ModerationTime } from "@/features/moderation/components/moderation-time";
import { useNow } from "@/shared/hooks/use-now";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { calendarDate } from "@/shared/utils/dates";
import { cn } from "@/shared/utils/utils";
import {
  ArcadeSignInAgain,
  signInNeedFor,
  type SignInNeed,
} from "../portal/sign-in-again";
import {
  arcadeStatusLabel,
  arcadeStatusTone,
  checklistLabel,
  releaseStatusLabel,
  reviewReasonLabel,
} from "./arcade-labels";
import {
  arcadeAct,
  arcadeFailure,
  readArcadeItem,
  type ArcadeAnswer,
  type ArcadeFailure,
} from "./arcade-request";
import { ArcadeTimeline } from "./arcade-timeline";
import { CheckDiff } from "./check-diff";
import { CheckDetails, DataEventsGate } from "./check-result";
import { ListingDiff } from "./listing-diff";
import {
  NetworkFacts,
  PublisherFacts,
  ReleaseFacts,
  ThirdParties,
} from "./release-facts";
import {
  REVIEW_PLAY_SECONDS,
  approveBlock,
  approveBlockText,
  checklistBody,
  clockText,
  isDesktopChromium,
  playSecondsLeft,
  type Checklist,
} from "./review-rules";

/**
 * The review page for this item. It carries the item (`release:<id>` or
 * `rereview:<app>`) so that closing the game returns to this review in the
 * console rather than to the top of the queue; the path is the one the
 * proxy pins, and the page reads the item only to build its way out.
 */
export function reviewPlayHref(
  lang: string,
  releaseId: string,
  kind: ArcadeItemKind,
  id: string,
) {
  return `${arcadeReviewHref(lang, releaseId)}?${new URLSearchParams({ item: `${kind}:${id}` })}`;
}

/** What the queue row already said about the item, drawn before the read. */
export type ArcadeItemSummary = {
  name: string;
  icon_url: string | null;
  number: number | null;
};

/** The browser's own hints, where it gives them (Chromium does). */
type BrowserNavigator = Navigator & {
  userAgentData?: { mobile?: boolean; brands?: { brand: string }[] };
};

/** The browser does not change under a page: nothing to listen to. */
function subscribeNothing() {
  return () => {};
}

/** How often a held review is read again while the persona play counts up. */
const PLAY_POLL_MS = 15_000;

export function itemKindLabel(
  kind: ArcadeItemKind,
  number: number | null | undefined,
  lang: UiLang,
) {
  switch (kind) {
    case "release":
      return typeof number === "number"
        ? tri(
            lang,
            `Lançamento ${number}`,
            `Release ${number}`,
            `Lanzamiento ${number}`,
          )
        : tri(lang, "Lançamento", "Release", "Lanzamiento");
    case "listing":
      return typeof number === "number"
        ? tri(
            lang,
            `Página da loja, revisão ${number}`,
            `Store page, revision ${number}`,
            `Página de la tienda, revisión ${number}`,
          )
        : tri(lang, "Página da loja", "Store page", "Página de la tienda");
    default:
      return tri(lang, "Re-revisão", "Re-review", "Nueva revisión");
  }
}

function Section({
  title,
  children,
  id,
}: {
  title: string;
  children: ReactNode;
  id: string;
}) {
  return (
    <section className="grid min-w-0 gap-3" aria-labelledby={id}>
      <h3 id={id} className={cn(consoleEyebrowClass, "m-0")}>
        {title}
      </h3>
      {children}
    </section>
  );
}

/**
 * Whether the network denylist marks the release's host (0131): `deny`
 * when an entry refuses it, which an approval meets as `url_denied`; `flag`
 * when entries only ask a person to weigh it; null when none matches.
 */
export function networkMark(network: ArcadeReviewItem["network"]) {
  const flags = network?.flags ?? [];
  if (flags.some((flag) => flag.action === "deny")) return "deny" as const;
  return flags.length ? ("flag" as const) : null;
}

/**
 * One review, in full, and the decision about it.
 *
 * The reviewer claims it (two hours, a fresh persona), plays it as that
 * persona in a separate full page ("Jogar como revisor"), ticks the
 * checklist and decides. Aprovar runs a fresh check first and is ready only
 * after three minutes of persona play in this claim; the counter is read
 * again while the play goes on in the other tab. Recusar takes the canned
 * reasons, a note the developer reads and a note only staff read. Every
 * refusal from the database is said in its own words, a passkey refusal
 * with the way to sign in with one. Who publishes and what is known of the
 * host's network and domain (0131) sit beside the release.
 */
export function ArcadeItem({
  lang,
  kind,
  id,
  summary,
  onDecided,
  closeControl,
  headingRef,
}: {
  lang: UiLang;
  kind: ArcadeItemKind;
  id: string;
  summary: ArcadeItemSummary | null;
  /** The item left the queue: decided, or released by this reviewer. */
  onDecided: () => void;
  closeControl?: ReactNode;
  headingRef?: Ref<HTMLHeadingElement>;
}) {
  const [item, setItem] = useState<ArcadeReviewItem | null>(null);
  const [loadFailure, setLoadFailure] = useState<ArcadeFailure | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [need, setNeed] = useState<SignInNeed | null>(null);
  const [checked, setChecked] = useState<Checklist>({});
  const [reasons, setReasons] = useState<ArcadeReviewReason[]>([]);
  const [noteToDeveloper, setNoteToDeveloper] = useState("");
  const [staffNote, setStaffNote] = useState("");
  const [freshCheck, setFreshCheck] = useState<UrlCheck | null>(null);
  const titleId = `arcade-item-${kind}-${id}`;

  const apply = useCallback((answer: ArcadeAnswer<ArcadeReviewItem> | null) => {
    if (!answer) return;
    if (answer.ok) {
      setItem(answer.data);
      setLoadFailure(null);
    } else setLoadFailure(answer);
  }, []);
  const load = useCallback(
    async () => apply(await readArcadeItem(kind, id).catch(() => null)),
    [apply, kind, id],
  );

  useEffect(() => {
    const controller = new AbortController();
    void readArcadeItem(kind, id, controller.signal)
      .catch(() => null)
      .then((answer) => apply(answer));
    return () => controller.abort();
  }, [apply, kind, id]);

  const chromium = useSyncExternalStore(
    subscribeNothing,
    () => isDesktopChromium(navigator as BrowserNavigator),
    () => true,
  );

  // While the persona play counts up, in another window or after the review
  // page in this tab, read the claim again now and then, and whenever this
  // page comes back into view: focused, shown again in its tab, or restored
  // from the browser's back and forward cache when the review page closes.
  const claim = item?.claim ?? null;
  const counting =
    Boolean(claim?.mine) &&
    kind !== "listing" &&
    playSecondsLeft(claim?.played_seconds) > 0;
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });
  useEffect(() => {
    if (!counting) return;
    const read = () => void loadRef.current();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") read();
    }, PLAY_POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") read();
    };
    window.addEventListener("focus", read);
    window.addEventListener("pageshow", read);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", read);
      window.removeEventListener("pageshow", read);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [counting]);

  function failed(answer: ArcadeFailure) {
    setNeed(signInNeedFor(answer.reason));
    setError(arcadeFailure(answer, lang));
  }

  async function run(name: string, work: () => Promise<void>) {
    if (pending) return;
    setPending(name);
    setError(null);
    setNeed(null);
    try {
      await work();
    } finally {
      setPending(null);
    }
  }

  const release = item?.release ?? null;
  const listing = item?.listing ?? null;
  const checks = item?.checks ?? [];
  const latest = freshCheck ?? checks[0] ?? null;
  const block = item ? approveBlock(item, checked) : "claim";
  const played = claim?.played_seconds ?? 0;

  const claimReview = () =>
    run("claim", async () => {
      const answer = await arcadeAct<ArcadeClaimResult>({
        do: "arcade_claim",
        item_kind: kind,
        target: id,
      });
      if (!answer.ok) return failed(answer);
      // The claim is shown from its own answer at once (with the play it
      // already counts, when the reviewer claims again), then read in full.
      const claimed = answer.data;
      setItem((current) =>
        current
          ? {
              ...current,
              claim: {
                claimed_until: claimed.claimed_until,
                mine: true,
                persona: claimed.persona,
                played_seconds: claimed.played_seconds,
              },
            }
          : current,
      );
      await load();
    });

  const releaseClaim = () =>
    run("release", async () => {
      const answer = await arcadeAct({
        do: "arcade_release_claim",
        item_kind: kind,
        target: id,
      });
      if (!answer.ok) return failed(answer);
      await load();
    });

  const staffCheck = () =>
    run("check", async () => {
      if (!item || !release) return;
      const answer = await arcadeAct<ArcadeStaffCheckResult>({
        do: "arcade_check",
        app_id: item.app_id,
        release_id: release.id,
        kind: "staff",
      });
      if (!answer.ok) return failed(answer);
      if (answer.data.check) setFreshCheck(answer.data.check);
    });

  /**
   * A check run now, before a decision that certifies one (`approval` for a
   * release, `staff` for a re-review): the database certifies the newest
   * check, and only one this reviewer ran. Null, with the reason said, when
   * there is none to certify.
   */
  async function freshCheckFor(
    releaseId: string,
    checkKind: "approval" | "staff",
  ) {
    if (!item) return null;
    const check = await arcadeAct<ArcadeStaffCheckResult>({
      do: "arcade_check",
      app_id: item.app_id,
      release_id: releaseId,
      kind: checkKind,
    });
    if (!check.ok) {
      failed(check);
      return null;
    }
    const fresh = check.data.check;
    if (!fresh) {
      setError(
        tri(
          lang,
          "A verificação não terminou a tempo. Tente aprovar de novo.",
          "The check did not finish in time. Try approving again.",
          "La verificación no terminó a tiempo. Intenta aprobar de nuevo.",
        ),
      );
      return null;
    }
    setFreshCheck(fresh);
    if (!fresh.passed) {
      setError(
        kind === "rereview"
          ? tri(
              lang,
              "A verificação de agora falhou, então a re-revisão não pode passar. Veja o que ela encontrou abaixo.",
              "The check just now failed, so the re-review cannot pass. See what it found below.",
              "La verificación de ahora falló, así que la nueva revisión no puede aprobarse. Mira lo que encontró abajo.",
            )
          : tri(
              lang,
              "A verificação de agora falhou, então o lançamento não pode ser aprovado. Veja o que ela encontrou abaixo.",
              "The check just now failed, so the release cannot be approved. See what it found below.",
              "La verificación de ahora falló, así que el lanzamiento no puede aprobarse. Mira lo que encontró abajo.",
            ),
      );
      return null;
    }
    return fresh;
  }

  const approve = () =>
    run("approve", async () => {
      if (!item) return;
      const notes = {
        note_to_developer: noteToDeveloper.trim() || null,
        staff_note: staffNote.trim() || null,
      };
      if (kind === "listing") {
        if (!listing) return;
        const answer = await arcadeAct({
          do: "arcade_decide_listing",
          listing_id: listing.id,
          decision: "approved",
          reasons: [],
          ...notes,
        });
        if (!answer.ok) return failed(answer);
        return onDecided();
      }
      if (kind === "rereview") {
        // A pass certifies the live release's newest check, which must be a
        // staff check of this reviewer's: run one now, so what is
        // certified is what the reviewer just saw.
        if (!release || !(await freshCheckFor(release.id, "staff"))) return;
        const answer = await arcadeAct({
          do: "arcade_decide_rereview",
          app_id: item.app_id,
          decision: "passed",
          reasons: [],
          ...notes,
          checklist: checklistBody(checked),
        });
        if (!answer.ok) return failed(answer);
        return onDecided();
      }
      if (!release) return;
      // A fresh check first: approval records the passing check, the hash it
      // saw and the network fingerprint, and a stale one is refused.
      const fresh = await freshCheckFor(release.id, "approval");
      if (!fresh) return;
      const answer = await arcadeAct({
        do: "arcade_decide_release",
        release_id: release.id,
        decision: "approved",
        reasons: [],
        ...notes,
        checklist: checklistBody(checked),
        check_id: fresh.id,
      });
      if (!answer.ok) return failed(answer);
      onDecided();
    });

  const reject = () =>
    run("reject", async () => {
      if (!item) return;
      const notes = {
        note_to_developer: noteToDeveloper.trim() || null,
        staff_note: staffNote.trim() || null,
      };
      const answer =
        kind === "listing" && listing
          ? await arcadeAct({
              do: "arcade_decide_listing",
              listing_id: listing.id,
              decision: "rejected",
              reasons,
              ...notes,
            })
          : kind === "rereview"
            ? await arcadeAct({
                do: "arcade_decide_rereview",
                app_id: item.app_id,
                decision: "suspended",
                reasons,
                ...notes,
                checklist: checklistBody(checked),
              })
            : release
              ? await arcadeAct({
                  do: "arcade_decide_release",
                  release_id: release.id,
                  decision: "rejected",
                  reasons,
                  ...notes,
                  checklist: checklistBody(checked),
                  check_id: null,
                })
              : null;
      if (!answer) return;
      if (!answer.ok) return failed(answer);
      onDecided();
    });

  const name = listing?.name ?? summary?.name ?? item?.slug ?? "";
  const icon =
    listing?.media.find((one) => one.kind === "icon")?.image_url ??
    summary?.icon_url ??
    null;
  const number =
    kind === "release"
      ? (release?.number ?? summary?.number)
      : kind === "listing"
        ? (listing?.number ?? summary?.number)
        : null;

  const mark = networkMark(item?.network ?? null);

  const spin = (name: string, icon: ReactNode) =>
    pending === name ? (
      <LoaderCircle className="spin" size={14} aria-hidden />
    ) : (
      icon
    );

  return (
    <article
      className="flex min-h-0 min-w-0 flex-1 flex-col"
      aria-labelledby={titleId}
      data-arcade-item={`${kind}:${id}`}
    >
      <header className="flex-none border-b border-line px-4 pt-3 pb-3.5 sm:px-5">
        <div className="flex min-h-9 min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-12 text-muted">
          <span>{itemKindLabel(kind, number, lang)}</span>
          {item && (
            <span
              className={statusPillClass({
                tone: arcadeStatusTone(item.status),
              })}
            >
              {arcadeStatusLabel(item.status, lang)}
            </span>
          )}
          {release && kind === "release" && (
            <span className={statusPillClass()}>
              {releaseStatusLabel(release.status, lang)}
            </span>
          )}
          {mark && (
            <span
              className={statusPillClass({
                tone: mark === "deny" ? "danger" : "warning",
              })}
              data-network-mark={mark}
            >
              {mark === "deny"
                ? tri(lang, "Rede recusada", "Network denied", "Red rechazada")
                : tri(lang, "Rede marcada", "Network flagged", "Red marcada")}
            </span>
          )}
          {closeControl && (
            <span className="ml-auto flex-none">{closeControl}</span>
          )}
        </div>
        <div className="mt-1.5 flex min-w-0 items-center gap-3">
          <ArcadeIcon src={icon} size={40} />
          <div className="grid min-w-0 gap-0.5">
            <h2
              id={titleId}
              ref={headingRef}
              tabIndex={-1}
              className="m-0 truncate text-17 leading-snug font-semibold text-fg outline-none"
            >
              {name || "?"}
            </h2>
            <span className="truncate text-12 text-muted">
              {item ? `arcade/${item.slug}` : ""}
              {item?.developer.username && ` · @${item.developer.username}`}
            </span>
          </div>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {loadFailure && !item ? (
          <div className="p-4 sm:p-5">
            <LoadError
              lang={lang}
              message={arcadeFailure(loadFailure, lang)}
              onRetry={() => void load()}
            />
          </div>
        ) : !item ? (
          <ItemPlaceholder />
        ) : (
          <div className="grid min-w-0 content-start gap-6 px-4 py-4 sm:px-5">
            {kind === "rereview" && item.rereview && (
              <RereviewReason rereview={item.rereview} lang={lang} />
            )}
            {!chromium && kind !== "listing" && (
              <p
                className="m-0 flex items-start gap-2 rounded-8 border border-warning/30 bg-warning/6 px-3.5 py-3 text-12 leading-relaxed text-fg"
                role="note"
              >
                <MonitorX
                  size={15}
                  className="mt-px flex-none text-warning"
                  aria-hidden
                />
                <span>
                  {tri(
                    lang,
                    "Revise no Chromium de computador, numa janela anônima nova e pela VPN. Em outros navegadores o jogo pode dividir o processo com esta página.",
                    "Review in desktop Chromium, in a fresh incognito window and through the VPN. In other browsers the game can share this page's process.",
                    "Revisa en Chromium de escritorio, en una ventana de incógnito nueva y por la VPN. En otros navegadores el juego puede compartir el proceso con esta página.",
                  )}
                </span>
              </p>
            )}

            <ClaimPanel
              lang={lang}
              kind={kind}
              item={item}
              played={played}
              pending={pending}
              onClaim={claimReview}
              onRelease={releaseClaim}
            />

            {item.publisher && (
              <Section
                id={`${titleId}-publisher`}
                title={tri(lang, "Quem publica", "Publisher", "Quién publica")}
              >
                <PublisherFacts
                  publisher={item.publisher}
                  username={item.developer.username}
                  lang={lang}
                />
              </Section>
            )}

            {(kind === "release" || kind === "rereview") && release && (
              <Section
                id={`${titleId}-release`}
                title={tri(
                  lang,
                  "O lançamento",
                  "The release",
                  "El lanzamiento",
                )}
              >
                <ReleaseFacts release={release} lang={lang} />
                <ThirdParties
                  declared={release.third_parties}
                  detected={item.detected_origins}
                  trackers={latest?.signals.tracker_origins ?? []}
                  lang={lang}
                />
              </Section>
            )}

            {(kind === "release" || kind === "rereview") && item.network && (
              <Section
                id={`${titleId}-network`}
                title={tri(
                  lang,
                  "Rede e domínio",
                  "Network and domain",
                  "Red y dominio",
                )}
              >
                <NetworkFacts
                  network={item.network}
                  host={release ? arcadeAsciiHost(release.entry_url) : null}
                  lang={lang}
                />
              </Section>
            )}

            {(kind === "release" || kind === "rereview") &&
              release &&
              latest && (
                // Before the check itself: what moved since the approval is
                // what a reviewer reads first. A check run here reads it again.
                <CheckDiff
                  lang={lang}
                  releaseId={release.id}
                  refreshKey={freshCheck?.id}
                  headingId={`${titleId}-diff`}
                />
              )}

            {(kind === "release" || kind === "rereview") && (
              <Section
                id={`${titleId}-check`}
                title={tri(lang, "Verificação", "Check", "Verificación")}
              >
                {release && (
                  <DataEventsGate
                    check={release.data_events_check}
                    lang={lang}
                  />
                )}
                {latest ? (
                  <CheckDetails check={latest} lang={lang} staff />
                ) : (
                  <p className="m-0 text-12 text-muted">
                    {tri(
                      lang,
                      "Nenhuma verificação ainda.",
                      "No check yet.",
                      "Ninguna verificación aún.",
                    )}
                  </p>
                )}
                {release && (
                  <button
                    type="button"
                    className={consoleButtonClass({
                      size: "sm",
                      className: "justify-self-start",
                    })}
                    disabled={Boolean(pending)}
                    data-ui
                    onClick={() => void staffCheck()}
                  >
                    {spin("check", <RefreshCw size={13} aria-hidden />)}
                    {tri(
                      lang,
                      "Verificar agora",
                      "Check now",
                      "Verificar ahora",
                    )}
                  </button>
                )}
              </Section>
            )}

            {kind === "listing" && listing && (
              <Section
                id={`${titleId}-listing`}
                title={tri(
                  lang,
                  "A página da loja, campo a campo",
                  "The store page, field by field",
                  "La página de la tienda, campo por campo",
                )}
              >
                <ListingDiff
                  listing={listing}
                  previous={item.previous_listing}
                  lang={lang}
                />
              </Section>
            )}

            {item.claim?.mine && (
              <Section
                id={`${titleId}-decision`}
                title={tri(lang, "Decisão", "Decision", "Decisión")}
              >
                {kind !== "listing" && (
                  <fieldset className="m-0 grid min-w-0 gap-2 border-0 p-0">
                    <legend className="mb-2 text-12 font-semibold text-dim">
                      {tri(
                        lang,
                        "Lista de verificação",
                        "Checklist",
                        "Lista de verificación",
                      )}
                    </legend>
                    {ARCADE_CHECKLIST.map((key) => (
                      <label
                        key={key}
                        className="flex min-w-0 cursor-pointer items-start gap-2.5 text-13 leading-normal text-fg"
                      >
                        <Checkbox
                          checked={checked[key] === true}
                          onCheckedChange={(value) =>
                            setChecked((current) => ({
                              ...current,
                              [key]: value === true,
                            }))
                          }
                          className="mt-0.5 flex-none"
                        />
                        <span className="min-w-0">
                          {checklistLabel(key, lang)}
                        </span>
                      </label>
                    ))}
                  </fieldset>
                )}

                <fieldset className="m-0 grid min-w-0 gap-2 border-0 p-0">
                  <legend className="mb-2 text-12 font-semibold text-dim">
                    {tri(
                      lang,
                      "Motivos para recusar",
                      "Reasons to reject",
                      "Motivos para rechazar",
                    )}
                  </legend>
                  <div className="flex min-w-0 flex-wrap gap-1.5">
                    {ARCADE_REVIEW_REASONS.map((reason) => {
                      const on = reasons.includes(reason);
                      return (
                        <button
                          key={reason}
                          type="button"
                          aria-pressed={on}
                          className={cn(
                            "inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-12 font-medium transition-colors duration-(--motion-quick) pointer-coarse:min-h-10",
                            "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
                            on
                              ? "border-danger/50 bg-danger/12 text-fg"
                              : "border-control bg-raised text-dim hover:border-line-strong hover:text-fg",
                          )}
                          data-ui
                          onClick={() =>
                            setReasons((current) =>
                              on
                                ? current.filter((one) => one !== reason)
                                : [...current, reason],
                            )
                          }
                        >
                          {on && <Check size={12} aria-hidden />}
                          {reviewReasonLabel(reason, lang)}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>

                <label className={consoleLabelClass}>
                  {tri(
                    lang,
                    "Nota para o desenvolvedor",
                    "Note to the developer",
                    "Nota para el desarrollador",
                  )}
                  <textarea
                    className={consoleFieldClass}
                    value={noteToDeveloper}
                    maxLength={2000}
                    onChange={(event) => setNoteToDeveloper(event.target.value)}
                  />
                </label>
                <label className={consoleLabelClass}>
                  {tri(
                    lang,
                    "Nota interna (só a equipe vê)",
                    "Internal note (staff only)",
                    "Nota interna (solo el equipo)",
                  )}
                  <textarea
                    className={consoleFieldClass}
                    value={staffNote}
                    maxLength={2000}
                    onChange={(event) => setStaffNote(event.target.value)}
                  />
                </label>

                {block && (
                  <p
                    className="m-0 text-12 leading-normal text-muted"
                    role="status"
                  >
                    {approveBlockText(block, played, lang)}
                  </p>
                )}
                {error && (
                  <p
                    className="m-0 text-12 leading-normal text-danger"
                    role="alert"
                  >
                    {error}
                  </p>
                )}
                {need && <ArcadeSignInAgain lang={lang} need={need} />}

                <div className="flex min-w-0 flex-wrap gap-2">
                  <button
                    type="button"
                    className={consoleButtonClass({ tone: "solid" })}
                    disabled={Boolean(pending) || block !== null}
                    data-ui
                    data-arcade-approve
                    onClick={() => void approve()}
                  >
                    {spin("approve", <ShieldCheck size={14} aria-hidden />)}
                    {kind === "rereview"
                      ? tri(
                          lang,
                          "Aprovar re-revisão",
                          "Pass the re-review",
                          "Aprobar nueva revisión",
                        )
                      : tri(lang, "Aprovar", "Approve", "Aprobar")}
                  </button>
                  <button
                    type="button"
                    className={consoleButtonClass({ tone: "danger" })}
                    disabled={Boolean(pending) || reasons.length === 0}
                    data-ui
                    onClick={() => void reject()}
                  >
                    {spin("reject", <X size={14} aria-hidden />)}
                    {kind === "rereview"
                      ? tri(
                          lang,
                          "Suspender o jogo",
                          "Suspend the game",
                          "Suspender el juego",
                        )
                      : tri(lang, "Recusar", "Reject", "Rechazar")}
                  </button>
                </div>
              </Section>
            )}

            {!item.claim?.mine && error && (
              <div className="grid gap-2">
                <p
                  className="m-0 text-12 leading-normal text-danger"
                  role="alert"
                >
                  {error}
                </p>
                {need && <ArcadeSignInAgain lang={lang} need={need} />}
              </div>
            )}

            <Section
              id={`${titleId}-timeline`}
              title={tri(
                lang,
                "Histórico do jogo",
                "The game's timeline",
                "Historial del juego",
              )}
            >
              <ArcadeTimeline events={item.timeline} lang={lang} staff />
            </Section>
          </div>
        )}
      </div>
    </article>
  );
}

/**
 * Who holds the review, the persona, the play counter and the way into the
 * review page.
 */
export function ClaimPanel({
  lang,
  kind,
  item,
  played,
  pending,
  onClaim,
  onRelease,
}: {
  lang: UiLang;
  kind: ArcadeItemKind;
  item: ArcadeReviewItem;
  played: number;
  pending: string | null;
  onClaim: () => void;
  onRelease: () => void;
}) {
  const claim = item.claim;
  const playable = kind !== "listing" && item.release;
  const rereview = kind === "rereview";
  // A second pair of eyes on a live game: whoever approved it leaves its
  // re-review to someone else, unless nobody else reviews (`claim_rule`).
  // A claim already held is shown as held, whatever the rule says now.
  const rule = rereview ? item.claim_rule : null;
  const vpn = rereview && (
    <p className="m-0 text-12 leading-normal text-muted" data-vpn-hint>
      {tri(
        lang,
        "Use uma saída da VPN diferente da usada na última revisão deste jogo.",
        "Use a VPN exit other than the one used for this game's last review.",
        "Usa una salida de la VPN distinta de la usada en la última revisión de este juego.",
      )}
    </p>
  );
  const sameReviewer = rereview && claim?.same_reviewer === true && (
    <span className={statusPillClass({ tone: "warning" })} data-same-reviewer>
      {tri(
        lang,
        "Exceção: mesma pessoa",
        "Exception: same reviewer",
        "Excepción: misma persona",
      )}
    </span>
  );
  if (!claim && rule === "same_reviewer")
    return (
      <p
        className="m-0 rounded-10 border border-edge bg-raised p-3.5 text-13 leading-normal text-dim"
        data-claim-rule={rule}
      >
        {tri(
          lang,
          "Você aprovou este lançamento, então a re-revisão fica com outra pessoa da equipe.",
          "You approved this release, so the re-review goes to someone else on the team.",
          "Aprobaste este lanzamiento, así que la nueva revisión queda para otra persona del equipo.",
        )}
      </p>
    );
  if (!claim)
    return (
      <div
        className="grid min-w-0 gap-2 rounded-10 border border-edge bg-raised p-3.5"
        data-claim-rule={rule ?? undefined}
      >
        <p className="m-0 text-13 leading-normal text-dim">
          {tri(
            lang,
            "Ninguém está com esta revisão. Ao assumir, ela fica com você por 2 horas, com uma persona nova para jogar.",
            "Nobody holds this review. Claiming it keeps it yours for 2 hours, with a fresh persona to play as.",
            "Nadie tiene esta revisión. Al asumirla, queda contigo 2 horas, con una persona nueva para jugar.",
          )}
        </p>
        {rule === "same_reviewer_exception" && (
          <p className="m-0 text-12 leading-normal text-warning">
            {tri(
              lang,
              "Você aprovou este lançamento. Como não há outra pessoa revisora, pode fazer a re-revisão, e ela fica registrada como exceção.",
              "You approved this release. With no other reviewer on the team, you may re-review it, and it is recorded as an exception.",
              "Aprobaste este lanzamiento. Como no hay otra persona revisora, puedes hacer la nueva revisión, y queda registrada como excepción.",
            )}
          </p>
        )}
        {vpn}
        <button
          type="button"
          className={consoleButtonClass({
            tone: "primary",
            className: "justify-self-start",
          })}
          disabled={Boolean(pending)}
          data-ui
          data-arcade-claim
          onClick={onClaim}
        >
          {pending === "claim" ? (
            <LoaderCircle className="spin" size={14} aria-hidden />
          ) : (
            <Hand size={14} aria-hidden />
          )}
          {tri(
            lang,
            "Assumir revisão",
            "Claim the review",
            "Asumir la revisión",
          )}
        </button>
      </div>
    );
  if (!claim.mine)
    return (
      <p className="m-0 flex flex-wrap items-center gap-x-1.5 gap-y-1 rounded-10 border border-edge bg-raised p-3.5 text-13 text-dim">
        {tri(
          lang,
          "Outra pessoa está com esta revisão até",
          "Someone else holds this review until",
          "Otra persona tiene esta revisión hasta",
        )}{" "}
        <ModerationTime value={claim.claimed_until} lang={lang} />
        {sameReviewer}
      </p>
    );
  const left = playSecondsLeft(played);
  const progress = Math.min(1, Math.max(0, played) / REVIEW_PLAY_SECONDS);
  return (
    <div className="grid min-w-0 gap-3 rounded-10 border border-brand/30 bg-brand-wash p-3.5">
      <p className="m-0 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-13 text-fg">
        {tri(lang, "Com você até", "Yours until", "Contigo hasta")}{" "}
        <ModerationTime value={claim.claimed_until} lang={lang} />
        {claim.persona && (
          <>
            <span aria-hidden>·</span>
            {tri(lang, "persona", "persona", "persona")}{" "}
            <b className="font-semibold">{claim.persona.nickname}</b>
          </>
        )}
        {sameReviewer}
      </p>
      {vpn}
      {playable && (
        <div className="grid min-w-0 gap-1.5">
          <div
            className="h-1.5 overflow-hidden rounded-full bg-inset"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={REVIEW_PLAY_SECONDS}
            aria-valuenow={Math.min(
              REVIEW_PLAY_SECONDS,
              Math.max(0, Math.floor(played)),
            )}
            aria-label={tri(
              lang,
              "Tempo jogado",
              "Time played",
              "Tiempo jugado",
            )}
          >
            <span
              className="block h-full rounded-full bg-brand transition-[width] duration-(--motion-quick) motion-reduce:transition-none"
              style={{ width: `${progress * 100}%` }}
            />
          </div>
          <span className="text-12 text-dim tabular-nums" data-arcade-played>
            {left > 0
              ? tri(
                  lang,
                  `Jogado ${clockText(played)} de ${clockText(REVIEW_PLAY_SECONDS)}. Faltam ${clockText(left)} para poder aprovar.`,
                  `Played ${clockText(played)} of ${clockText(REVIEW_PLAY_SECONDS)}. ${clockText(left)} left before you can approve.`,
                  `Jugado ${clockText(played)} de ${clockText(REVIEW_PLAY_SECONDS)}. Faltan ${clockText(left)} para poder aprobar.`,
                )
              : tri(
                  lang,
                  `Jogado ${clockText(played)}: já dá para aprovar.`,
                  `Played ${clockText(played)}: you can approve.`,
                  `Jugado ${clockText(played)}: ya puedes aprobar.`,
                )}
          </span>
          {left > 0 && (
            // No cadence is named: how often a play is written is the
            // heartbeat's to decide (a reviewer's play, on every beat).
            <span
              className="text-11 leading-snug text-muted"
              data-arcade-played-hint
            >
              {tri(
                lang,
                "O tempo jogado chega aqui enquanto você joga, e na hora quando você fecha o jogo.",
                "Time played reaches this page while you play, and at once when you close the game.",
                "El tiempo jugado llega aquí mientras juegas, y al instante cuando cierras el juego.",
              )}
            </span>
          )}
        </div>
      )}
      <div className="flex min-w-0 flex-wrap gap-2">
        {playable && item.release && (
          // A full load of its own document, never a client navigation:
          // the review page's policy is built for this release's origin.
          <ArcadePlayAnchor
            href={reviewPlayHref(lang, item.release.id, kind, item.id)}
            className={consoleButtonClass({ tone: "solid" })}
            data-arcade-play-review
          >
            <Play size={14} aria-hidden />
            {tri(
              lang,
              "Jogar como revisor",
              "Play as reviewer",
              "Jugar como revisor",
            )}
          </ArcadePlayAnchor>
        )}
        <button
          type="button"
          className={consoleButtonClass()}
          disabled={Boolean(pending)}
          data-ui
          onClick={onRelease}
        >
          {pending === "release" ? (
            <LoaderCircle className="spin" size={14} aria-hidden />
          ) : (
            <Undo2 size={14} aria-hidden />
          )}
          {tri(
            lang,
            "Devolver à fila",
            "Release to the queue",
            "Devolver a la cola",
          )}
        </button>
      </div>
    </div>
  );
}

/** Whole days since a moment, never below zero. */
function daysSince(at: string, now: number) {
  return Math.max(0, Math.floor((now - Date.parse(at)) / 86_400_000));
}

const dayCount = (count: number, lang: UiLang) =>
  count === 1
    ? tri(lang, "1 dia", "1 day", "1 día")
    : tri(lang, `${count} dias`, `${count} days`, `${count} días`);

/**
 * Why this re-review waits, in a line at the top of the review: drawn this
 * week (with what made it likelier) or due for the quarter. A re-review
 * scheduled by hand or by a hosting change says so in the queue.
 */
function RereviewReason({
  rereview,
  lang,
}: {
  rereview: NonNullable<ArcadeReviewItem["rereview"]>;
  lang: UiLang;
}) {
  const now = useNow();
  // Counted from the review itself, so the line stays true as the days go.
  const age = rereview.last_reviewed_at
    ? daysSince(rereview.last_reviewed_at, now)
    : rereview.days_since_review;
  let text: string | null = null;
  if (
    rereview.source === "sample" &&
    rereview.week &&
    rereview.players_28d !== null &&
    rereview.hash_changes !== null &&
    age !== null
  ) {
    const players = rereview.players_28d;
    const versions = rereview.hash_changes;
    const week = calendarDate(rereview.week, lang, "dayMonth");
    text = tri(
      lang,
      `Sorteada na semana de ${week}: ${players} ${players === 1 ? "jogador" : "jogadores"} em 28 dias, ${versions} ${versions === 1 ? "versão nova" : "versões novas"} da página de entrada desde a última revisão, revisado há ${dayCount(age, lang)}.`,
      `Drawn in the week of ${week}: ${players} ${players === 1 ? "player" : "players"} in 28 days, ${versions} new ${versions === 1 ? "version" : "versions"} of the entry page since the last review, reviewed ${dayCount(age, lang)} ago.`,
      `Sorteada en la semana del ${week}: ${players} ${players === 1 ? "jugador" : "jugadores"} en 28 días, ${versions} ${versions === 1 ? "versión nueva" : "versiones nuevas"} de la página de entrada desde la última revisión, revisado hace ${dayCount(age, lang)}.`,
    );
  } else if (rereview.source === "quarterly")
    text =
      age === null
        ? tri(
            lang,
            "Na fila pela cobertura do trimestre: este lançamento não tem revisão registrada.",
            "Queued by the quarter's coverage: this release has no review recorded.",
            "En la cola por la cobertura del trimestre: este lanzamiento no tiene revisión registrada.",
          )
        : tri(
            lang,
            `Na fila pela cobertura do trimestre: este lançamento foi revisado há ${dayCount(age, lang)}.`,
            `Queued by the quarter's coverage: this release was last reviewed ${dayCount(age, lang)} ago.`,
            `En la cola por la cobertura del trimestre: este lanzamiento se revisó por última vez hace ${dayCount(age, lang)}.`,
          );
  if (!text) return null;
  return (
    <p
      className="m-0 text-12 leading-normal text-dim"
      data-rereview-reason={rereview.source}
    >
      {text}
    </p>
  );
}

/** The pane while the item is read: the shape of its first sections. */
function ItemPlaceholder() {
  return (
    <div
      className="grid min-w-0 content-start gap-5 px-4 py-4 sm:px-5"
      aria-hidden
    >
      <span className="skeleton-block block h-24 w-full rounded-10" />
      <span className="grid gap-2">
        <span className="skeleton-block h-3 w-24" />
        <span className="skeleton-block h-3.5 w-3/4" />
        <span className="skeleton-block h-3.5 w-2/3" />
        <span className="skeleton-block h-3.5 w-1/2" />
      </span>
      <span className="skeleton-block block h-40 w-full rounded-10" />
    </div>
  );
}
