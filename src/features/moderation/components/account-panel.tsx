"use client";

import {
  Ban,
  Camera,
  ChevronDown,
  ExternalLink,
  Gamepad2,
  ListChecks,
  LoaderCircle,
  MessageSquare,
  MessageSquareOff,
  NotebookPen,
  Search,
  ShieldOff,
  Star,
  TriangleAlert,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useId, useState } from "react";
import { Avatar } from "@/components/shared/avatar";
import {
  loadRichText,
  RichText,
} from "@/components/shared/rich-text/lazy-rich-text";
import type { CompactDialectName } from "@/components/shared/rich-text/rich-text";
import { statusPillClass } from "@/components/ui/status-pill";
import { LoadError } from "@/components/ui/load-error";
import { writtenContext } from "@/features/moderation/accounts";
import { moderationRoleLabel } from "@/features/moderation/moderation";
import type { AccountsData } from "@/features/moderation/server/console-read";
import type {
  ModerationAccountRecord,
  ModerationBan,
  ModerationProfile,
  ModerationWritten,
  ModerationWrittenKind,
  ProfileAction,
  Removal,
  RemovalOutcome,
} from "@/features/moderation/types";
import {
  VerifiedMark,
  VerifiedNameMark,
} from "@/features/profile/components/verified-badge";
import { useNow } from "@/shared/hooks/use-now";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { AccountRecord, accountAgeLabel } from "./account-record";
import {
  consoleButtonClass,
  consoleEmptyClass,
  consoleIconButtonClass,
  consolePanelClass,
} from "./console-classes";
import {
  ModerationDialogs,
  removalId,
  type ProfileTarget,
  type RemovalTarget,
} from "./moderation-dialogs";
import { moderate } from "./moderation-request";
import { ModerationTime } from "./moderation-time";
import { commentGifOf, ModerationGif } from "./report-target";

/**
 * The kinds whose words their page draws as Markdown, drawn here in its
 * dialect: a comment as its thread does, a shot's or a clip's description
 * as the gallery does. A list's row holds its name, which is plain; a
 * review's and a session's text stay as written, as in the case's quote.
 */
const DRAWN_KINDS: Partial<Record<ModerationWrittenKind, CompactDialectName>> =
  {
    PROFILE_COMMENT: "comment",
    CONTENT_COMMENT: "comment",
    SCREENSHOT: "caption",
  };

/** What each kind of post is, and the icon that says so at a glance. */
const WRITTEN: Record<
  ModerationWrittenKind,
  { icon: typeof Camera; label: readonly [string, string, string] }
> = {
  REVIEW: { icon: Star, label: ["Avaliação", "Review", "Reseña"] },
  DIARY: { icon: NotebookPen, label: ["Sessão", "Session", "Sesión"] },
  LIST: { icon: ListChecks, label: ["Lista", "List", "Lista"] },
  PROFILE_COMMENT: {
    icon: MessageSquare,
    label: ["Comentário de perfil", "Profile comment", "Comentario de perfil"],
  },
  CONTENT_COMMENT: {
    icon: MessageSquare,
    label: ["Comentário", "Comment", "Comentario"],
  },
  // The account's content does not say which kind each item is.
  SCREENSHOT: {
    icon: Camera,
    label: ["Shot ou clip", "Shot or clip", "Shot o clip"],
  },
  ARCADE_APP: {
    icon: Gamepad2,
    label: ["Jogo do Arcade", "Arcade game", "Juego de Arcade"],
  },
};

type RecordState = ModerationAccountRecord | null | "failed";

/** What a decided action does to the row on screen. */
function applyAction(
  profile: ModerationProfile,
  action: ProfileAction,
): ModerationProfile {
  if (action === "VERIFY") return { ...profile, verified: true };
  if (action === "UNVERIFY") return { ...profile, verified: false };
  return profile;
}

/**
 * Finding an account, and acting on it.
 *
 * The console had no way to reach an account except through a report, which is
 * the wrong way round: most staff work starts from a name somebody sent you.
 * A case's author panel leads here too, with the account already searched.
 *
 * The search is the view's own: it is sent from here and written into the
 * address without reloading anything, and it outlives a visit to the other
 * views. An address that names one (`?q=`) arrives read by the page.
 */
