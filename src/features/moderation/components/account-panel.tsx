"use client";

import {
  Ban,
  Camera,
  ChevronDown,
  ListChecks,
  LoaderCircle,
  MessageSquare,
  MessageSquareOff,
  NotebookPen,
  Search,
  ShieldOff,
  Star,
  TriangleAlert,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { statusPillClass } from "@/components/ui/status-pill";
import { LoadError } from "@/components/ui/load-error";
import { getMediaUrl } from "@/features/media/media-url";
import { moderationRoleLabel } from "@/features/moderation/moderation";
import type {
  ModerationAccountRecord,
  ModerationBan,
  ModerationProfile,
  ModerationWritten,
  ModerationWrittenKind,
  ProfileAction,
} from "@/features/moderation/types";
import { avatarInitial } from "@/features/profile/avatar";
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
  consoleSectionClass,
} from "./console-classes";
import { ModerationTime } from "./moderation-time";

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
  SCREENSHOT: { icon: Camera, label: ["Captura", "Screenshot", "Captura"] },
};

/**
 * Finding an account, and acting on it.
 *
 * The console had no way to reach an account except through a report, which is
 * the wrong way round: most staff work starts from a name somebody sent you.
 */
export function AccountPanel({
  lang,
  actorRole,
  viewerId,
  term,
  searchedTerm,
  onTermChange,
  results,
  bans,
  searching,
  busy,
  onSearch,
  onClear,
  onAct,
  loadContent,
  loadRecord,
  records,
  removedContent,
  onRemoveContent,
}: {
  lang: UiLang;
  actorRole: "MODERATOR" | "ADMIN";
  viewerId: string;
  /** What is in the box now. */
  term: string;
  /**
   * What was last searched. "Nenhum usuário encontrado" used to show as soon
   * as two letters were typed, before anything was searched, because it read
   * the box instead of the search.
   */
  searchedTerm: string;
  onTermChange: (term: string) => void;
  results: ModerationProfile[];
  bans: Map<string, ModerationBan>;
  searching: boolean;
  busy: boolean;
  onSearch: (term: string) => void;
  onClear: () => void;
  onAct: (profile: ModerationProfile, action: ProfileAction) => void;
  /** What this account has written lately, read on demand. */
  loadContent: (profileId: string) => Promise<ModerationWritten[] | null>;
  loadRecord: (profileId: string) => void;
  /** Records read so far: a record, null while it loads, or "failed". */
  records: Map<string, ModerationAccountRecord | null | "failed">;
  /** Ids this session has already taken down, over what the read returned. */
  removedContent: Set<string>;
  onRemoveContent: (item: ModerationWritten) => void;
}) {
  const t = uiText(lang);
  const clean = term.trim();
  const searched = searchedTerm.length >= 2;
  // The results under the box belong to the last search; once the box says
  // something else they are kept, but said to be for the old words.
  const stale = searched && clean !== searchedTerm;

  return (
    <section
      className={consoleSectionClass}
      aria-labelledby="moderation-accounts-title"
    >
      <h2 id="moderation-accounts-title" className="sr-only">
        {tri(lang, "Contas", "Accounts", "Cuentas")}
      </h2>
      <form
        role="search"
        className="flex w-full min-w-0 items-center gap-1.5 rounded-10 border border-control bg-inset p-1 transition-colors duration-(--motion-quick) focus-within:border-brand"
        onSubmit={(event) => {
          event.preventDefault();
          onSearch(clean.slice(0, 32));
        }}
      >
        <label className="flex min-w-0 flex-1 items-center gap-2 pl-2.5 text-muted">
          <Search size={15} aria-hidden className="flex-none" />
          <input
            type="search"
            name="q"
            value={term}
            onChange={(event) => onTermChange(event.target.value)}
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
            className="min-h-10 w-full min-w-0 border-0 bg-transparent text-13 text-fg outline-none placeholder:text-muted [&::-webkit-search-cancel-button]:hidden"
          />
        </label>
        {term && (
          <button
            type="button"
            className="grid size-10 flex-none place-items-center rounded-8 text-muted transition-colors duration-(--motion-quick) hover:bg-hover hover:text-fg focus-visible:outline-2 focus-visible:outline-brand-bright"
            aria-label={t.clearSearch}
            data-ui
            onClick={onClear}
          >
            <X size={15} aria-hidden />
          </button>
        )}
        <button
          type="submit"
          className={consoleButtonClass({ tone: "primary" })}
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

      <div className="mt-3.5 grid min-w-0 gap-2.5" aria-busy={searching}>
        {!searched && !searching && (
          <p className={consoleEmptyClass}>
            {tri(
              lang,
              "Busque por nome ou @usuário para agir sobre uma conta.",
              "Search a name or @handle to act on an account.",
              "Busca un nombre o @usuario para actuar sobre una cuenta.",
            )}
          </p>
        )}
        {searching && (
          <p className={consoleEmptyClass} role="status">
            <LoaderCircle className="spin" size={16} aria-hidden />
            {t.searching}
          </p>
        )}
        {searched && !searching && stale && (
          <p className="m-0 text-11 text-muted" role="status">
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
              ban={bans.get(profile.id)}
              busy={busy}
              onAct={onAct}
              loadContent={loadContent}
              loadRecord={loadRecord}
              record={records.get(profile.id)}
              removedContent={removedContent}
              onRemoveContent={onRemoveContent}
            />
          ))}
      </div>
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
  record: ModerationAccountRecord | null | "failed" | undefined;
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
        "grid min-w-0 grid-cols-[40px_minmax(0,1fr)] gap-x-3 gap-y-3 rounded-11 border bg-raised p-3.5",
        banned ? "border-danger/30" : "border-edge",
      )}
      data-account-card
      data-banned={banned || undefined}
    >
      <span
        className="grid size-10 place-items-center overflow-hidden rounded-full bg-inset text-14 font-semibold text-dim"
        aria-hidden
      >
        {profile.avatar_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={getMediaUrl(profile.avatar_url)}
            alt=""
            className="size-full object-cover"
          />
        ) : (
          avatarInitial(profile)
        )}
      </span>

      <div className="grid min-w-0 gap-1">
        <strong className="flex min-w-0 items-center gap-1.5 text-13 font-[620] text-fg">
          <span className="min-w-0 truncate">{name}</span>
          {profile.verified && <VerifiedNameMark />}
        </strong>
        <span className="truncate text-11 text-muted">@{profile.username}</span>
        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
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
        <blockquote className="col-span-full m-0 grid gap-1 rounded-8 bg-danger/8 px-3 py-2.5 text-11 leading-normal text-dim">
          {ban.reason}
          <small className="text-10 text-muted">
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
            className="m-0 flex flex-wrap items-center gap-2 text-11 text-danger"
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
              className={consoleButtonClass({ tone: "quiet" })}
              data-ui
              onClick={() => loadRecord(profile.id)}
            >
              {tri(lang, "Tentar de novo", "Try again", "Intentar de nuevo")}
            </button>
          </p>
        ) : record ? (
          <AccountRecord record={record} lang={lang} />
        ) : (
          <p className="m-0 flex items-center gap-2 text-11 text-muted">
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
          <p className="m-0 mt-1.5 text-11 text-muted">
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

      <footer className="col-span-full flex min-w-0 flex-wrap gap-2">
        {profile.username && (
          <Link
            href={`/${lang}/u/${profile.username}`}
            target="_blank"
            className={consoleButtonClass({ className: "flex-1 sm:flex-none" })}
            data-ui
          >
            {t.profile}
          </Link>
        )}
        <button
          type="button"
          className={consoleButtonClass({ className: "flex-1 sm:flex-none" })}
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
          <p className="m-0 flex min-h-10 items-center text-11 text-muted italic">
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
                className: "flex-1 sm:flex-none",
              })}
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
                className: "flex-1 sm:flex-none",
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
              className={consoleButtonClass({
                tone: "danger",
                className: "flex-1 sm:flex-none",
              })}
              disabled={busy}
              data-ui
              onClick={() => onAct(profile, banned ? "UNBAN" : "BAN")}
            >
              <Ban size={13} aria-hidden />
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
            return (
              <article
                key={item.id}
                className={cn(
                  "grid min-w-0 grid-cols-[14px_minmax(0,1fr)] items-center gap-x-2.5 gap-y-2 rounded-9 border border-edge bg-inset px-3 py-2.5 text-muted sm:grid-cols-[14px_minmax(0,1fr)_auto]",
                  gone && "opacity-55",
                )}
                data-written-row
                data-removed={gone || undefined}
              >
                <Icon size={13} aria-hidden />
                <div className="grid min-w-0 gap-0.5">
                  <p
                    className={cn(
                      "m-0 line-clamp-2 text-11 leading-normal text-dim",
                      gone && "line-through",
                    )}
                  >
                    {item.body.trim() ||
                      tri(lang, "Sem texto", "No text", "Sin texto")}
                  </p>
                  {/* Kind and context may be cut; the time never is. */}
                  <span className="flex min-w-0 items-baseline gap-1.5 text-10">
                    <span className="min-w-0 truncate">
                      <b className="font-[650] text-dim">
                        {what ? tri(lang, ...what.label) : item.kind}
                      </b>
                      {item.context && ` · ${item.context}`}
                    </span>
                    <ModerationTime
                      value={item.created_at}
                      lang={lang}
                      className="flex-none"
                    />
                  </span>
                </div>
                {gone ? (
                  <span className="col-span-full text-10 font-semibold whitespace-nowrap sm:col-span-1">
                    {tri(lang, "Removido", "Removed", "Eliminado")}
                  </span>
                ) : (
                  <button
                    type="button"
                    className={consoleButtonClass({
                      tone: "danger",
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
