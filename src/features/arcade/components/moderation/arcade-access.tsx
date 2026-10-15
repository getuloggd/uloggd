"use client";

import { LoaderCircle, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { LoadError } from "@/components/ui/load-error";
import { Switch } from "@/components/ui/switch";
import {
  REREVIEW_SAMPLE_MAX,
  type ArcadeAccessOverview,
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
import { cappedText, denylistReasonLabel } from "./arcade-labels";
import {
  arcadeAct,
  arcadeFailure,
  readArcadeAccess,
  type ArcadeAnswer,
  type ArcadeFailure,
} from "./arcade-request";

const HOST_PATTERN = /^(\*\.)?[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?$/;

/** The youngest a player may be, as the settings take it. */
const AGE_FLOOR_CHOICES = [12, 13, 14, 15, 16, 17, 18] as const;

/** How many games the weekly draw may sample, 0 (off) to the most it takes. */
const SAMPLE_CHOICES = Array.from(
  { length: REREVIEW_SAMPLE_MAX + 1 },
  (_, count) => count,
);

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
}: {
  title: string;
  lead: string;
  children: ReactNode;
}) {
  return (
    <section
      className={cn(consoleSectionClass, "grid min-w-0 content-start gap-3.5")}
    >
      <header className="grid gap-1">
        <h3 className="m-0 text-15 font-semibold text-fg">{title}</h3>
        <p className="m-0 text-12 leading-relaxed text-muted">{lead}</p>
      </header>
      {children}
    </section>
  );
}

/**
 * Who may publish and review, which hosts are refused, and the settings
 * staff can change. Admins only, which the database checks on every write;
 * anything that widens access (removing a denylist entry, taking a reviewer
 * off, turning the passkey rule off) needs a passkey session.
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
  if (!overview)
    return (
      <div className="grid gap-3 p-3 sm:p-4 lg:grid-cols-2" aria-busy="true">
        {Array.from({ length: 4 }, (_, index) => (
          <span key={index} className="skeleton-block block h-48 rounded-12" />
        ))}
      </div>
    );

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
        onChanged={() => void load()}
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
        onChanged={() => void load()}
      />
      <Denylist
        lang={lang}
        entries={overview.denylist}
        onChanged={() => void load()}
      />
      <Settings
        lang={lang}
        settings={overview.settings}
        onChanged={() => void load()}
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
      const { data } = await api.get<{ data: { id: string } }>(
        `/profiles/${encodeURIComponent(name)}`,
      );
      if (await change(data.id, true, note.trim() || null)) {
        setHandle("");
        setNote("");
      }
    } catch (error) {
      say(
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
      );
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
  const [pending, setPending] = useState<string | null>(null);
  const { feedback, clear, fail } = useFeedback();
  const clean = pattern.trim().toLowerCase();
  const valid = HOST_PATTERN.test(clean);

  async function change(value: string, active: boolean, why: string | null) {
    setPending(value);
    clear();
    const answer = await arcadeAct({
      do: "arcade_denylist",
      pattern: value,
      active,
      reason: why,
    });
    setPending(null);
    if (!answer.ok) {
      fail(answer, lang);
      return false;
    }
    onChanged();
    return true;
  }

  const active = entries.filter((entry) => entry.active);

  return (
    <Card
      title={tri(lang, "Hosts recusados", "Refused hosts", "Hosts rechazados")}
      lead={tri(
        lang,
        "Endereços que nenhum lançamento pode usar: um host exato, ou *.sufixo para todos abaixo dele. Tirar um host da lista exige uma sessão com passkey.",
        "Addresses no release may use: an exact host, or *.suffix for everything under it. Taking a host off the list needs a passkey session.",
        "Direcciones que ningún lanzamiento puede usar: un host exacto, o *.sufijo para todo lo que está debajo. Quitar un host de la lista requiere una sesión con passkey.",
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
          if (!valid) return;
          if (await change(clean, true, reason.trim() || null)) {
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
              placeholder={tri(
                lang,
                "*.exemplo.com",
                "*.example.com",
                "*.ejemplo.com",
              )}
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
          <Plus size={14} aria-hidden />
          {tri(lang, "Recusar host", "Refuse host", "Rechazar host")}
        </button>
      </form>
    </Card>
  );
}

function Settings({
  lang,
  settings,
  onChanged,
}: {
  lang: UiLang;
  settings: ArcadeAccessOverview["settings"];
  onChanged: () => void;
}) {
  const [pending, setPending] = useState<string | null>(null);
  const { feedback, clear, fail } = useFeedback();

  async function save(
    name: string,
    changes: {
      require_staff_passkey?: boolean;
      min_player_age?: number;
      rereview_sample_size?: number;
    },
  ) {
    setPending(name);
    clear();
    const answer = await arcadeAct({ do: "arcade_settings", changes });
    setPending(null);
    if (!answer.ok) return fail(answer, lang);
    onChanged();
  }

  return (
    <Card
      title={tri(lang, "Regras do Arcade", "Arcade rules", "Reglas de Arcade")}
      lead={tri(
        lang,
        "Mudar uma regra exige uma sessão com passkey.",
        "Changing a rule needs a passkey session.",
        "Cambiar una regla requiere una sesión con passkey.",
      )}
    >
      <label className="flex min-w-0 items-start justify-between gap-4">
        <span className="grid min-w-0 gap-0.5">
          <span className="text-13 font-semibold text-fg">
            {tri(
              lang,
              "Revisões só com passkey",
              "Reviews need a passkey",
              "Revisiones solo con passkey",
            )}
          </span>
          <span className="text-12 leading-relaxed text-muted">
            {tri(
              lang,
              "Assumir e decidir revisões, restaurar, retirar bloqueios e mudar acessos exigem uma sessão iniciada com passkey.",
              "Claiming and deciding reviews, restoring, clearing blocks and changing access need a session signed in with a passkey.",
              "Asumir y decidir revisiones, restablecer, quitar bloqueos y cambiar accesos requieren una sesión iniciada con passkey.",
            )}
          </span>
        </span>
        <Switch
          checked={settings.require_staff_passkey}
          disabled={Boolean(pending)}
          aria-label={tri(
            lang,
            "Revisões só com passkey",
            "Reviews need a passkey",
            "Revisiones solo con passkey",
          )}
          onCheckedChange={(value) =>
            void save("passkey", { require_staff_passkey: value === true })
          }
        />
      </label>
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