export function AccountsView({
  lang,
  actorRole,
  viewerId,
  data,
  searched: addressTerm,
  hidden,
  onSearched,
}: {
  lang: UiLang;
  actorRole: "MODERATOR" | "ADMIN";
  viewerId: string;
  /** What the page read for the address's search, when it read this view. */
  data: AccountsData | null;
  /** The search the address names. */
  searched: string;
  hidden: boolean;
  /** A search ran: the console writes it into the address. */
  onSearched: (term: string) => void;
}) {
  const t = uiText(lang);
  const [term, setTerm] = useState(addressTerm);
  const [searchedTerm, setSearchedTerm] = useState(data ? addressTerm : "");
  const [results, setResults] = useState<ModerationProfile[]>(
    data?.accounts ?? [],
  );
  const [bans, setBans] = useState<ModerationBan[]>(data?.bans ?? []);
  const [lastData, setLastData] = useState(data);
  // A read from the page (a link to `?q=`, the author panel's "Ver em
  // Contas") replaces what is shown; a visit to another view, which reads
  // nothing for this one, leaves it as it was.
  if (data !== lastData) {
    setLastData(data);
    // Only a read for a search replaces what is shown. Switching to this
    // view reads it with no search in the address, and that read used to
    // land after the reader had started typing and empty the box.
    if (data && addressTerm.length >= 2) {
      // A search from elsewhere (the author panel's "Ver em Contas") fills
      // the box; the echo of the reader's own search leaves what they have
      // typed since.
      const fromElsewhere = addressTerm !== searchedTerm;
      setResults(data.accounts);
      setBans(data.bans);
      setSearchedTerm(addressTerm);
      if (fromElsewhere || term.trim() === searchedTerm) setTerm(addressTerm);
    }
  }
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [records, setRecords] = useState<Map<string, RecordState>>(
    () => new Map(),
  );
  const [removed, setRemoved] = useState<Set<string>>(() => new Set());
  const [pending, setPending] = useState<string | null>(null);
  const [profileTarget, setProfileTarget] = useState<ProfileTarget | null>(
    null,
  );
  const [removal, setRemoval] = useState<RemovalTarget | null>(null);
  const [notice, setNotice] = useState<{ text: string; n: number } | null>(
    null,
  );

  const clean = term.trim();
  const searched = searchedTerm.length >= 2;
  // The results under the box belong to the last search; once the box says
  // something else they are kept, but said to be for the old words.
  const stale = searched && clean !== searchedTerm;
  const banByProfile = new Map(bans.map((ban) => [ban.profile_id, ban]));

  async function runSearch(asked: string) {
    if (asked.length < 2 || searching) return;
    setSearching(true);
    setError(null);
    // `role` cannot be selected from `profiles` any more, and the console is
    // the one caller that needs it. The definer function checks the caller is
    // a moderator, and carries the cap and the escaping with it.
    const answer = await moderate({ do: "search", term: asked });
    if (!answer.ok) {
      setError(
        tri(
          lang,
          "Não foi possível buscar usuários.",
          "Could not search users.",
          "No se pudieron buscar usuarios.",
        ),
      );
      setSearching(false);
      return;
    }
    const found = (answer.data ?? []) as ModerationProfile[];
    if (found.length) {
      try {
        const ids = found.map((profile) => profile.id);
        const states = await fetch(
          `/api/moderation?ids=${encodeURIComponent(ids.join(","))}`,
        );
        if (!states.ok) throw new Error("states unavailable");
        const payload = await states.json();
        if (!Array.isArray(payload.states))
          throw new Error("states unavailable");
        setBans(payload.states as ModerationBan[]);
      } catch {
        setError(
          tri(
            lang,
            "Não foi possível verificar o estado das contas. Tente buscar novamente.",
            "Could not check account status. Try searching again.",
            "No se pudo verificar el estado de las cuentas. Intenta buscar de nuevo.",
          ),
        );
        setSearching(false);
        return;
      }
    } else setBans([]);
    setResults(found);
    setSearchedTerm(asked);
    onSearched(asked);
    setSearching(false);
  }

  const loadRecord = useCallback(async (profileId: string) => {
    setRecords((current) => new Map(current).set(profileId, null));
    const answer = await moderate({ do: "record", profile: profileId });
    setRecords((current) =>
      new Map(current).set(
        profileId,
        answer.ok && answer.data
          ? (answer.data as ModerationAccountRecord)
          : "failed",
      ),
    );
  }, []);

  // With the renderer, so a comment or a shot's description in the list
  // never shows an empty line while that chunk is on its way.
  async function loadContent(profileId: string) {
    const [answer] = await Promise.all([
      moderate({ do: "content", profile: profileId }),
      loadRichText().catch(() => null),
    ]);
    return answer.ok ? ((answer.data ?? []) as ModerationWritten[]) : null;
  }

  const busy = Boolean(pending);

  return (
    <section
      className="grid min-w-0 content-start gap-3"
      hidden={hidden}
      aria-labelledby="moderation-accounts-title"
      data-accounts
    >
      <h2 id="moderation-accounts-title" className="sr-only">
        {tri(lang, "Contas", "Accounts", "Cuentas")}
      </h2>
      <p className="sr-only" role="status" aria-live="polite">
        {notice && <span key={notice.n}>{notice.text}</span>}
      </p>

      <div className={consolePanelClass}>
        <form
          role="search"
          className="flex min-w-0 items-center gap-2 border-b border-line px-2.5 py-2 sm:px-3"
          onSubmit={(event) => {
            event.preventDefault();
            void runSearch(clean.slice(0, 32));
          }}
        >
          <label className="relative flex min-w-0 flex-1 items-center">
            <Search
              size={14}
              aria-hidden
              className="pointer-events-none absolute left-3 text-muted"
            />
            <input
              type="search"
              name="q"
              value={term}
              onChange={(event) => setTerm(event.target.value)}
              minLength={2}
              maxLength={32}
              aria-label={tri(
                lang,
                "Buscar usuário",
                "Search user",
                "Buscar usuario",
              )}
              placeholder={tri(
                lang,
                "Nome ou @usuário",
                "Name or @handle",
                "Nombre o @usuario",
              )}
              className="min-h-10 w-full min-w-0 rounded-8 border border-field bg-(--field-fill) py-0 pr-10 pl-8.5 text-13 text-fg outline-none transition-colors duration-(--motion-quick) placeholder:text-muted hover:border-field-hover focus:border-brand-bright focus-visible:outline-solid focus-visible:outline-1 focus-visible:-outline-offset-2 focus-visible:outline-brand-bright [&::-webkit-search-cancel-button]:hidden"
            />
            {term && (
              <button
                type="button"
                className={consoleIconButtonClass("absolute right-0.5 size-9")}
                aria-label={t.clearSearch}
                data-ui
                onClick={() => {
                  setTerm("");
                  setSearchedTerm("");
                  setResults([]);
                  setBans([]);
                  setError(null);
                  onSearched("");
                }}
              >
                <X size={15} aria-hidden />
              </button>
            )}
          </label>
          <button
            type="submit"
            className={consoleButtonClass({ tone: "solid" })}
            disabled={clean.length < 2 || searching}
            data-ui
          >
            {searching ? (
              <LoaderCircle className="spin" size={14} aria-hidden />
            ) : (
              <Search size={14} aria-hidden />
            )}
            {t.search}
          </button>
        </form>

        <div className="grid min-w-0 gap-3 p-3 sm:p-4" aria-busy={searching}>
          {error && (
            <p
              className="m-0 rounded-10 border border-danger/30 bg-danger/9 px-3.5 py-3 text-13 text-danger"
              role="alert"
            >
              {error}
            </p>
          )}
          {!searched && !searching && (
            <div className={consoleEmptyClass}>
              <Users size={20} aria-hidden className="text-muted" />
              {tri(
                lang,
                "Busque por nome ou @usuário para ver a ficha de uma conta, o que ela publicou, e para agir sobre ela.",
                "Search a name or @handle to see an account's record and posts, and to act on it.",
                "Busca un nombre o @usuario para ver el historial de una cuenta, lo que publicó, y para actuar sobre ella.",
              )}
            </div>
          )}
          {searching && (
            <p className={consoleEmptyClass} role="status">
              <LoaderCircle className="spin" size={16} aria-hidden />
              {t.searching}
            </p>
          )}
          {searched && !searching && stale && (
            <p className="m-0 text-12 text-muted" role="status">
              {tri(
                lang,
                `Resultados para “${searchedTerm}”. Busque de novo para ver os de “${clean}”.`,
                `Results for “${searchedTerm}”. Search again for “${clean}”.`,
                `Resultados para “${searchedTerm}”. Busca de nuevo para ver los de “${clean}”.`,
              )}
            </p>
          )}
          {searched && !searching && results.length === 0 && (
            <p className={consoleEmptyClass} role="status">
              {tri(
                lang,
                `Ninguém encontrado para “${searchedTerm}”.`,
                `Nobody found for “${searchedTerm}”.`,
                `Nadie encontrado para “${searchedTerm}”.`,
              )}
            </p>
          )}
          {!searching &&
            results.map((profile) => (
              <AccountCard
                key={profile.id}
                lang={lang}
                actorRole={actorRole}
                viewerId={viewerId}
                profile={profile}
                ban={banByProfile.get(profile.id)}
                busy={busy}
                onAct={(one, action) =>
                  setProfileTarget({ profile: one, action })
                }
                loadContent={loadContent}
                loadRecord={(id) => void loadRecord(id)}
                record={records.get(profile.id)}
                removedContent={removed}
                onRemoveContent={(item) =>
                  item.kind !== "ARCADE_APP" &&
                  setRemoval({
                    removal:
                      item.kind === "SCREENSHOT"
                        ? {
                            kind: "SCREENSHOT",
                            reports: [],
                            screenshotId: item.id,
                          }
                        : item.kind === "PROFILE_COMMENT" ||
                            item.kind === "CONTENT_COMMENT"
                          ? {
                              kind: "COMMENT",
                              table: item.kind,
                              reports: [],
                              commentId: item.id,
                            }
                          : {
                              kind: "POST",
                              post: item.kind,
                              reports: [],
                              postId: item.id,
                            },
                    note: null,
                  })
                }
              />
            ))}
        </div>
      </div>

      <ModerationDialogs
        lang={lang}
        actorRole={actorRole}
        profileTarget={profileTarget}
        removal={removal}
        pending={pending}
        onClose={() => {
          setProfileTarget(null);
          setRemoval(null);
        }}
        onProfileDone={(profile, action) => {
          setResults((current) =>
            current.map((row) =>
              row.id === profile.id ? applyAction(row, action) : row,
            ),
          );
          void loadRecord(profile.id);
          setNotice((current) => ({
            text: tri(
              lang,
              "Ação aplicada.",
              "Action applied.",
              "Acción aplicada.",
            ),
            n: (current?.n ?? 0) + 1,
          }));
        }}
        onBanChanged={(profileId, ban) =>
          setBans((current) => [
            ...current.filter((row) => row.profile_id !== profileId),
            ...(ban ? [ban] : []),
          ])
        }
        onRemovalDone={(done: Removal, _note, outcome: RemovalOutcome) => {
          // Straight from an account there is no report to call resolved:
          // only the row to cross out, which is down either way.
          if (done.kind !== "SPOILER")
            setRemoved((current) => new Set(current).add(removalId(done)));
          setNotice((current) => ({
            text: outcome.changed
              ? tri(
                  lang,
                  "Conteúdo removido.",
                  "Content removed.",
                  "Contenido quitado.",
                )
              : tri(
                  lang,
                  "Este conteúdo já tinha sido removido.",
                  "This content had already been removed.",
                  "Este contenido ya se había quitado.",
                ),
            n: (current?.n ?? 0) + 1,
          }));
        }}
        setPending={setPending}
      />
    </section>
  );
}

