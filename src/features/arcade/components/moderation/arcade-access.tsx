"use client";

import {
  Ban,
  CircleOff,
  Flag,
  Globe,
  LoaderCircle,
  Network,
  Plus,
  ShieldAlert,
  ShieldPlus,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useId, useState, type ReactNode } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { LoadError } from "@/components/ui/load-error";
import { statusPillClass } from "@/components/ui/status-pill";
import { Switch } from "@/components/ui/switch";
import {
  ARCADE_NETWORK_LIST_ACTIONS,
  ARCADE_NETWORK_LIST_KINDS,
  ARCADE_REPORT_HOLD_MODES,
  ARCADE_SETTING_RANGES,
  REREVIEW_SAMPLE_MAX,
  arcadeAsnValid,
  arcadeOpenPublishingReady,
  arcadeSettingsChangesSchema,
  type ArcadeAccessOverview,
  type ArcadeNetworkListAction,
  type ArcadeNetworkListKind,
  type ArcadeReportHoldMode,
  type ArcadeSettingsChanges,
} from "@/features/arcade/contracts";
import {
  consoleButtonClass,
  consoleEmptyClass,
  consoleFieldClass,
  consoleLabelClass,
  consoleSectionClass,
} from "@/features/moderation/components/console-classes";
import { ModerationTime } from "@/features/moderation/components/moderation-time";
import { ConsoleSelect } from "@/features/moderation/components/console-select";
import { ApiError, api } from "@/shared/api/api-client";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  ArcadeSignInAgain,
  signInNeedFor,
  type SignInNeed,
} from "../portal/sign-in-again";
import {
  cappedText,
  denylistReasonLabel,
  networkActionLabel,
  networkKindLabel,
  networkValueText,
} from "./arcade-labels";
import {
  arcadeAct,
  arcadeFailure,
  readArcadeAccess,
  readArcadeDomain,
  type ArcadeAnswer,
  type ArcadeDomainPreview,
  type ArcadeFailure,
} from "./arcade-request";
import { ArcadeAccessSkeleton } from "./arcade-skeletons";
import { ReportHoldCapsNotice } from "./report-hold";