function AccountCard({
  lang,
  actorRole,
  viewerId,
  profile,
  ban,
  busy,
  onAct,
  loadContent,
  loadRecord,
  record,
  removedContent,
  onRemoveContent,
}: {
  lang: UiLang;
  actorRole: "MODERATOR" | "ADMIN";
  viewerId: string;
  profile: ModerationProfile;
  ban: ModerationBan | undefined;
  busy: boolean;
  onAct: (profile: ModerationProfile, action: ProfileAction) => void;
  loadContent: (profileId: string) => Promise<ModerationWritten[] | null>;
  loadRecord: (profileId: string) => void;
  record: RecordState | undefined;
  removedContent: Set<string>;
  onRemoveContent: (item: ModerationWritten) => void;
}) {
  const t = uiText(lang);
  const contentId = useId();
  // A ticking clock rather than the one frozen at mount: a tab left open
  // across the end of a ban used to keep offering to unban somebody the
  // database had already let back in.
  const now = useNow();
  // Read the first time it is asked for and kept afterwards. A failed read
  // stays null and says so, rather than turning into "nothing posted", which
  // is a claim about the account that was not true.
  const [written, setWritten] = useState<ModerationWritten[] | null>(null);
  const [contentFailed, setContentFailed] = useState(false);
  const [openContent, setOpenContent] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (record === undefined) loadRecord(profile.id);
  }, [record, loadRecord, profile.id]);

  const banned = Boolean(
    ban && (!ban.banned_until || new Date(ban.banned_until).getTime() > now),
  );
  const untouchable =
    profile.id === viewerId ||
    profile.role === "ADMIN" ||
    (actorRole === "MODERATOR" && profile.role !== "USER");
  const name = profile.display_name || profile.username || "?";

  function readContent() {
    setLoading(true);
    setContentFailed(false);
    void loadContent(profile.id).then((rows) => {
      setWritten(rows);
      setContentFailed(rows === null);
      setLoading(false);
    });
  }

  return (
    <article
      className={cn(
        "grid min-w-0 grid-cols-[40px_minmax(0,1fr)] gap-x-3 gap-y-3 rounded-10 border bg-raised p-3.5",
        banned ? "border-danger/30" : "border-edge",
      )}
      data-account-card
      data-banned={banned || undefined}
    >
      <Avatar person={profile} size="lg" />

      <div className="grid min-w-0 content-center gap-0.5">
        <strong className="flex min-w-0 items-center gap-1.5 text-14 font-semibold text-fg">
          <span className="min-w-0 truncate">{name}</span>
          {profile.verified && <VerifiedNameMark />}
        </strong>
        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="min-w-0 truncate text-12 text-muted">
            @{profile.username}
          </span>
          {profile.role !== "USER" && (
            <span className={statusPillClass({ tone: "brand" })}>
              {moderationRoleLabel(profile.role, lang)}
            </span>
          )}
          {banned && (
            <span className={statusPillClass({ tone: "danger" })} data-banned>
              {tri(lang, "Banida", "Banned", "Baneada")}
            </span>
          )}
        </span>
      </div>

      {banned && ban && (
        <blockquote className="col-span-full m-0 grid gap-1 rounded-8 bg-danger/8 px-3 py-2.5 text-12 leading-normal text-dim">
          {ban.reason}
          <small className="text-11 text-muted">
            {ban.banned_until ? (
              <>
                {tri(lang, "Termina ", "Ends ", "Termina ")}
                <ModerationTime value={ban.banned_until} lang={lang} />
              </>
            ) : (
              tri(
                lang,
                "Sem data para terminar",
                "No end date",
                "Sin fecha de fin",
              )
            )}
          </small>
        </blockquote>
      )}

      <div className="col-span-full min-w-0">
        {record === "failed" ? (
          <p
            className="m-0 flex flex-wrap items-center gap-2 text-12 text-danger"
            role="alert"
          >
            {tri(
              lang,
              "Não foi possível ler a ficha desta conta.",
              "Could not read this account's record.",
              "No se pudo leer el historial de esta cuenta.",
            )}
            <button
              type="button"
              className={consoleButtonClass({ tone: "quiet", size: "sm" })}
              data-ui
              onClick={() => loadRecord(profile.id)}
            >
              {tri(lang, "Tentar de novo", "Try again", "Intentar de nuevo")}
            </button>
          </p>
        ) : record ? (
          <AccountRecord record={record} lang={lang} />
        ) : (
          <p className="m-0 flex items-center gap-2 text-12 text-muted">
            <span
              className="skeleton-block h-5 w-28 rounded-full"
              aria-hidden
            />
            <span
              className="skeleton-block h-5 w-20 rounded-full"
              aria-hidden
            />
            <span className="sr-only">{t.loading}</span>
          </p>
        )}
        {!record || record === "failed" ? (
          <p className="m-0 mt-1.5 text-12 text-muted">
            {accountAgeLabel(
              Math.max(
                0,
                Math.floor(
                  (now - new Date(profile.created_at).getTime()) / 86_400_000,
                ),
              ),
              lang,
            )}
          </p>
        ) : null}
      </div>

      {/* Two to a row on a phone, every button its full half: five of them
          squeezed into one wrapping row left 60px each, with labels running
          over their borders. */}
      <footer className="col-span-full grid min-w-0 grid-cols-2 gap-2 border-t border-line pt-3 sm:flex sm:flex-wrap">
        {profile.username && (
          <Link
            href={`/${lang}/u/${profile.username}`}
            target="_blank"
            className={consoleButtonClass({ className: "w-full sm:w-auto" })}
            data-ui
          >
            <ExternalLink size={13} aria-hidden />
            {t.profile}
          </Link>
        )}
        <button
          type="button"
          className={consoleButtonClass({ className: "w-full sm:w-auto" })}
          aria-expanded={openContent}
          aria-controls={contentId}
          disabled={loading}
          data-ui
          onClick={() => {
            const next = !openContent;
            setOpenContent(next);
            if (next && !written && !loading) readContent();
          }}
        >
          {loading ? (
            <LoaderCircle className="spin" size={13} aria-hidden />
          ) : (
            <ChevronDown
              size={13}
              aria-hidden
              className={cn(
                "transition-transform duration-(--motion-quick)",
                openContent && "rotate-180",
              )}
            />
          )}
          {tri(lang, "Conteúdo", "Content", "Contenido")}
        </button>
        {untouchable ? (
          <p className="col-span-2 m-0 flex min-h-10 items-center text-12 text-muted italic sm:ml-auto">
            {profile.id === viewerId
              ? tri(
                  lang,
                  "Esta é a sua conta.",
                  "This is your account.",
                  "Esta es tu cuenta.",
                )
              : tri(
                  lang,
                  "Conta da equipe: fora do seu alcance.",
                  "Staff account: beyond your reach.",
                  "Cuenta del equipo: fuera de tu alcance.",
                )}
          </p>
        ) : (
          <>
            <button
              type="button"
              className={consoleButtonClass({
                className: "w-full sm:ml-auto sm:w-auto",
              })}
              disabled={busy}
              data-ui
              onClick={() =>
                onAct(profile, profile.verified ? "UNVERIFY" : "VERIFY")
              }
            >
              {profile.verified ? (
                <ShieldOff size={13} aria-hidden />
              ) : (
                <VerifiedMark size={13} />
              )}
              {profile.verified
                ? tri(lang, "Retirar selo", "Unverify", "Quitar verificación")
                : tri(lang, "Verificar", "Verify", "Verificar")}
            </button>
            <button
              type="button"
              className={consoleButtonClass({ className: "w-full sm:w-auto" })}
              disabled={busy}
              data-ui
              onClick={() => onAct(profile, "WARN")}
            >
              <TriangleAlert size={13} aria-hidden />
              {tri(lang, "Avisar", "Warn", "Avisar")}
            </button>
            <button
              type="button"
              className={consoleButtonClass({
                tone: banned ? "neutral" : "danger",
                className: "col-span-2 w-full sm:w-auto",
              })}
              disabled={busy}
              data-ui
              onClick={() => onAct(profile, banned ? "UNBAN" : "BAN")}
            >
              {banned ? (
                <UserCheck size={13} aria-hidden />
              ) : (
                <Ban size={13} aria-hidden />
              )}
              {banned
                ? tri(lang, "Desbanir", "Unban", "Desbanear")
                : tri(lang, "Banir", "Ban", "Banear")}
            </button>
          </>
        )}
      </footer>

      {/* What the account actually wrote, so it can come down without waiting
          for somebody to report each piece. */}
      <div
        id={contentId}
        hidden={!openContent || loading}
        className="col-span-full grid min-w-0 gap-1.5 border-t border-line pt-3"
      >
        {contentFailed ? (
          <LoadError
            lang={lang}
            what={tri(
              lang,
              "o conteúdo da conta",
              "the account's content",
              "el contenido de la cuenta",
            )}
            onRetry={readContent}
          />
        ) : written && written.length === 0 ? (
          <p className={cn(consoleEmptyClass, "min-h-14")}>
            {tri(
              lang,
              "Nada publicado por esta conta.",
              "Nothing posted by this account.",
              "Nada publicado por esta cuenta.",
            )}
          </p>
        ) : (
          written?.map((item) => {
            const gone = item.removed || removedContent.has(item.id);
            const what = WRITTEN[item.kind];
            const Icon = what?.icon ?? MessageSquare;
            const context = writtenContext(item, lang);
            const dialect = item.body.trim() ? DRAWN_KINDS[item.kind] : null;
            // A comment's GIF, when the row carries one; a comment that is
            // a GIF alone is its still, not "Sem texto".
            const gif = commentGifOf(item);
            return (
              <article
                key={item.id}
                className={cn(
                  "grid min-w-0 grid-cols-[14px_minmax(0,1fr)] items-center gap-x-2.5 gap-y-2 rounded-8 border border-edge bg-inset px-3 py-2.5 text-muted sm:grid-cols-[14px_minmax(0,1fr)_auto]",
                  gone && "opacity-55",
                )}
                data-written-row
                data-removed={gone || undefined}
              >
                <Icon size={13} aria-hidden />
                <div className="grid min-w-0 gap-0.5">
                  {/* A comment as its thread draws it and a description as
                      its shot's page does, Markdown read and spoilers shown
                      with their mark: the console labels what was covered
                      rather than hiding it. */}
                  {dialect ? (
                    <RichText
                      text={item.body}
                      dialect={dialect}
                      lang={lang}
                      showSpoilers
                      className={cn(
                        "line-clamp-2 text-13 leading-normal text-dim",
                        gone && "line-through",
                      )}
                    />
                  ) : (
                    (item.body.trim() || !gif) && (
                      <p
                        className={cn(
                          "m-0 line-clamp-2 text-13 leading-normal text-dim",
                          gone && "line-through",
                        )}
                      >
                        {item.body.trim() ||
                          tri(lang, "Sem texto", "No text", "Sin texto")}
                      </p>
                    )
                  )}
                  {gif && <ModerationGif gif={gif} lang={lang} size="row" />}
                  {/* Kind and where it sits may be cut; the time never is. */}
                  <span className="flex min-w-0 items-baseline gap-1.5 text-11">
                    <span className="min-w-0 truncate">
                      <b className="font-semibold text-dim">
                        {what ? tri(lang, ...what.label) : item.kind}
                      </b>
                      {context && ` · ${context}`}
                    </span>
                    <ModerationTime
                      value={item.created_at}
                      lang={lang}
                      className="flex-none"
                    />
                  </span>
                </div>
                {gone ? (
                  <span className="col-span-full text-11 font-semibold whitespace-nowrap sm:col-span-1">
                    {tri(lang, "Removido", "Removed", "Eliminado")}
                  </span>
                ) : item.kind === "ARCADE_APP" ? (
                  // A game is not taken down from here: it is suspended in
                  // the Arcade view, where its checks and timeline are.
                  <Link
                    href={`/${lang}/moderation?view=arcade&arcade=published&app=${item.id}`}
                    className={consoleButtonClass({
                      size: "sm",
                      className: "col-span-full sm:col-span-1",
                    })}
                    data-ui
                  >
                    <Gamepad2 size={12} aria-hidden />
                    {tri(
                      lang,
                      "Ver no Arcade",
                      "Open in Arcade",
                      "Ver en Arcade",
                    )}
                  </Link>
                ) : (
                  <button
                    type="button"
                    className={consoleButtonClass({
                      tone: "danger",
                      size: "sm",
                      className: "col-span-full sm:col-span-1",
                    })}
                    disabled={busy || untouchable}
                    data-ui
                    onClick={() => onRemoveContent(item)}
                  >
                    <MessageSquareOff size={12} aria-hidden />
                    {t.remove}
                  </button>
                )}
              </article>
            );
          })
        )}
      </div>
    </article>
  );
}