const HOST_PATTERN = /^(\*\.)?[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?$/;

/** The youngest a player may be, as the settings take it. */
const AGE_FLOOR_CHOICES = [12, 13, 14, 15, 16, 17, 18] as const;

/** How many games the weekly draw may sample, 0 (off) to the most it takes. */
const SAMPLE_CHOICES = Array.from(
  { length: REREVIEW_SAMPLE_MAX + 1 },
  (_, count) => count,
);

/** How many Arcade games an account that is not invited may hold. */
const APP_LIMIT_CHOICES = Array.from(
  {
    length:
      ARCADE_SETTING_RANGES.open_publisher_app_limit[1] -
      ARCADE_SETTING_RANGES.open_publisher_app_limit[0] +
      1,
  },
  (_, index) => ARCADE_SETTING_RANGES.open_publisher_app_limit[0] + index,
);

/** A registrar name as the denylist keeps it: plain text, no controls. */
const REGISTRAR_TEXT = /^[^\u0000-\u001f\u007f-\u009f]{1,200}$/;

type Feedback = { error: string | null; need: SignInNeed | null };

function useFeedback() {
  const [feedback, setFeedback] = useState<Feedback>({
    error: null,
    need: null,
  });
  return {
    feedback,
    clear: () => setFeedback({ error: null, need: null }),
    fail: (answer: ArcadeFailure, lang: UiLang) =>
      setFeedback({
        error: arcadeFailure(answer, lang),
        need: signInNeedFor(answer.reason),
      }),
    say: (error: string) => setFeedback({ error, need: null }),
  };
}

function FeedbackLine({
  feedback,
  lang,
}: {
  feedback: Feedback;
  lang: UiLang;
}) {
  if (!feedback.error) return null;
  return (
    <div className="grid gap-2">
      <p className="m-0 text-12 leading-normal text-danger" role="alert">
        {feedback.error}
      </p>
      {feedback.need && <ArcadeSignInAgain lang={lang} need={feedback.need} />}
    </div>
  );
}

function Card({
  title,
  lead,
  children,
  name,
}: {
  title: string;
  lead: string;
  children: ReactNode;
  /** What the card is, for the specs (`data-access-card`). */
  name?: string;
}) {
  return (
    <section
      className={cn(consoleSectionClass, "grid min-w-0 content-start gap-3.5")}
      data-access-card={name}
    >
      <header className="grid gap-1">
        <h3 className="m-0 text-15 font-semibold text-fg">{title}</h3>
        <p className="m-0 text-12 leading-relaxed text-muted">{lead}</p>
      </header>
      {children}
    </section>
  );
}

/** An account by its name, for the forms that add one; a refusal says why. */
async function profileIdFor(
  name: string,
  lang: UiLang,
): Promise<{ id: string } | { error: string }> {
  try {
    const { data } = await api.get<{ data: { id: string } }>(
      `/profiles/${encodeURIComponent(name)}`,
    );
    return { id: data.id };
  } catch (error) {
    return {
      error:
        error instanceof ApiError && error.status === 404
          ? tri(
              lang,
              "Nenhuma conta com esse nome.",
              "No account with that name.",
              "Ninguna cuenta con ese nombre.",
            )
          : tri(
              lang,
              "Não foi possível encontrar a conta.",
              "The account could not be found.",
              "No se pudo encontrar la cuenta.",
            ),
    };
  }
}

/**
 * Who may publish and review, who is blocked from publishing, which hosts
 * and networks are refused, and the settings staff can change. Admins only,
 * which the database checks on every write. Anything that widens access
 * (lifting a block or a denylist entry, taking a reviewer off, turning a
 * switch on, changing a number) needs a passkey session; turning a switch
 * off never does, so a lost passkey never keeps one on.
 */
export function ArcadeAccess({ lang }: { lang: UiLang }) {
  const [overview, setOverview] = useState<ArcadeAccessOverview | null>(null);
  const [failure, setFailure] = useState<ArcadeFailure | null>(null);

  const apply = useCallback(
    (answer: ArcadeAnswer<ArcadeAccessOverview> | null) => {
      if (!answer) return;
      if (answer.ok) {
        setOverview(answer.data);
        setFailure(null);
      } else setFailure(answer);
    },
    [],
  );
  const load = useCallback(
    async () => apply(await readArcadeAccess().catch(() => null)),
    [apply],
  );

  useEffect(() => {
    const controller = new AbortController();
    void readArcadeAccess(controller.signal)
      .catch(() => null)
      .then((answer) => apply(answer));
    return () => controller.abort();
  }, [apply]);

  if (failure && !overview)
    return (
      <div className="p-3 sm:p-4">
        <LoadError
          lang={lang}
          message={arcadeFailure(failure, lang)}
          onRetry={() => void load()}
        />
      </div>
    );
  if (!overview) return <ArcadeAccessSkeleton />;
  return (
    <ArcadeAccessCards
      lang={lang}
      overview={overview}
      onChanged={() => void load()}
    />
  );
}

/** The access view's cards, from an overview already read. */
export function ArcadeAccessCards({
  lang,
  overview,
  onChanged,
}: {
  lang: UiLang;
  overview: ArcadeAccessOverview;
  onChanged: () => void;
}) {
  return (
    <div
      className="grid min-w-0 gap-3 p-3 sm:p-4 lg:grid-cols-2"
      data-arcade-access
    >
      <People
        lang={lang}
        kind="publisher"
        title={tri(
          lang,
          "Desenvolvedores convidados",
          "Invited developers",
          "Desarrolladores invitados",
        )}
        lead={tri(
          lang,
          "Quem pode ativar o Arcade durante a prévia. Os outros requisitos (duas etapas, e-mail, 30 dias, 18 anos e os termos) continuam valendo.",
          "Who may enable Arcade during the preview. The other requirements (two-factor, email, 30 days, 18 and the terms) still apply.",
          "Quién puede activar Arcade durante la vista previa. Los demás requisitos (dos pasos, correo, 30 días, 18 años y los términos) siguen vigentes.",
        )}
        people={overview.publishers}
        onChanged={onChanged}
      />
      <People
        lang={lang}
        kind="reviewer"
        title={tri(lang, "Revisores", "Reviewers", "Revisores")}
        lead={tri(
          lang,
          "Quem pode assumir e decidir revisões. Precisa ser moderador ou administrador, e ninguém revisa o próprio jogo.",
          "Who may claim and decide reviews. They must be a moderator or an admin, and nobody reviews their own game.",
          "Quién puede asumir y decidir revisiones. Debe ser moderador o administrador, y nadie revisa su propio juego.",
        )}
        people={overview.reviewers}
        onChanged={onChanged}
      />
      <OpenPublishing
        lang={lang}
        settings={overview.settings}
        onChanged={onChanged}
      />
      <PublisherBlocks
        lang={lang}
        blocks={overview.publisher_blocks ?? []}
        onChanged={onChanged}
      />
      <Denylist lang={lang} entries={overview.denylist} onChanged={onChanged} />
      <NetworkDenylist
        lang={lang}
        entries={overview.network_denylist ?? []}
        onChanged={onChanged}
      />
      <AddressRules
        lang={lang}
        settings={overview.settings}
        onChanged={onChanged}
      />
      <ReportHolds
        lang={lang}
        settings={overview.settings}
        caps={overview.report_holds}
        onChanged={onChanged}
      />
      <Settings
        lang={lang}
        settings={overview.settings}
        onChanged={onChanged}
      />
    </div>
  );
}

function People({
  lang,
  kind,
  title,
  lead,
  people,
  onChanged,
}: {
  lang: UiLang;
  kind: "publisher" | "reviewer";
  title: string;
  lead: string;
  people: ArcadeAccessOverview["publishers"];
  onChanged: () => void;
}) {
  const [handle, setHandle] = useState("");
  const [note, setNote] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const { feedback, clear, fail, say } = useFeedback();

  async function change(
    profileId: string,
    allowed: boolean,
    why: string | null,
  ) {
    const answer: ArcadeAnswer<unknown> = await arcadeAct({
      do: "arcade_access",
      kind,
      profile_id: profileId,
      allowed,
      note: why,
    });
    if (!answer.ok) return fail(answer, lang);
    onChanged();
    return true;
  }

  async function add(event: React.FormEvent) {
    event.preventDefault();
    const name = handle.trim().replace(/^@+/, "");
    if (!name || pending) return;
    setPending("add");
    clear();
    try {
      const found = await profileIdFor(name, lang);
      if ("error" in found) return say(found.error);
      if (await change(found.id, true, note.trim() || null)) {
        setHandle("");
        setNote("");
      }
    } finally {
      setPending(null);
    }
  }

  return (
    <Card title={title} lead={lead}>
      {people.length === 0 ? (
        <p className={cn(consoleEmptyClass, "min-h-14")}>
          {tri(lang, "Ninguém ainda.", "Nobody yet.", "Nadie aún.")}
        </p>
      ) : (
        <ul className="m-0 grid min-w-0 list-none gap-1.5 p-0">
          {people.map((person) => (
            <li
              key={person.profile_id}
              className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5 rounded-8 border border-edge bg-inset px-3 py-2"
            >
              <span className="truncate text-13 font-semibold text-fg">
                {person.username
                  ? `@${person.username}`
                  : person.profile_id.slice(0, 8)}
              </span>
              <button
                type="button"
                className={consoleButtonClass({
                  size: "sm",
                  tone: "danger",
                  className: "row-span-2",
                })}
                disabled={Boolean(pending)}
                data-ui
                onClick={async () => {
                  setPending(person.profile_id);
                  clear();
                  await change(person.profile_id, false, null);
                  setPending(null);
                }}
              >
                {pending === person.profile_id ? (
                  <LoaderCircle className="spin" size={12} aria-hidden />
                ) : (
                  <Trash2 size={12} aria-hidden />
                )}
                {tri(lang, "Tirar", "Remove", "Quitar")}
              </button>
              <span className="flex min-w-0 flex-wrap gap-x-1.5 text-11 text-muted">
                <ModerationTime value={person.added_at} lang={lang} />
                {person.note && (
                  <span className="min-w-0 truncate">
                    · {cappedText(person.note, 120)}
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      <form
        className="grid min-w-0 gap-2 border-t border-line pt-3"
        onSubmit={add}
      >
        <div className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <label className={consoleLabelClass}>
            {tri(lang, "Nome de usuário", "Username", "Nombre de usuario")}
            <input
              className={consoleFieldClass}
              value={handle}
              maxLength={33}
              placeholder="@"
              onChange={(event) => setHandle(event.target.value)}
            />
          </label>
          <label className={consoleLabelClass}>
            {tri(lang, "Nota (opcional)", "Note (optional)", "Nota (opcional)")}
            <input
              className={consoleFieldClass}
              value={note}
              maxLength={1000}
              onChange={(event) => setNote(event.target.value)}
            />
          </label>
        </div>
        <FeedbackLine feedback={feedback} lang={lang} />
        <button
          type="submit"
          className={consoleButtonClass({
            tone: "primary",
            className: "justify-self-start",
          })}
          disabled={!handle.trim() || Boolean(pending)}
          data-ui
        >
          {pending === "add" ? (
            <LoaderCircle className="spin" size={14} aria-hidden />
          ) : (
            <Plus size={14} aria-hidden />
          )}
          {tri(lang, "Adicionar", "Add", "Añadir")}
        </button>
      </form>
    </Card>
  );
}

/**
 * Accounts blocked from publishing (0130), invited or not: they may still
 * withdraw a release or remove a game, nothing else, and their live games
 * stay. Any staff member blocks with a reason; lifting is an admin's, on a
 * passkey session, which the database checks.
 */
function PublisherBlocks({
  lang,
  blocks,
  onChanged,
}: {
  lang: UiLang;
  blocks: ArcadeAccessOverview["publisher_blocks"];
  onChanged: () => void;
}) {
  const [handle, setHandle] = useState("");
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const { feedback, clear, fail, say } = useFeedback();

  async function change(
    profileId: string,
    blocked: boolean,
    why: string | null,
  ) {
    const answer = await arcadeAct({
      do: "arcade_publisher_block",
      profile_id: profileId,
      blocked,
      reason: why,
    });
    if (!answer.ok) {
      fail(answer, lang);
      return false;
    }
    onChanged();
    return true;
  }

  async function add(event: React.FormEvent) {
    event.preventDefault();
    const name = handle.trim().replace(/^@+/, "");
    if (!name || !reason.trim() || pending) return;
    setPending("add");
    clear();
    try {
      const found = await profileIdFor(name, lang);
      if ("error" in found) return say(found.error);
      if (await change(found.id, true, reason.trim())) {
        setHandle("");
        setReason("");
      }
    } finally {
      setPending(null);
    }
  }

  return (
    <Card
      name="publisher-blocks"
      title={tri(
        lang,
        "Contas bloqueadas",
        "Blocked accounts",
        "Cuentas bloqueadas",
      )}
      lead={tri(
        lang,
        "Contas que não podem publicar nem mudar jogos no Arcade, convidadas ou não. Os jogos que já estão no ar continuam. Bloquear pede um motivo; retirar um bloqueio exige uma sessão com passkey.",
        "Accounts that may not publish or change games on Arcade, invited or not. Games already live stay. Blocking asks for a reason; lifting a block needs a passkey session.",
        "Cuentas que no pueden publicar ni cambiar juegos en Arcade, invitadas o no. Los juegos ya publicados siguen. Bloquear pide un motivo; quitar un bloqueo requiere una sesión con passkey.",
      )}
    >
      {blocks.length === 0 ? (
        <p className={cn(consoleEmptyClass, "min-h-14")}>
          {tri(
            lang,
            "Nenhuma conta bloqueada.",
            "No account is blocked.",
            "Ninguna cuenta bloqueada.",
          )}
        </p>
      ) : (
        <ul className="m-0 grid max-h-80 min-w-0 list-none gap-1.5 overflow-y-auto p-0">
          {blocks.map((block) => (
            <li
              key={block.profile_id}
              className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5 rounded-8 border border-edge bg-inset px-3 py-2"
              data-publisher-block={block.username ?? block.profile_id}
            >
              <span className="truncate text-13 font-semibold text-fg">
                {block.username
                  ? `@${block.username}`
                  : block.profile_id.slice(0, 8)}
              </span>
              <button
                type="button"
                className={consoleButtonClass({
                  size: "sm",
                  className: "row-span-2",
                })}
                disabled={Boolean(pending)}
                data-ui
                onClick={async () => {
                  setPending(block.profile_id);
                  clear();
                  await change(block.profile_id, false, null);
                  setPending(null);
                }}
              >
                {pending === block.profile_id && (
                  <LoaderCircle className="spin" size={12} aria-hidden />
                )}
                {tri(lang, "Retirar", "Lift", "Quitar")}
              </button>
              {/* The reason on a line of its own, whole: it is what staff
                  read before lifting a block. */}
              <span className="flex min-w-0 flex-col gap-0.5 text-11 text-muted">
                <ModerationTime value={block.added_at} lang={lang} />
                <span className="min-w-0 wrap-break-word">
                  {cappedText(block.reason, 160)}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <form
        className="grid min-w-0 gap-2 border-t border-line pt-3"
        onSubmit={add}
      >
        <div className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <label className={consoleLabelClass}>
            {tri(lang, "Nome de usuário", "Username", "Nombre de usuario")}
            <input
              className={consoleFieldClass}
              value={handle}
              maxLength={33}
              placeholder="@"
              onChange={(event) => setHandle(event.target.value)}
            />
          </label>
          <label className={consoleLabelClass}>
            {uiText(lang).reason}
            <input
              className={consoleFieldClass}
              value={reason}
              maxLength={1000}
              required
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
        </div>
        <FeedbackLine feedback={feedback} lang={lang} />
        <button
          type="submit"
          className={consoleButtonClass({
            tone: "danger",
            className: "justify-self-start",
          })}
          disabled={!handle.trim() || !reason.trim() || Boolean(pending)}
          data-ui
        >
          {pending === "add" ? (
            <LoaderCircle className="spin" size={14} aria-hidden />
          ) : (
            <Plus size={14} aria-hidden />
          )}
          {uiText(lang).block}
        </button>
      </form>
    </Card>
  );
}

/**
 * What a whole-domain entry for the host typed would keep, read from the
 * server's Public Suffix List a moment after typing stops: `undefined`
 * while nothing is asked or the answer is on its way, null when the read
 * failed.
 */
function useDomainPreview(host: string | null) {
  const [preview, setPreview] = useState<{
    host: string;
    answer: ArcadeDomainPreview | null;
  } | null>(null);
  useEffect(() => {
    if (!host) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void readArcadeDomain(host, controller.signal)
        .catch(() => null)
        .then((answer) => {
          if (!controller.signal.aborted)
            setPreview({ host, answer: answer?.ok ? answer.data : null });
        });
    }, 300);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [host]);
  return host && preview?.host === host ? preview.answer : undefined;
}

function Denylist({
  lang,
  entries,
  onChanged,
}: {
  lang: UiLang;
  entries: ArcadeAccessOverview["denylist"];
  onChanged: () => void;
}) {
  const [pattern, setPattern] = useState("");
  const [reason, setReason] = useState("");
  const [wholeDomain, setWholeDomain] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const { feedback, clear, fail, say } = useFeedback();
  const clean = pattern.trim().toLowerCase();
  // A whole domain is read from a host, never from a `*.` pattern.
  const valid =
    HOST_PATTERN.test(clean) && (!wholeDomain || !clean.startsWith("*."));
  const preview = useDomainPreview(wholeDomain && valid ? clean : null);
  const ready = valid && (!wholeDomain || Boolean(preview?.pattern));

  async function change(
    value: string,
    active: boolean,
    why: string | null,
    scope?: "domain",
  ) {
    setPending(active ? "add" : value);
    clear();
    const answer = await arcadeAct({
      do: "arcade_denylist",
      pattern: value,
      ...(scope ? { scope } : {}),
      active,
      reason: why,
    });
    setPending(null);
    if (!answer.ok) {
      // A host with no registrable domain, as the server reads the list.
      if (
        scope &&
        answer.reason === "fields_invalid" &&
        answer.field === "pattern"
      )
        say(noDomain(lang));
      else fail(answer, lang);
      return false;
    }
    onChanged();
    return true;
  }

  const active = entries.filter((entry) => entry.active);

  return (
    <Card
      name="host-denylist"
      title={tri(lang, "Hosts recusados", "Refused hosts", "Hosts rechazados")}
      lead={tri(
        lang,
        "Endereços que nenhum lançamento pode usar: um host exato, *.sufixo para todos abaixo dele, ou o domínio inteiro de um host. Tirar um host da lista exige uma sessão com passkey.",
        "Addresses no release may use: an exact host, *.suffix for everything under it, or a host's whole domain. Taking a host off the list needs a passkey session.",
        "Direcciones que ningún lanzamiento puede usar: un host exacto, *.sufijo para todo lo que está debajo, o el dominio completo de un host. Quitar un host de la lista requiere una sesión con passkey.",
      )}
    >
      {active.length === 0 ? (
        <p className={cn(consoleEmptyClass, "min-h-14")}>
          {tri(
            lang,
            "A lista está vazia.",
            "The list is empty.",
            "La lista está vacía.",
          )}
        </p>
      ) : (
        <ul className="m-0 grid max-h-80 min-w-0 list-none gap-1.5 overflow-y-auto p-0">
          {active.map((entry) => (
            <li
              key={entry.pattern}
              className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5 rounded-8 border border-edge bg-inset px-3 py-2"
              data-denylist-entry={entry.pattern}
            >
              <code className="truncate font-mono text-12 text-fg">
                {entry.pattern}
              </code>
              <button
                type="button"
                className={consoleButtonClass({
                  size: "sm",
                  className: "row-span-2",
                })}
                disabled={Boolean(pending)}
                data-ui
                onClick={() => void change(entry.pattern, false, null)}
              >
                {pending === entry.pattern && (
                  <LoaderCircle className="spin" size={12} aria-hidden />
                )}
                {tri(lang, "Tirar", "Remove", "Quitar")}
              </button>
              {entry.reason && (
                <span className="min-w-0 truncate text-11 text-muted">
                  {cappedText(denylistReasonLabel(entry.reason, lang), 160)}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      <form
        className="grid min-w-0 gap-2 border-t border-line pt-3"
        onSubmit={async (event) => {
          event.preventDefault();
          if (!ready || pending) return;
          if (
            await change(
              clean,
              true,
              reason.trim() || null,
              wholeDomain ? "domain" : undefined,
            )
          ) {
            setPattern("");
            setReason("");
          }
        }}
      >
        <div className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <label className={consoleLabelClass}>
            {tri(lang, "Host", "Host", "Host")}
            <input
              className={consoleFieldClass}
              value={pattern}
              maxLength={253}
              placeholder={
                wholeDomain
                  ? tri(
                      lang,
                      "jogos.exemplo.com",
                      "games.example.com",
                      "juegos.ejemplo.com",
                    )
                  : tri(lang, "*.exemplo.com", "*.example.com", "*.ejemplo.com")
              }
              aria-invalid={Boolean(pattern.trim()) && !valid}
              onChange={(event) => setPattern(event.target.value)}
            />
          </label>
          <label className={consoleLabelClass}>
            {uiText(lang).reason}
            <input
              className={consoleFieldClass}
              value={reason}
              maxLength={1000}
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
        </div>
        <label className="flex min-w-0 cursor-pointer items-start gap-2.5 text-13 leading-normal text-fg">
          <Checkbox
            checked={wholeDomain}
            onCheckedChange={(value) => setWholeDomain(value === true)}
            className="mt-0.5 flex-none"
            data-whole-domain
          />
          <span className="grid min-w-0 gap-0.5">
            <span>
              {tri(lang, "Domínio inteiro", "Whole domain", "Dominio completo")}
            </span>
            <span className="text-12 text-muted">
              {tri(
                lang,
                "Recusa todos os hosts do domínio registrável do host digitado, nunca um sufixo público como github.io.",
                "Refuses every host under the typed host's registrable domain, never a public suffix such as github.io.",
                "Rechaza todos los hosts del dominio registrable del host escrito, nunca un sufijo público como github.io.",
              )}
            </span>
          </span>
        </label>
        {wholeDomain && valid && (
          <p
            className={cn(
              "m-0 min-w-0 text-12 leading-normal [overflow-wrap:anywhere]",
              preview === null || (preview && !preview.pattern)
                ? "text-warning"
                : "text-dim",
            )}
            role="status"
            data-domain-preview={preview?.pattern ?? undefined}
          >
            {preview === undefined ? (
              tri(
                lang,
                "Lendo o domínio…",
                "Reading the domain…",
                "Leyendo el dominio…",
              )
            ) : preview === null ? (
              tri(
                lang,
                "Não deu para ler o domínio deste host. Tente de novo.",
                "The domain of this host could not be read. Try again.",
                "No se pudo leer el dominio de este host. Inténtalo de nuevo.",
              )
            ) : preview.pattern ? (
              <>
                {tri(
                  lang,
                  "Será recusado como ",
                  "It will be refused as ",
                  "Se rechazará como ",
                )}
                <code className="font-mono text-12 text-fg">
                  {preview.pattern}
                </code>
              </>
            ) : (
              noDomain(lang)
            )}
          </p>
        )}
        <FeedbackLine feedback={feedback} lang={lang} />
        <button
          type="submit"
          className={consoleButtonClass({
            tone: "primary",
            className: "justify-self-start",
          })}
          disabled={!ready || Boolean(pending)}
          data-ui
        >
          {pending === "add" ? (
            <LoaderCircle className="spin" size={14} aria-hidden />
          ) : (
            <Plus size={14} aria-hidden />
          )}
          {wholeDomain
            ? tri(lang, "Recusar domínio", "Refuse domain", "Rechazar dominio")
            : tri(lang, "Recusar host", "Refuse host", "Rechazar host")}
        </button>
      </form>
    </Card>
  );
}

const noDomain = (lang: UiLang) =>
  tri(
    lang,
    "Este host não tem domínio registrável: é um sufixo público, ou fica direto sobre um. Recuse o host exato.",
    "This host has no registrable domain: it is a public suffix, or sits right on one. Refuse the exact host.",
    "Este host no tiene dominio registrable: es un sufijo público, o está justo sobre uno. Rechaza el host exacto.",
  );

/**
 * What the console sends to add, change or lift a network denylist entry.
 * The fields are named one by one: a listed entry also carries reason and
 * added_at, and the action's schema is strict, so spreading one refused every
 * removal.
 */
export function networkDenylistAction(
  entry: {
    kind: ArcadeNetworkListKind;
    value: string;
    action: ArcadeNetworkListAction;
  },
  active: boolean,
  reason: string | null,
) {
  return {
    do: "arcade_network_denylist" as const,
    kind: entry.kind,
    value: entry.value,
    action: entry.action,
    active,
    reason,
  };
}

/**
 * The network denylist (0131): autonomous systems and registrars whose
 * hosts a release may not use (`deny`), or that only mark a review for a
 * person (`flag`). Any staff member adds an entry; lifting one, or turning a
 * refusal into a mark, needs an admin on a passkey session.
 */
function NetworkDenylist({
  lang,
  entries,
  onChanged,
}: {
  lang: UiLang;
  entries: ArcadeAccessOverview["network_denylist"];
  onChanged: () => void;
}) {
  const [kind, setKind] = useState<ArcadeNetworkListKind>("asn");
  const [value, setValue] = useState("");
  const [action, setAction] = useState<ArcadeNetworkListAction>("deny");
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const { feedback, clear, fail } = useFeedback();
  // An ASN is kept as its number; "AS13335" as typed is the same one.
  const clean =
    kind === "asn" ? value.trim().replace(/^as/i, "") : value.trim();
  const valid =
    kind === "asn" ? arcadeAsnValid(clean) : REGISTRAR_TEXT.test(clean);

  async function change(
    entry: {
      kind: ArcadeNetworkListKind;
      value: string;
      action: ArcadeNetworkListAction;
    },
    active: boolean,
    why: string | null,
    key: string,
  ) {
    setPending(key);
    clear();
    const answer = await arcadeAct(networkDenylistAction(entry, active, why));
    setPending(null);
    if (!answer.ok) {
      fail(answer, lang);
      return false;
    }
    onChanged();
    return true;
  }

  return (
    <Card
      name="network-denylist"
      title={tri(
        lang,
        "Redes e registradores",
        "Networks and registrars",
        "Redes y registradores",
      )}
      lead={tri(
        lang,
        "Sistemas autônomos (ASN) e registradores que o Arcade recusa, ou só marca para quem revisa. Valem com a consulta de registro e rede ligada. Tirar uma entrada, ou trocar uma recusa por marcação, exige uma sessão com passkey.",
        "Autonomous systems (ASN) and registrars Arcade refuses, or only marks for the reviewer. They apply with registration and network lookups on. Taking an entry off, or turning a refusal into a mark, needs a passkey session.",
        "Sistemas autónomos (ASN) y registradores que Arcade rechaza, o solo marca para quien revisa. Rigen con la consulta de registro y red activada. Quitar una entrada, o cambiar un rechazo por una marca, requiere una sesión con passkey.",
      )}
    >
      {entries.length === 0 ? (
        <p className={cn(consoleEmptyClass, "min-h-14")}>
          {tri(
            lang,
            "A lista está vazia.",
            "The list is empty.",
            "La lista está vacía.",
          )}
        </p>
      ) : (
        <ul className="m-0 grid max-h-80 min-w-0 list-none gap-1.5 overflow-y-auto p-0">
          {entries.map((entry) => {
            const key = `${entry.kind}:${entry.value}`;
            return (
              <li
                key={key}
                className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5 rounded-8 border border-edge bg-inset px-3 py-2"
                data-network-entry={key}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <span
                    className={statusPillClass({
                      tone: entry.action === "deny" ? "danger" : "warning",
                    })}
                  >
                    {networkActionLabel(entry.action, lang)}
                  </span>
                  <code className="min-w-0 font-mono text-12 wrap-break-word text-fg">
                    {networkValueText(entry.kind, entry.value)}
                  </code>
                </span>
                <button
                  type="button"
                  className={consoleButtonClass({
                    size: "sm",
                    className: "row-span-2",
                  })}
                  disabled={Boolean(pending)}
                  data-ui
                  onClick={() => void change(entry, false, null, key)}
                >
                  {pending === key && (
                    <LoaderCircle className="spin" size={12} aria-hidden />
                  )}
                  {tri(lang, "Tirar", "Remove", "Quitar")}
                </button>
                <span className="flex min-w-0 flex-col gap-0.5 text-11 text-muted">
                  <span>{networkKindLabel(entry.kind, lang)}</span>
                  {entry.reason && (
                    <span className="min-w-0 wrap-break-word">
                      {cappedText(entry.reason, 160)}
                    </span>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <form
        className="grid min-w-0 gap-2 border-t border-line pt-3"
        onSubmit={async (event) => {
          event.preventDefault();
          if (!valid || pending) return;
          if (
            await change(
              { kind, value: clean, action },
              true,
              reason.trim() || null,
              "add",
            )
          ) {
            setValue("");
            setReason("");
          }
        }}
      >
        <div className="flex min-w-0 flex-wrap gap-2">
          <ConsoleSelect
            label={tri(lang, "Tipo", "Kind", "Tipo")}
            value={kind}
            options={ARCADE_NETWORK_LIST_KINDS.map((one) => ({
              value: one,
              label: networkKindLabel(one, lang),
              icon:
                one === "asn" ? (
                  <Network size={14} aria-hidden />
                ) : (
                  <Globe size={14} aria-hidden />
                ),
            }))}
            onChange={(next) => {
              const picked = ARCADE_NETWORK_LIST_KINDS.find(
                (one) => one === next,
              );
              if (picked) setKind(picked);
            }}
          />
          <ConsoleSelect
            label={tri(lang, "Ação", "Action", "Acción")}
            value={action}
            options={ARCADE_NETWORK_LIST_ACTIONS.map((one) => ({
              value: one,
              label: networkActionLabel(one, lang),
              icon:
                one === "deny" ? (
                  <Ban size={14} aria-hidden />
                ) : (
                  <Flag size={14} aria-hidden />
                ),
            }))}
            onChange={(next) => {
              const picked = ARCADE_NETWORK_LIST_ACTIONS.find(
                (one) => one === next,
              );
              if (picked) setAction(picked);
            }}
          />
        </div>
        <div className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <label className={consoleLabelClass}>
            {kind === "asn"
              ? tri(lang, "Número do ASN", "ASN number", "Número del ASN")
              : tri(
                  lang,
                  "Nome do registrador",
                  "Registrar name",
                  "Nombre del registrador",
                )}
            <input
              className={consoleFieldClass}
              value={value}
              maxLength={kind === "asn" ? 12 : 200}
              inputMode={kind === "asn" ? "numeric" : undefined}
              placeholder={kind === "asn" ? "13335" : undefined}
              aria-invalid={Boolean(value.trim()) && !valid}
              onChange={(event) => setValue(event.target.value)}
            />
          </label>
          <label className={consoleLabelClass}>
            {uiText(lang).reason}
            <input
              className={consoleFieldClass}
              value={reason}
              maxLength={1000}
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
        </div>
        <FeedbackLine feedback={feedback} lang={lang} />
        <button
          type="submit"
          className={consoleButtonClass({
            tone: "primary",
            className: "justify-self-start",
          })}
          disabled={!valid || Boolean(pending)}
          data-ui
        >
          {pending === "add" ? (
            <LoaderCircle className="spin" size={14} aria-hidden />
          ) : (
            <Plus size={14} aria-hidden />
          )}
          {tri(lang, "Adicionar", "Add", "Añadir")}
        </button>
      </form>
    </Card>
  );
}

type SettingsProps = {
  lang: UiLang;
  settings: ArcadeAccessOverview["settings"];
  onChanged: () => void;
};

/**
 * One settings change at a time per card, said under it when refused. A
 * change that only turns switches off goes through on any admin session;
 * anything else the database answers `passkey_required` without a passkey,
 * which brings the way to sign in with one.
 */
function useSettingsSave(lang: UiLang, onChanged: () => void) {
  const [pending, setPending] = useState<string | null>(null);
  const { feedback, clear, fail } = useFeedback();
  async function save(name: string, changes: ArcadeSettingsChanges) {
    setPending(name);
    clear();
    const answer = await arcadeAct({ do: "arcade_settings", changes });
    setPending(null);
    if (!answer.ok) {
      fail(answer, lang);
      return false;
    }
    onChanged();
    return true;
  }
  return { pending, feedback, save };
}

/** A switch with its name and what it does. */
function SwitchSetting({
  name,
  title,
  help,
  checked,
  disabled,
  children,
  onChange,
}: {
  name: string;
  title: string;
  help: string;
  checked: boolean;
  disabled: boolean;
  /** Said under the help, such as why the switch cannot be turned on. */
  children?: ReactNode;
  onChange: (value: boolean) => void;
}) {
  return (
    <label
      className="flex min-w-0 items-start justify-between gap-4"
      data-setting={name}
    >
      <span className="grid min-w-0 gap-0.5">
        <span className="text-13 font-semibold text-fg">{title}</span>
        <span className="text-12 leading-relaxed text-muted">{help}</span>
        {children}
      </span>
      <Switch
        checked={checked}
        disabled={disabled}
        aria-label={title}
        onCheckedChange={onChange}
      />
    </label>
  );
}

type NumberKey =
  | "min_domain_age_days"
  | "report_hold_threshold"
  | "report_hold_window_hours"
  | "report_hold_daily_cap"
  | "report_hold_child_safety_daily_cap";

/**
 * A number setting: typed, checked against the range the database holds it
 * to (`ARCADE_SETTING_RANGES`, through the action's own schema) and saved
 * with its button, since a value half typed is not one to send.
 */
function NumberSetting({
  lang,
  name,
  title,
  help,
  unit,
  value,
  pending,
  onSave,
}: {
  lang: UiLang;
  name: NumberKey;
  title: string;
  help: string;
  unit?: string;
  value: number;
  pending: string | null;
  onSave: (value: number) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState(String(value));
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setDraft(String(value));
  }
  const typed = draft.trim().replace(",", ".");
  const parsed = typed === "" ? Number.NaN : Number(typed);
  const valid =
    Number.isFinite(parsed) &&
    arcadeSettingsChangesSchema.safeParse({ [name]: parsed }).success;
  const [min, max] = ARCADE_SETTING_RANGES[name];
  const decimal = name === "report_hold_threshold";
  return (
    <form
      className="grid min-w-0 content-start gap-1.5"
      data-setting={name}
      onSubmit={(event) => {
        event.preventDefault();
        if (valid && parsed !== value && !pending) onSave(parsed);
      }}
    >
      <label htmlFor={id} className="text-13 font-semibold text-fg">
        {title}
      </label>
      <span id={`${id}-help`} className="text-12 leading-relaxed text-muted">
        {help}{" "}
        {tri(
          lang,
          `De ${min} a ${max}.`,
          `From ${min} to ${max}.`,
          `De ${min} a ${max}.`,
        )}
      </span>
      <span className="flex min-w-0 flex-wrap items-center gap-2">
        <input
          id={id}
          type="number"
          inputMode={decimal ? "decimal" : "numeric"}
          min={min}
          max={max}
          step={decimal ? 0.1 : 1}
          className={cn(consoleFieldClass, "w-24 py-2 tabular-nums")}
          value={draft}
          aria-describedby={`${id}-help`}
          aria-invalid={draft.trim() !== "" && !valid}
          onChange={(event) => setDraft(event.target.value)}
        />
        {unit && <span className="text-12 text-muted">{unit}</span>}
        <button
          type="submit"
          className={consoleButtonClass({ size: "sm" })}
          disabled={!valid || parsed === value || Boolean(pending)}
          data-ui
        >
          {pending === name && (
            <LoaderCircle className="spin" size={12} aria-hidden />
          )}
          {uiText(lang).save}
        </button>
      </span>
    </form>
  );
}

const passkeyLead = (lang: UiLang) =>
  tri(
    lang,
    "Ligar uma chave ou mudar um valor exige uma sessão com passkey; desligar uma chave, não.",
    "Turning a switch on or changing a value needs a passkey session; turning a switch off does not.",
    "Activar un interruptor o cambiar un valor requiere una sesión con passkey; desactivarlo, no.",
  );

/**
 * Open publishing (0130): any account that meets the requirements may
 * enable Arcade without an invitation, up to a number of games. It stays
 * locked until the terms version counsel approved is published
 * (`arcadeOpenPublishingReady`); turning it off is always allowed.
 */
function OpenPublishing({ lang, settings, onChanged }: SettingsProps) {
  const { pending, feedback, save } = useSettingsSave(lang, onChanged);
  const locked =
    !settings.open_publishing && !arcadeOpenPublishingReady(settings);
  const title = tri(
    lang,
    "Publicação aberta",
    "Open publishing",
    "Publicación abierta",
  );
  return (
    <Card
      name="open-publishing"
      title={title}
      lead={`${tri(
        lang,
        "Quem pode ativar o Arcade sem convite.",
        "Who may enable Arcade without an invitation.",
        "Quién puede activar Arcade sin invitación.",
      )} ${passkeyLead(lang)}`}
    >
      <SwitchSetting
        name="open_publishing"
        title={title}
        help={tri(
          lang,
          "Qualquer conta que cumpra os requisitos ativa o Arcade sem convite, até o limite de jogos abaixo. As contas convidadas não têm limite.",
          "Any account that meets the requirements enables Arcade without an invitation, up to the limit of games below. Invited accounts have no limit.",
          "Cualquier cuenta que cumpla los requisitos activa Arcade sin invitación, hasta el límite de juegos de abajo. Las cuentas invitadas no tienen límite.",
        )}
        checked={settings.open_publishing}
        disabled={locked || Boolean(pending)}
        onChange={(value) =>
          void save("open_publishing", { open_publishing: value })
        }
      >
        {locked && (
          <span
            className="text-12 leading-relaxed text-warning"
            data-open-publishing-locked
          >
            {tri(
              lang,
              "Bloqueada até a versão dos termos aprovada pela assessoria ser publicada.",
              "Locked until the terms version approved by counsel is published.",
              "Bloqueada hasta que se publique la versión de los términos aprobada por la asesoría.",
            )}
          </span>
        )}
      </SwitchSetting>
      <div
        className="grid min-w-0 gap-1.5"
        data-setting="open_publisher_app_limit"
      >
        <span className="text-13 font-semibold text-fg">
          {tri(
            lang,
            "Jogos por conta sem convite",
            "Games per account without an invitation",
            "Juegos por cuenta sin invitación",
          )}
        </span>
        <span className="text-12 leading-relaxed text-muted">
          {tri(
            lang,
            "Contam os jogos da conta que não foram removidos.",
            "The account's games that were not removed count.",
            "Cuentan los juegos de la cuenta que no se quitaron.",
          )}
        </span>
        <ConsoleSelect
          label={uiText(lang).games}
          value={String(settings.open_publisher_app_limit)}
          disabled={Boolean(pending)}
          className="justify-self-start"
          options={APP_LIMIT_CHOICES.map((count) => ({
            value: String(count),
            label: String(count),
          }))}
          onChange={(value) =>
            void save("app_limit", { open_publisher_app_limit: Number(value) })
          }
        />
      </div>
      <FeedbackLine feedback={feedback} lang={lang} />
    </Card>
  );
}

/**
 * What the URL rules accept beyond the plain ones (0130, 0131): hosts with
 * international names, the registration and network lookups, and the
 * youngest domain a release may use.
 */
function AddressRules({ lang, settings, onChanged }: SettingsProps) {
  const { pending, feedback, save } = useSettingsSave(lang, onChanged);
  return (
    <Card
      name="address-rules"
      title={tri(
        lang,
        "Endereços e redes",
        "Addresses and networks",
        "Direcciones y redes",
      )}
      lead={`${tri(
        lang,
        "O que os endereços dos lançamentos podem ser.",
        "What release addresses may be.",
        "Lo que pueden ser las direcciones de los lanzamientos.",
      )} ${passkeyLead(lang)}`}
    >
      <SwitchSetting
        name="allow_idn"
        title={tri(
          lang,
          "Endereços internacionais",
          "International addresses",
          "Direcciones internacionales",
        )}
        help={tri(
          lang,
          "Aceita domínios com letras fora do ASCII (xn--), dentro das regras de escrita e de semelhança. A revisão mostra sempre a forma ASCII.",
          "Accepts domains with letters outside ASCII (xn--), within the script and look-alike rules. The review always shows the ASCII form.",
          "Acepta dominios con letras fuera de ASCII (xn--), dentro de las reglas de escritura y de semejanza. La revisión muestra siempre la forma ASCII.",
        )}
        checked={settings.allow_idn}
        disabled={Boolean(pending)}
        onChange={(value) => void save("allow_idn", { allow_idn: value })}
      />
      <SwitchSetting
        name="network_lookups"
        title={tri(
          lang,
          "Consultar registro e rede",
          "Look up registration and network",
          "Consultar registro y red",
        )}
        help={tri(
          lang,
          "O verificador consulta o registrador e a data de registro do domínio (RDAP) e as redes (ASN) dos endereços. Sem isso, a lista de redes e a idade mínima do domínio não valem.",
          "The checker looks up the domain's registrar and registration date (RDAP) and the networks (ASN) of its addresses. Without it, the network list and the minimum domain age do not apply.",
          "El verificador consulta el registrador y la fecha de registro del dominio (RDAP) y las redes (ASN) de sus direcciones. Sin eso, la lista de redes y la antigüedad mínima del dominio no rigen.",
        )}
        checked={settings.network_lookups}
        disabled={Boolean(pending)}
        onChange={(value) =>
          void save("network_lookups", { network_lookups: value })
        }
      />
      <NumberSetting
        lang={lang}
        name="min_domain_age_days"
        title={tri(
          lang,
          "Idade mínima do domínio",
          "Minimum domain age",
          "Antigüedad mínima del dominio",
        )}
        help={tri(
          lang,
          "Zero não exige idade.",
          "Zero asks for none.",
          "Cero no exige antigüedad.",
        )}
        unit={tri(lang, "dias", "days", "días")}
        value={settings.min_domain_age_days}
        pending={pending}
        onSave={(value) =>
          void save("min_domain_age_days", { min_domain_age_days: value })
        }
      />
      <FeedbackLine feedback={feedback} lang={lang} />
    </Card>
  );
}

/** The mark of each hold mode: off, child safety alone, or both causes. */
const HOLD_MODE_ICONS: Record<ArcadeReportHoldMode, LucideIcon> = {
  off: CircleOff,
  child_safety: ShieldAlert,
  all: ShieldPlus,
};

function holdModeLabel(mode: ArcadeReportHoldMode, lang: UiLang) {
  switch (mode) {
    case "child_safety":
      return tri(
        lang,
        "Só segurança infantil",
        "Child safety only",
        "Solo seguridad infantil",
      );
    case "all":
      return tri(
        lang,
        "Segurança infantil e volume",
        "Child safety and volume",
        "Seguridad infantil y volumen",
      );
    default:
      return tri(lang, "Desligada", "Off", "Desactivada");
  }
}

/**
 * Report holds (0132): what may hide a game before a person looks, how
 * much the reports must weigh and over how long, and how many games each
 * kind may hide in 24 hours. The two caps stand side by side, so a day of
 * volume holds never takes the room a report of child safety needs. A cap
 * that stopped the holds is said first, above the settings that set it.
 */
function ReportHolds({
  lang,
  settings,
  caps,
  onChanged,
}: SettingsProps & { caps: ArcadeAccessOverview["report_holds"] }) {
  const { pending, feedback, save } = useSettingsSave(lang, onChanged);
  const games = uiText(lang).gamesLower;
  return (
    <Card
      name="report-holds"
      title={tri(
        lang,
        "Ocultação por denúncias",
        "Report holds",
        "Ocultación por denuncias",
      )}
      lead={tri(
        lang,
        "Esconde um jogo pelas denúncias, até alguém da moderação olhar. Toda ocultação automática é revisada por uma pessoa. Desligar não exige passkey; o resto, sim.",
        "Hides a game by its reports until someone in moderation looks. Every automatic hide is reviewed by a person. Turning it off needs no passkey; the rest does.",
        "Oculta un juego por sus denuncias hasta que alguien de la moderación lo mire. Toda ocultación automática la revisa una persona. Desactivarla no requiere passkey; lo demás, sí.",
      )}
    >
      <ReportHoldCapsNotice caps={caps} lang={lang} />
      <div className="grid min-w-0 gap-1.5" data-setting="report_hold_mode">
        <span className="text-13 font-semibold text-fg">
          {tri(lang, "O que esconde", "What hides", "Qué oculta")}
        </span>
        <span className="text-12 leading-relaxed text-muted">
          {tri(
            lang,
            "Segurança infantil: uma denúncia de quem jogou e tem bom histórico basta. Volume: as denúncias de pelo menos duas pessoas somam o peso abaixo.",
            "Child safety: one report by someone who played and has a good record is enough. Volume: the reports of at least two people add up to the weight below.",
            "Seguridad infantil: basta una denuncia de quien jugó y tiene buen historial. Volumen: las denuncias de al menos dos personas suman el peso de abajo.",
          )}
        </span>
        <ConsoleSelect
          label={tri(lang, "Modo", "Mode", "Modo")}
          value={settings.report_hold_mode}
          disabled={Boolean(pending)}
          className="justify-self-start"
          options={ARCADE_REPORT_HOLD_MODES.map((mode) => {
            const Mark = HOLD_MODE_ICONS[mode];
            return {
              value: mode,
              label: holdModeLabel(mode, lang),
              icon: <Mark size={14} aria-hidden />,
            };
          })}
          onChange={(value) => {
            const mode = ARCADE_REPORT_HOLD_MODES.find((one) => one === value);
            if (mode && mode !== settings.report_hold_mode)
              void save("report_hold_mode", { report_hold_mode: mode });
          }}
        />
      </div>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <NumberSetting
          lang={lang}
          name="report_hold_threshold"
          title={tri(
            lang,
            "Peso para esconder por volume",
            "Weight to hide by volume",
            "Peso para ocultar por volumen",
          )}
          help={tri(
            lang,
            "Uma denúncia pesa mais se quem denunciou jogou, tem bom histórico e o motivo é golpe ou segurança infantil.",
            "A report weighs more when its author played, has a good record and the reason is a scam or child safety.",
            "Una denuncia pesa más si quien denunció jugó, tiene buen historial y el motivo es estafa o seguridad infantil.",
          )}
          value={settings.report_hold_threshold}
          pending={pending}
          onSave={(value) =>
            void save("report_hold_threshold", { report_hold_threshold: value })
          }
        />
        <NumberSetting
          lang={lang}
          name="report_hold_window_hours"
          title={tri(
            lang,
            "Janela das denúncias",
            "Reports window",
            "Ventana de las denuncias",
          )}
          help={tri(
            lang,
            "Só contam as denúncias feitas neste intervalo.",
            "Only the reports made in this span count.",
            "Solo cuentan las denuncias hechas en este intervalo.",
          )}
          unit={tri(lang, "horas", "hours", "horas")}
          value={settings.report_hold_window_hours}
          pending={pending}
          onSave={(value) =>
            void save("report_hold_window_hours", {
              report_hold_window_hours: value,
            })
          }
        />
        <NumberSetting
          lang={lang}
          name="report_hold_daily_cap"
          title={tri(
            lang,
            "Limite por volume em 24 horas",
            "Volume cap in 24 hours",
            "Límite por volumen en 24 horas",
          )}
          help={tri(
            lang,
            "Ao chegar ao limite, a ocultação por volume para e o histórico do jogo registra.",
            "At the cap, hiding by volume stops and the game's timeline records it.",
            "Al llegar al límite, la ocultación por volumen se detiene y el historial del juego lo registra.",
          )}
          unit={games}
          value={settings.report_hold_daily_cap}
          pending={pending}
          onSave={(value) =>
            void save("report_hold_daily_cap", { report_hold_daily_cap: value })
          }
        />
        <NumberSetting
          lang={lang}
          name="report_hold_child_safety_daily_cap"
          title={tri(
            lang,
            "Limite por segurança infantil em 24 horas",
            "Child safety cap in 24 hours",
            "Límite por seguridad infantil en 24 horas",
          )}
          help={tri(
            lang,
            "Separado do volume, para um dia de denúncias em volume não tirar a vez de uma denúncia de segurança infantil.",
            "Apart from volume, so a day of volume reports never takes the turn of a child safety report.",
            "Aparte del volumen, para que un día de denuncias por volumen no le quite el turno a una denuncia de seguridad infantil.",
          )}
          unit={games}
          value={settings.report_hold_child_safety_daily_cap}
          pending={pending}
          onSave={(value) =>
            void save("report_hold_child_safety_daily_cap", {
              report_hold_child_safety_daily_cap: value,
            })
          }
        />
      </div>
      <FeedbackLine feedback={feedback} lang={lang} />
    </Card>
  );
}

function Settings({ lang, settings, onChanged }: SettingsProps) {
  const { pending, feedback, save } = useSettingsSave(lang, onChanged);

  return (
    <Card
      name="rules"
      title={tri(lang, "Regras do Arcade", "Arcade rules", "Reglas de Arcade")}
      lead={tri(
        lang,
        "Mudar uma regra exige uma sessão com passkey.",
        "Changing a rule needs a passkey session.",
        "Cambiar una regla requiere una sesión con passkey.",
      )}
    >
      <SwitchSetting
        name="require_staff_passkey"
        title={tri(
          lang,
          "Revisões só com passkey",
          "Reviews need a passkey",
          "Revisiones solo con passkey",
        )}
        help={tri(
          lang,
          "Assumir e decidir revisões, restaurar, retirar bloqueios e mudar acessos exigem uma sessão iniciada com passkey.",
          "Claiming and deciding reviews, restoring, clearing blocks and changing access need a session signed in with a passkey.",
          "Asumir y decidir revisiones, restablecer, quitar bloqueos y cambiar accesos requieren una sesión iniciada con passkey.",
        )}
        checked={settings.require_staff_passkey}
        disabled={Boolean(pending)}
        onChange={(value) =>
          void save("passkey", { require_staff_passkey: value })
        }
      />
      <div className="grid min-w-0 gap-1.5">
        <span className="text-13 font-semibold text-fg">
          {tri(
            lang,
            "Idade mínima para jogar",
            "Minimum age to play",
            "Edad mínima para jugar",
          )}
        </span>
        <span className="text-12 leading-relaxed text-muted">
          {tri(
            lang,
            "Vale em todos os jogos, junto com a classificação de cada um. Fica em 16 durante a prévia, até a resposta do jurídico.",
            "It applies to every game, together with each one's rating. It stays at 16 during the preview, until counsel answers.",
            "Rige en todos los juegos, junto con la clasificación de cada uno. Se queda en 16 durante la vista previa, hasta la respuesta del área legal.",
          )}
        </span>
        <ConsoleSelect
          label={tri(lang, "Idade", "Age", "Edad")}
          value={String(settings.min_player_age)}
          disabled={Boolean(pending)}
          className="justify-self-start"
          options={AGE_FLOOR_CHOICES.map((age) => ({
            value: String(age),
            label: tri(lang, `${age} anos`, `${age} years`, `${age} años`),
          }))}
          onChange={(value) =>
            void save("age", { min_player_age: Number(value) })
          }
        />
      </div>
      <div className="grid min-w-0 gap-1.5" data-rereview-sample-size>
        <span className="text-13 font-semibold text-fg">
          {tri(
            lang,
            "Re-revisões sorteadas por semana",
            "Sampled re-reviews per week",
            "Nuevas revisiones sorteadas por semana",
          )}
        </span>
        <span className="text-12 leading-relaxed text-muted">
          {tri(
            lang,
            "Sorteadas entre os jogos no ar, com mais chance para os mais jogados, os que mudaram e os revisados há mais tempo. Além delas, todo jogo sem revisão há 77 dias entra na fila. Zero desliga o sorteio, não a cobertura do trimestre.",
            "Drawn among live games, more likely for the most played, the changed and the longest unreviewed. On top of these, every game not reviewed for 77 days joins the queue. Zero turns the draw off, not the quarter's coverage.",
            "Sorteadas entre los juegos publicados, con más probabilidad para los más jugados, los que cambiaron y los revisados hace más tiempo. Además, todo juego sin revisión hace 77 días entra en la cola. Cero apaga el sorteo, no la cobertura del trimestre.",
          )}
        </span>
        <ConsoleSelect
          label={tri(lang, "Por semana", "Per week", "Por semana")}
          value={String(settings.rereview_sample_size ?? 3)}
          disabled={Boolean(pending)}
          className="justify-self-start"
          options={SAMPLE_CHOICES.map((count) => ({
            value: String(count),
            label: String(count),
          }))}
          onChange={(value) =>
            void save("sample", { rereview_sample_size: Number(value) })
          }
        />
      </div>
      <p className="m-0 text-11 text-muted">
        {tri(
          lang,
          `Termos dos desenvolvedores: versão ${settings.terms_version}. Consentimento dos jogadores: versão ${settings.consent_version}.`,
          `Developer terms: version ${settings.terms_version}. Player consent: version ${settings.consent_version}.`,
          `Términos de desarrolladores: versión ${settings.terms_version}. Consentimiento de jugadores: versión ${settings.consent_version}.`,
        )}
      </p>
      <FeedbackLine feedback={feedback} lang={lang} />
    </Card>
  );
}
