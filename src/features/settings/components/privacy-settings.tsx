"use client";
import { getMediaUrl } from "@/features/media/media-url";
import { avatarInitial } from "@/features/profile/avatar";

import { ShallowLink } from "@/components/shared/shallow-link";
import type { CommentScope } from "@/features/privacy/comment-scope";
import type { Visibility } from "@/features/privacy/visibility";
import {
  AlertTriangle,
  Check,
  CheckCheck,
  Eye,
  Flame,
  Info,
  LibraryBig,
  LoaderCircle,
  LockKeyhole,
  MessageCircle,
  MessagesSquare,
  Search,
  UserX,
} from "lucide-react";
import Link from "next/link";
import { api, settle, isReadAccessFailure } from "@/shared/api/api-client";
import { useApi } from "@/shared/hooks/use-api";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { LoadError } from "@/components/ui/load-error";
import * as Dialog from "@/components/ui/dialog";
import { eyebrowClass } from "@/components/ui/eyebrow";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogDescriptionClass,
  dialogFooterClass,
  dialogMarkClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import {
  SteamIcon,
  TwitchIcon,
  XboxIcon,
} from "@/components/shared/provider-icons";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
import { SearchSubmit } from "@/features/search/components/search-submit";
import { tri, uiText } from "@/shared/i18n/ui-text";
import type { UiLang } from "@/shared/i18n/ui-text";
import { localDate } from "@/shared/utils/dates";
import { cn } from "@/shared/utils/utils";
import {
  ChoiceDot,
  SettingsCard,
  SettingsResult,
  SettingsSwitchRow,
  settingsButtonClass,
  settingsChoiceClass,
  settingsChoiceGridClass,
  settingsChoiceItemClass,
  settingsEmptyClass,
  settingsErrorClass,
  settingsPrimaryButtonClass,
  settingsRowClass,
} from "./settings-card";

type Scope = CommentScope;
type Audience = "EVERYONE" | "FOLLOWERS";

/**
 * One row of either list. The API also sends `avatar_url` and `created_at`
 * for blocks (the date the block was made) and for requests (the date it was
 * asked), and both are drawn: a letter in a circle and no date was what the
 * blocked list used to show, while the request list beside it had the
 * pictures all along.
 */
type Person = {
  id: string;
  username: string;
  display_name: string | null;
  avatar_url?: string | null;
  created_at?: string;
};
export type FollowRequest = Person & { avatar_url: string | null };

type ListName = "requests" | "blocked";
type PeopleList = {
  rows: Person[];
  count: number;
  /**
   * How many rows of the server's ordering are behind us. A page read adds
   * its rows; answering a request or unblocking someone takes one away,
   * because the server's list just got one shorter and everything after it
   * moved up a place.
   */
  fetched: number;
  pageSize: number;
  /** The search the rows answer, so an empty result can say what it missed. */
  answered: string;
};

const LIST_PATHS: Record<ListName, string> = {
  requests: "social/follow-requests",
  blocked: "social/blocks",
};

/**
 * The page that holds the next row nobody has seen.
 *
 * The API pages by number, not by offset, so the next row is found by the
 * page it falls on. Working the number out from a size written here (20)
 * while the server pages by 50 asked for page 3 after the first 50 rows and
 * skipped 51 to 100. The size is the one the server reported, and a page that
 * begins before the next unseen row repeats a few known rows, which
 * `mergeRows` drops.
 */
export function nextListPage(fetched: number, pageSize: number) {
  return Math.floor(fetched / Math.max(1, pageSize)) + 1;
}

/** Adds a page to what is shown, without repeating a row already there. */
export function mergeRows<T extends { id: string }>(shown: T[], page: T[]) {
  const seen = new Set(shown.map((row) => row.id));
  return [...shown, ...page.filter((row) => !seen.has(row.id))];
}

/**
 * Whether the whole waiting list can be answered at once: two or more
 * requests (one has its own buttons), and no search narrowing what is shown,
 * because the answer covers every request, not only the ones on screen.
 */
export function offersBulkAnswer(list: {
  count: number;
  answered: string;
  query: string;
  failed: boolean;
}) {
  return list.count > 1 && !list.answered && !list.query.trim() && !list.failed;
}

/**
 * How many requests opening the account would accept, or null when that is
 * not known: the list could not be read, a read is still on its way (a retry
 * clears the failure as it starts, while the count is still the failed
 * read's 0), or a search is narrowing it (the server then counts the
 * matches, not everyone waiting).
 *
 * Opening the account approves every waiting request, so it asks first
 * unless this is a known zero. It used to ask only when the count on screen
 * was above zero, and a failed read or a search with no matches both left
 * that count at 0: the switch opened the account without a word.
 */
export function waitingRequestCount(list: {
  count: number;
  answered: string;
  failed: boolean;
  reading: boolean;
}) {
  return list.failed || list.reading || list.answered ? null : list.count;
}

/**
 * Which lists have a read on its way, after one starts or settles. One flag
 * per list: a single slot held the last list read, so a search of the
 * blocked accounts during a retry of the requests made the requests look
 * settled at the failed read's 0, and opening the account accepted everyone
 * waiting without asking.
 */
export function markReading(
  reading: Record<ListName, boolean>,
  list: ListName,
  on: boolean,
) {
  return reading[list] === on ? reading : { ...reading, [list]: on };
}

/** What answering every request did, in a sentence for the card. */
export function bulkAnswerResult(
  approve: boolean,
  answered: number,
  lang: UiLang,
) {
  const n = answered.toLocaleString(lang);
  if (answered === 0)
    return tri(
      lang,
      "Nenhuma solicitação estava esperando.",
      "No requests were waiting.",
      "Ninguna solicitud estaba esperando.",
    );
  if (approve)
    return answered === 1
      ? tri(
          lang,
          "1 solicitação aceita. Essa pessoa agora segue você.",
          "1 request accepted. That person now follows you.",
          "1 solicitud aceptada. Esa persona ahora te sigue.",
        )
      : tri(
          lang,
          `${n} solicitações aceitas. Essas pessoas agora seguem você.`,
          `${n} requests accepted. Those people now follow you.`,
          `${n} solicitudes aceptadas. Esas personas ahora te siguen.`,
        );
  return answered === 1
    ? tri(
        lang,
        "1 solicitação recusada.",
        "1 request declined.",
        "1 solicitud rechazada.",
      )
    : tri(
        lang,
        `${n} solicitações recusadas.`,
        `${n} requests declined.`,
        `${n} solicitudes rechazadas.`,
      );
}

function startList(rows: Person[], fetched: number, total: number) {
  return {
    rows,
    count: total,
    fetched,
    // A first page that was not the whole list was a full page, so its
    // length is the server's page size until a read reports it.
    pageSize: Math.max(1, fetched),
    answered: "",
  } satisfies PeopleList;
}

/**
 * One picker for every choice on this tab, so they cannot drift apart.
 *
 * Built on the shared radio group rather than on buttons wearing
 * `role="radio"`: a real radio group is one tab stop that the arrow keys move
 * within. Named by the card's heading, because two of the groups offer the
 * same three words and a screen reader otherwise heard "radio group" for
 * each with nothing to tell profile comments from post comments. Laid out
 * with no option alone on a row (`settingsChoiceGridClass`).
 */
function ScopePicker<T extends string>({
  value,
  options,
  disabled,
  labelledBy,
  onPick,
}: {
  value: T | null;
  options: Array<[T, string]>;
  disabled: boolean;
  labelledBy: string;
  onPick: (next: T) => void;
}) {
  return (
    <div className="@container">
      <RadioGroup
        className={settingsChoiceGridClass(options.length)}
        value={value}
        disabled={disabled}
        aria-labelledby={labelledBy}
        onValueChange={(next) => onPick(next as T)}
      >
        {options.map(([option, label]) => (
          <RadioGroupItem
            className={settingsChoiceItemClass}
            key={option}
            value={option}
          >
            <span className={settingsChoiceClass}>
              <span className="min-w-0">{label}</span>
              <ChoiceDot />
            </span>
          </RadioGroupItem>
        ))}
      </RadioGroup>
    </div>
  );
}

type Field =
  | "privacy"
  | "visibility"
  | "library"
  | "scope"
  | "contentScope"
  | "twitch"
  | "steam"
  | "xbox"
  | "missions"
  | "requests"
  | "blocked";

export function PrivacySettings({
  initialScope,
  initialContentScope,
  initialVisibility,
  initialLibraryVisibility,
  initialPrivate,
  initialTwitchUsername,
  initialTwitchLive,
  initialSteamConnected,
  initialSteamPlaying,
  initialXboxConnected,
  initialXboxPlaying,
  initialMissionStreak = true,
  initialRequests,
  initialBlocked,
  initialRequestsFetched,
  initialBlockedFetched,
  requestTotal,
  blockedTotal,
  requestsReadFailed = false,
  blockedReadFailed = false,
  lang,
}: {
  initialScope: Scope;
  initialContentScope: Scope;
  initialVisibility: Audience;
  /**
   * The library's own setting. Read here when the page did not pass it, so
   * the card works before the caller knows about it.
   */
  initialLibraryVisibility?: Visibility;
  initialPrivate: boolean;
  /** Null when no Twitch account is linked. */
  initialTwitchUsername: string | null;
  initialTwitchLive: boolean;
  initialSteamConnected: boolean;
  initialSteamPlaying: boolean;
  initialXboxConnected: boolean;
  initialXboxPlaying: boolean;
  /** Whether the profile and the people who follow you see your mission streak. */
  initialMissionStreak?: boolean;
  initialRequests: FollowRequest[];
  initialBlocked: Person[];
  initialRequestsFetched: number;
  initialBlockedFetched: number;
  requestTotal: number;
  blockedTotal: number;
  /**
   * The page could not read the list. Its card says so with a retry instead
   * of an empty list, which would claim nobody is blocked or waiting.
   */
  requestsReadFailed?: boolean;
  blockedReadFailed?: boolean;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const [scope, setScope] = useState(initialScope);
  const [contentScope, setContentScope] = useState(initialContentScope);
  const [visibility, setVisibility] = useState(initialVisibility);
  const [isPrivate, setIsPrivate] = useState(initialPrivate);
  const [twitchLive, setTwitchLive] = useState(initialTwitchLive);
  const [steamPlaying, setSteamPlaying] = useState(initialSteamPlaying);
  const [xboxPlaying, setXboxPlaying] = useState(initialXboxPlaying);
  const [missionStreak, setMissionStreak] = useState(initialMissionStreak);
  const ownProfile = useApi<{ data: { library_visibility: Visibility } }>(
    initialLibraryVisibility ? null : "/profile",
  );
  const [libraryChoice, setLibraryChoice] = useState<Visibility | null>(null);
  const library =
    libraryChoice ??
    initialLibraryVisibility ??
    ownProfile.payload?.data.library_visibility ??
    null;
  const [lists, setLists] = useState<Record<ListName, PeopleList>>({
    requests: startList(initialRequests, initialRequestsFetched, requestTotal),
    blocked: startList(initialBlocked, initialBlockedFetched, blockedTotal),
  });
  // Both lists are paged from the server and searched as you type. Someone
  // with hundreds of blocks used to have every row loaded at once, with no way
  // to find one account among them.
  const [queries, setQueries] = useState<Record<ListName, string>>({
    requests: "",
    blocked: "",
  });
  const [reading, setReading] = useState<Record<ListName, boolean>>({
    requests: false,
    blocked: false,
  });
  const [pending, setPending] = useState<string | null>(null);
  // Each failure belongs to the card whose control produced it. One shared
  // message used to sit at the foot of the last card, so a switch snapped back
  // while its reason was off screen.
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [openingAccount, setOpeningAccount] = useState(false);
  const [decliningAll, setDecliningAll] = useState(false);
  // What the last "accept all" or "decline all" did, said in the card.
  const [requestsResult, setRequestsResult] = useState<string | null>(null);
  const generations = useRef<Record<ListName, number>>({
    requests: 0,
    blocked: 0,
  });
  const searchTimers = useRef<Partial<Record<ListName, number>>>({});
  const [listErrors, setListErrors] = useState<
    Partial<Record<ListName, { query: string; page: number }>>
  >(() => ({
    ...(requestsReadFailed ? { requests: { query: "", page: 1 } } : {}),
    ...(blockedReadFailed ? { blocked: { query: "", page: 1 } } : {}),
  }));

  useEffect(() => {
    const timers = searchTimers.current;
    return () => {
      for (const timer of Object.values(timers)) window.clearTimeout(timer);
    };
  }, []);

  function fail(field: Field, text: string) {
    setErrors((current) => ({ ...current, [field]: text }));
  }

  function clearError(field: Field) {
    setErrors((current) =>
      current[field] ? { ...current, [field]: undefined } : current,
    );
  }

  async function readList(list: ListName, query: string, page: number) {
    const generation = ++generations.current[list];
    setReading((current) => markReading(current, list, true));
    setListErrors((current) => ({ ...current, [list]: undefined }));
    const term = query.trim();
    try {
      const parameters = new URLSearchParams({ page: String(page) });
      if (term) parameters.set("q", term);
      const answer = await api.get<{
        data: Person[];
        page: { number: number; size: number; total_items: number };
      }>(`/${LIST_PATHS[list]}?${parameters}`);
      if (generations.current[list] !== generation) return;
      setLists((current) => ({
        ...current,
        [list]: {
          rows:
            page === 1
              ? answer.data
              : mergeRows(current[list].rows, answer.data),
          count: answer.page.total_items,
          fetched:
            (answer.page.number - 1) * answer.page.size + answer.data.length,
          pageSize: answer.page.size,
          answered: term,
        },
      }));
    } catch (error) {
      if (generations.current[list] !== generation) return;
      if (isReadAccessFailure(error))
        setLists((current) => ({
          ...current,
          [list]: { ...current[list], rows: [], count: 0, fetched: 0 },
        }));
      setListErrors((current) => ({ ...current, [list]: { query, page } }));
    } finally {
      if (generations.current[list] === generation)
        setReading((current) => markReading(current, list, false));
    }
  }

  /** Searches a moment after typing stops; Enter or the button search now. */
  function typeQuery(list: ListName, query: string) {
    setQueries((current) => ({ ...current, [list]: query }));
    window.clearTimeout(searchTimers.current[list]);
    searchTimers.current[list] = window.setTimeout(
      () => void readList(list, query, 1),
      350,
    );
  }

  function searchNow(list: ListName) {
    window.clearTimeout(searchTimers.current[list]);
    void readList(list, queries[list], 1);
  }

  function loadMore(list: ListName) {
    const current = lists[list];
    void readList(
      list,
      current.answered,
      nextListPage(current.fetched, current.pageSize),
    );
  }

  function retryList(list: ListName) {
    const failed = listErrors[list];
    if (failed) void readList(list, failed.query, failed.page);
  }

  /** A row answered or unblocked: gone from the list and from its count. */
  function dropRow(list: ListName, id: string) {
    setLists((current) => ({
      ...current,
      [list]: {
        ...current[list],
        rows: current[list].rows.filter((row) => row.id !== id),
        count: Math.max(0, current[list].count - 1),
        fetched: Math.max(0, current[list].fetched - 1),
      },
    }));
  }

  /** One PATCH, its optimistic change undone if it fails. */
  async function saveField(
    field: Field,
    body: Record<string, unknown>,
    rollback: () => void,
  ) {
    setPending(field);
    clearError(field);
    const { error } = await settle(
      api.patch<{ data: unknown }>("/profile", body),
    );
    if (error) {
      rollback();
      fail(field, t.couldNotSave);
    }
    setPending(null);
    return !error;
  }

  async function updatePrivacy(next: boolean, confirmed = false) {
    if (pending) return;
    // Opening the account approves every request that is waiting, which is
    // not something to do by brushing a switch: it asks first, including when
    // how many are waiting is not known.
    if (!next && !confirmed && waiting !== 0) {
      setOpeningAccount(true);
      return;
    }
    setOpeningAccount(false);
    const previous = isPrivate;
    setIsPrivate(next);
    const saved = await saveField("privacy", { is_private: next }, () =>
      setIsPrivate(previous),
    );
    if (saved && !next)
      setLists((current) => ({
        ...current,
        requests: { ...current.requests, rows: [], count: 0, fetched: 0 },
      }));
  }

  async function updateVisibility(next: Audience) {
    if (pending) return;
    const previous = visibility;
    setVisibility(next);
    await saveField("visibility", { profile_visibility: next }, () =>
      setVisibility(previous),
    );
  }

  async function updateLibrary(next: Visibility) {
    if (pending || !library) return;
    const previous = library;
    setLibraryChoice(next);
    await saveField("library", { library_visibility: next }, () =>
      setLibraryChoice(previous),
    );
  }

  async function updateScope(next: Scope) {
    if (pending) return;
    const previous = scope;
    setScope(next);
    await saveField("scope", { profile_comment_scope: next }, () =>
      setScope(previous),
    );
  }

  async function updateContentScope(next: Scope) {
    if (pending) return;
    const previous = contentScope;
    setContentScope(next);
    await saveField("contentScope", { content_comment_scope: next }, () =>
      setContentScope(previous),
    );
  }

  async function updateTwitchLive(next: boolean) {
    if (pending) return;
    const previous = twitchLive;
    setTwitchLive(next);
    await saveField("twitch", { twitch_live_visible: next }, () =>
      setTwitchLive(previous),
    );
  }

  async function updateSteamPlaying(next: boolean) {
    if (pending) return;
    const previous = steamPlaying;
    setSteamPlaying(next);
    await saveField("steam", { steam_playing_visible: next }, () =>
      setSteamPlaying(previous),
    );
  }

  async function updateXboxPlaying(next: boolean) {
    if (pending) return;
    const previous = xboxPlaying;
    setXboxPlaying(next);
    await saveField("xbox", { xbox_playing_visible: next }, () =>
      setXboxPlaying(previous),
    );
  }

  async function updateMissionStreak(next: boolean) {
    if (pending) return;
    const previous = missionStreak;
    setMissionStreak(next);
    await saveField("missions", { mission_streak_visible: next }, () =>
      setMissionStreak(previous),
    );
  }

  async function reviewRequest(person: Person, approve: boolean) {
    if (pending) return;
    setPending(`request-${person.id}`);
    clearError("requests");
    setRequestsResult(null);
    const { error } = await settle(
      approve
        ? api.put<{ data: unknown }>(
            `/social/follow-requests/${person.username}`,
          )
        : api.delete<{ data: unknown }>(
            `/social/follow-requests/${person.username}`,
          ),
    );
    if (error)
      fail(
        "requests",
        tri(
          lang,
          "Não foi possível responder.",
          "Could not respond.",
          "No se pudo responder.",
        ),
      );
    else dropRow("requests", person.id);
    setPending(null);
  }

  /**
   * Every waiting request answered in one call, then the list read again:
   * whatever arrived meanwhile shows up instead of an empty list that is
   * only true on this screen.
   */
  async function answerAllRequests(approve: boolean) {
    if (pending) return;
    setDecliningAll(false);
    setPending(approve ? "requests-approve-all" : "requests-decline-all");
    clearError("requests");
    setRequestsResult(null);
    // Both verbs answer how many they took; only the name differs.
    const request = approve
      ? api
          .put<{ data: { approved: number } }>("/social/follow-requests", {
            all: true,
          })
          .then(({ data }) => ({ data: data.approved }))
      : api
          .delete<{ data: { declined: number } }>(
            "/social/follow-requests?all=true",
          )
          .then(({ data }) => ({ data: data.declined }));
    const { data: answered, error } = await settle(request);
    setPending(null);
    if (error || typeof answered !== "number") {
      fail(
        "requests",
        tri(
          lang,
          "Não foi possível responder às solicitações.",
          "Could not answer the requests.",
          "No se pudo responder a las solicitudes.",
        ),
      );
      return;
    }
    setRequestsResult(bulkAnswerResult(approve, answered, lang));
    // Every row on screen was answered; the read brings back only newcomers.
    setLists((current) => ({
      ...current,
      requests: { ...current.requests, rows: [], count: 0, fetched: 0 },
    }));
    await readList("requests", "", 1);
  }

  async function unblock(person: Person) {
    if (pending) return;
    setPending(`blocked-${person.id}`);
    clearError("blocked");
    const { error } = await settle(
      api.delete<{ data: unknown }>(`/social/blocks/${person.username}`),
    );
    if (error)
      fail(
        "blocked",
        tri(
          lang,
          "Não foi possível desbloquear.",
          "Could not unblock.",
          "No se pudo desbloquear.",
        ),
      );
    else dropRow("blocked", person.id);
    setPending(null);
  }

  const spinner = (field: Field) =>
    pending === field ? (
      <LoaderCircle className="spin text-muted" size={14} aria-hidden />
    ) : null;

  const requests = lists.requests;
  const blocked = lists.blocked;
  const waiting = waitingRequestCount({
    count: requests.count,
    answered: requests.answered,
    failed: Boolean(listErrors.requests),
    reading: reading.requests,
  });

  return (
    <div className="grid min-w-0 gap-3">
      <SettingsCard
        id="privacy-account-title"
        icon={LockKeyhole}
        title={tri(lang, "Conta privada", "Private account", "Cuenta privada")}
        description={tri(
          lang,
          "Decide quem pode seguir você: com a conta privada, cada pedido espera a sua aprovação. Quem já segue continua seguindo, e abrir a conta aceita os pedidos que estiverem esperando. Quem vê o seu perfil é o ajuste logo abaixo.",
          "Decides who can follow you: with a private account, every request waits for your approval. Current followers stay, and opening the account accepts the requests that are waiting. Who sees your profile is the setting right below.",
          "Decide quién puede seguirte: con la cuenta privada, cada solicitud espera tu aprobación. Quien ya te sigue continúa, y abrir la cuenta acepta las solicitudes que estén esperando. Quién ve tu perfil es el ajuste de abajo.",
        )}
      >
        <SettingsSwitchRow
          title={
            isPrivate
              ? tri(
                  lang,
                  "Sua conta está privada",
                  "Your account is private",
                  "Tu cuenta está privada",
                )
              : tri(
                  lang,
                  "Sua conta está pública",
                  "Your account is public",
                  "Tu cuenta está pública",
                )
          }
          detail={
            isPrivate
              ? tri(
                  lang,
                  "Novos seguidores precisam da sua aprovação.",
                  "New followers need your approval.",
                  "Los nuevos seguidores necesitan tu aprobación.",
                )
              : tri(
                  lang,
                  "Qualquer pessoa pode seguir você sem pedir.",
                  "Anyone can follow you without asking.",
                  "Cualquiera puede seguirte sin pedirlo.",
                )
          }
          busy={spinner("privacy")}
          control={
            <Switch
              checked={isPrivate}
              disabled={Boolean(pending)}
              aria-label={tri(
                lang,
                "Conta privada",
                "Private account",
                "Cuenta privada",
              )}
              onCheckedChange={(checked) => void updatePrivacy(checked)}
            />
          }
        />
        <FieldError text={errors.privacy} />

        {isPrivate && (
          <div className="grid min-w-0 gap-2.5 border-t border-line pt-4">
            <h3 className={cn(eyebrowClass, "m-0 flex items-center gap-2")}>
              {tri(
                lang,
                "Solicitações para seguir",
                "Follow requests",
                "Solicitudes para seguir",
              )}
              {/* No count after a failed read: the 0 it held claimed nobody
                  was waiting, beside the message saying the list is missing. */}
              {!listErrors.requests && (
                <b className="grid h-5 min-w-5 place-items-center rounded-6 bg-raised px-1.5 text-10 text-dim">
                  {requests.count}
                </b>
              )}
            </h3>
            <PrivacyListSearch
              value={queries.requests}
              busy={reading.requests}
              placeholder={tri(
                lang,
                "Buscar solicitação",
                "Search requests",
                "Buscar solicitud",
              )}
              lang={lang}
              onChange={(next) => typeQuery("requests", next)}
              onSubmit={() => searchNow("requests")}
            />
            {offersBulkAnswer({
              count: requests.count,
              answered: requests.answered,
              query: queries.requests,
              failed: Boolean(listErrors.requests),
            }) && (
              <div className="flex min-w-0 flex-wrap gap-1.5 max-sm:*:flex-1">
                <button
                  type="button"
                  className={settingsButtonClass}
                  data-ui
                  disabled={Boolean(pending)}
                  onClick={() => void answerAllRequests(true)}
                >
                  {pending === "requests-approve-all" ? (
                    <LoaderCircle className="spin" size={13} aria-hidden />
                  ) : (
                    <CheckCheck size={13} aria-hidden />
                  )}
                  {tri(lang, "Aceitar todas", "Accept all", "Aceptar todas")}
                </button>
                <button
                  type="button"
                  className={settingsButtonClass}
                  data-ui
                  disabled={Boolean(pending)}
                  onClick={() => setDecliningAll(true)}
                >
                  {pending === "requests-decline-all" && (
                    <LoaderCircle className="spin" size={13} aria-hidden />
                  )}
                  {tri(lang, "Recusar todas", "Decline all", "Rechazar todas")}
                </button>
              </div>
            )}
            {listErrors.requests && (
              <LoadError
                lang={lang}
                onRetry={() => retryList("requests")}
                what={tri(
                  lang,
                  "as solicitações",
                  "the requests",
                  "las solicitudes",
                )}
              />
            )}
            {requests.rows.length === 0 ? (
              listErrors.requests || reading.requests ? null : (
                <EmptyList>
                  {requests.answered
                    ? tri(
                        lang,
                        `Nenhuma solicitação para “${requests.answered}”.`,
                        `No requests match “${requests.answered}”.`,
                        `Ninguna solicitud para “${requests.answered}”.`,
                      )
                    : tri(
                        lang,
                        "Ninguém está esperando a sua aprovação.",
                        "Nobody is waiting for your approval.",
                        "Nadie está esperando tu aprobación.",
                      )}
                </EmptyList>
              )
            ) : (
              <ul className="m-0 grid list-none gap-2 p-0">
                {requests.rows.map((person) => (
                  <li
                    key={person.id}
                    className={cn(settingsRowClass, "max-sm:flex-wrap")}
                  >
                    <PersonLink person={person} lang={lang} />
                    <div className="flex flex-none gap-1.5 max-sm:w-full max-sm:*:flex-1">
                      <button
                        type="button"
                        className={settingsPrimaryButtonClass}
                        data-ui
                        disabled={Boolean(pending)}
                        onClick={() => void reviewRequest(person, true)}
                      >
                        {pending === `request-${person.id}` ? (
                          <LoaderCircle
                            className="spin"
                            size={13}
                            aria-hidden
                          />
                        ) : (
                          <Check size={13} aria-hidden />
                        )}
                        {tri(lang, "Aceitar", "Accept", "Aceptar")}
                      </button>
                      <button
                        type="button"
                        className={settingsButtonClass}
                        data-ui
                        disabled={Boolean(pending)}
                        onClick={() => void reviewRequest(person, false)}
                      >
                        {tri(lang, "Recusar", "Decline", "Rechazar")}
                      </button>
                    </div>
                  </li>
                ))}
                {requests.fetched < requests.count && (
                  <li>
                    <PrivacyLoadMore
                      busy={reading.requests}
                      lang={lang}
                      onClick={() => loadMore("requests")}
                    />
                  </li>
                )}
              </ul>
            )}
            <SettingsResult>{requestsResult}</SettingsResult>
            <FieldError text={errors.requests} />
          </div>
        )}
      </SettingsCard>

      <SettingsCard
        id="privacy-visibility-title"
        icon={Eye}
        title={tri(
          lang,
          "Quem pode ver seu perfil",
          "Who can see your profile",
          "Quién puede ver tu perfil",
        )}
        description={tri(
          lang,
          "Restringir esconde o seu perfil de quem não segue você. Seu @ continua encontrável.",
          "Restricting hides your profile from people who do not follow you. Your handle stays findable.",
          "Restringir oculta tu perfil a quien no te sigue. Tu @ sigue siendo localizable.",
        )}
      >
        <ScopePicker
          disabled={Boolean(pending)}
          value={visibility}
          labelledBy="privacy-visibility-title"
          onPick={(next) => void updateVisibility(next)}
          options={[
            ["EVERYONE", t.everyone],
            ["FOLLOWERS", t.onlyFollowers],
          ]}
        />
        {/* The two settings answer different questions (who can follow,
            who can look), and one of them on without the other reads as a
            contradiction unless it is spelled out where both are visible. */}
        {isPrivate && visibility === "EVERYONE" && (
          <Hint>
            {tri(
              lang,
              "Sua conta é privada, mas o perfil está aberto: quem não segue você ainda vê o perfil, só não consegue seguir sem a sua aprovação. Para esconder o perfil também, escolha Somente seguidores.",
              "Your account is private, but your profile is open: people who do not follow you still see it, they just cannot follow without your approval. To hide the profile as well, choose Followers only.",
              "Tu cuenta es privada, pero el perfil está abierto: quien no te sigue todavía lo ve, solo que no puede seguirte sin tu aprobación. Para ocultar el perfil también, elige Solo seguidores.",
            )}
          </Hint>
        )}
        {!isPrivate && visibility === "FOLLOWERS" && (
          <Hint>
            {tri(
              lang,
              "O perfil é só para seguidores, mas a conta está pública: qualquer pessoa pode seguir você sem pedir e passar a ver o perfil.",
              "Your profile is for followers only, but the account is public: anyone can follow you without asking and then see it.",
              "El perfil es solo para seguidores, pero la cuenta es pública: cualquiera puede seguirte sin pedirlo y pasar a verlo.",
            )}
          </Hint>
        )}
        <FieldError text={errors.visibility} />
      </SettingsCard>

      <SettingsCard
        id="privacy-library-title"
        icon={LibraryBig}
        title={tri(
          lang,
          "Quem vê sua biblioteca",
          "Who sees your library",
          "Quién ve tu biblioteca",
        )}
        description={tri(
          lang,
          "Os jogos que você salvou têm um ajuste próprio, separado do perfil. É o mesmo da página da biblioteca.",
          "The games you saved have a setting of their own, separate from the profile. It is the same one as on your library page.",
          "Los juegos que guardaste tienen un ajuste propio, separado del perfil. Es el mismo de la página de la biblioteca.",
        )}
      >
        {library === null && ownProfile.error != null ? (
          <LoadError
            lang={lang}
            onRetry={ownProfile.reload}
            what={tri(
              lang,
              "o ajuste da biblioteca",
              "the library setting",
              "el ajuste de la biblioteca",
            )}
          />
        ) : (
          <ScopePicker
            disabled={Boolean(pending) || library === null}
            value={library}
            labelledBy="privacy-library-title"
            onPick={(next) => void updateLibrary(next)}
            options={[
              ["PUBLIC", t.everyone],
              ["FOLLOWERS", t.onlyFollowers],
              ["PRIVATE", tri(lang, "Somente você", "Only you", "Solo tú")],
            ]}
          />
        )}
        <FieldError text={errors.library} />
      </SettingsCard>

      <SettingsCard
        id="privacy-profile-comments-title"
        icon={MessageCircle}
        title={tri(
          lang,
          "Comentários no perfil",
          "Profile comments",
          "Comentarios del perfil",
        )}
        description={tri(
          lang,
          "Escolha quem pode publicar comentários no seu perfil. Você sempre poderá excluir qualquer comentário recebido.",
          "Choose who can post on your profile. You can always remove any comment you receive.",
          "Elige quién puede publicar comentarios en tu perfil. Siempre podrás eliminar cualquier comentario recibido.",
        )}
      >
        <ScopePicker
          disabled={Boolean(pending)}
          value={scope}
          labelledBy="privacy-profile-comments-title"
          onPick={(next) => void updateScope(next)}
          options={[
            ["EVERYONE", t.everyone],
            ["FOLLOWERS", t.onlyFollowers],
            ["NOBODY", t.nobody],
          ]}
        />
        <FieldError text={errors.scope} />
      </SettingsCard>

      <SettingsCard
        id="privacy-post-comments-title"
        icon={MessagesSquare}
        title={tri(
          lang,
          "Comentários nas suas publicações",
          "Comments on your posts",
          "Comentarios en tus publicaciones",
        )}
        description={tri(
          lang,
          "Vale para avaliações, listas, shots, clips e sessões. Você sempre poderá remover qualquer comentário.",
          "Applies to reviews, lists, shots, clips, and sessions. You can always remove any comment.",
          "Vale para reseñas, listas, shots, clips y sesiones. Siempre podrás quitar cualquier comentario.",
        )}
      >
        <ScopePicker
          disabled={Boolean(pending)}
          value={contentScope}
          labelledBy="privacy-post-comments-title"
          onPick={(next) => void updateContentScope(next)}
          options={[
            ["EVERYONE", t.everyone],
            ["FOLLOWERS", t.onlyFollowers],
            ["NOBODY", t.nobody],
          ]}
        />
        <FieldError text={errors.contentScope} />
      </SettingsCard>

      {/* Shown whether or not a channel is linked, so the person looking for
          it finds out it exists. Without a link there is nothing to switch:
          a switch drawn "on" for an account that is not there read as a
          feature already working. */}
      <SettingsCard
        id="privacy-twitch-title"
        icon={TwitchIcon}
        title={tri(
          lang,
          "Live da Twitch no perfil",
          "Twitch stream on your profile",
          "Directo de Twitch en tu perfil",
        )}
        description={
          initialTwitchUsername
            ? tri(
                lang,
                `Quando o canal ${initialTwitchUsername} estiver ao vivo, aparece um card no seu perfil com um link para assistir. Desligar mantém o link da Twitch nas suas redes.`,
                `While ${initialTwitchUsername} is live, a card appears on your profile with a link to watch. Turning this off keeps the Twitch link in your social networks.`,
                `Cuando el canal ${initialTwitchUsername} esté en vivo, aparece una tarjeta en tu perfil con un enlace para verlo. Desactivarlo mantiene el enlace de Twitch en tus redes.`,
              )
            : tri(
                lang,
                "Quando seu canal estiver ao vivo, aparece um card no seu perfil com um link para assistir.",
                "While your channel is live, a card appears on your profile with a link to watch.",
                "Cuando tu canal esté en vivo, aparece una tarjeta en tu perfil con un enlace para verlo.",
              )
        }
      >
        {initialTwitchUsername ? (
          <SettingsSwitchRow
            title={
              twitchLive
                ? tri(
                    lang,
                    "A live aparece no seu perfil",
                    "The stream appears on your profile",
                    "El directo aparece en tu perfil",
                  )
                : tri(
                    lang,
                    "A live não aparece no seu perfil",
                    "The stream does not appear on your profile",
                    "El directo no aparece en tu perfil",
                  )
            }
            busy={spinner("twitch")}
            control={
              <Switch
                checked={twitchLive}
                disabled={Boolean(pending)}
                aria-label={tri(
                  lang,
                  "Mostrar a live no perfil",
                  "Show the stream on my profile",
                  "Mostrar el directo en mi perfil",
                )}
                onCheckedChange={(checked) => void updateTwitchLive(checked)}
              />
            }
          />
        ) : (
          <NotConnected
            text={tri(
              lang,
              "Nenhuma conta da Twitch conectada.",
              "No Twitch account connected.",
              "Ninguna cuenta de Twitch conectada.",
            )}
            action={tri(
              lang,
              "Conectar a Twitch",
              "Connect Twitch",
              "Conectar Twitch",
            )}
            lang={lang}
          />
        )}
        <FieldError text={errors.twitch} />
      </SettingsCard>

      {/* Separate from the Steam link itself, and separate from the library.
          A list of games you own says what you like; what you are playing at
          this moment says you are at a keyboard right now, and somebody can
          reasonably want the first without the second. */}
      <SettingsCard
        id="privacy-steam-title"
        icon={SteamIcon}
        title={tri(
          lang,
          "O que você está jogando",
          "What you are playing",
          "A qué estás jugando",
        )}
        description={
          initialSteamConnected
            ? tri(
                lang,
                "Quando você estiver em um jogo na Steam, seu perfil mostra qual é. Desligar mantém a conexão e o link da Steam.",
                "While you are in a game on Steam, your profile shows which one. Turning this off keeps the connection and the Steam link.",
                "Mientras estés en un juego en Steam, tu perfil muestra cuál. Desactivarlo mantiene la conexión y el enlace de Steam.",
              )
            : tri(
                lang,
                "Quando você estiver em um jogo na Steam, seu perfil mostra qual é.",
                "While you are in a game on Steam, your profile shows which one.",
                "Mientras estés en un juego en Steam, tu perfil muestra cuál.",
              )
        }
      >
        {initialSteamConnected ? (
          <SettingsSwitchRow
            title={
              steamPlaying
                ? tri(
                    lang,
                    "Seu perfil mostra o que você está jogando",
                    "Your profile shows what you are playing",
                    "Tu perfil muestra a qué estás jugando",
                  )
                : tri(
                    lang,
                    "Seu perfil não mostra o que você está jogando",
                    "Your profile does not show what you are playing",
                    "Tu perfil no muestra a qué estás jugando",
                  )
            }
            busy={spinner("steam")}
            control={
              <Switch
                checked={steamPlaying}
                disabled={Boolean(pending)}
                aria-label={tri(
                  lang,
                  "Mostrar o que estou jogando",
                  "Show what I am playing",
                  "Mostrar a qué estoy jugando",
                )}
                onCheckedChange={(checked) => void updateSteamPlaying(checked)}
              />
            }
          />
        ) : (
          <NotConnected
            text={tri(
              lang,
              "Nenhuma conta da Steam conectada.",
              "No Steam account connected.",
              "Ninguna cuenta de Steam conectada.",
            )}
            action={tri(
              lang,
              "Conectar a Steam",
              "Connect Steam",
              "Conectar Steam",
            )}
            lang={lang}
          />
        )}
        <FieldError text={errors.steam} />
      </SettingsCard>

      {/* The same choice for Xbox, kept apart from Steam's: a person may be
          glad to show one platform's sessions and not the other's. */}
      <SettingsCard
        id="privacy-xbox-title"
        icon={XboxIcon}
        title={tri(
          lang,
          "O que você está jogando no Xbox",
          "What you are playing on Xbox",
          "A qué estás jugando en Xbox",
        )}
        description={
          initialXboxConnected
            ? tri(
                lang,
                "Quando você estiver em um jogo no Xbox, seu perfil mostra qual é. Desligar mantém a conexão e a Gamertag no perfil.",
                "While you are in a game on Xbox, your profile shows which one. Turning this off keeps the connection and the Gamertag on your profile.",
                "Mientras estés en un juego en Xbox, tu perfil muestra cuál. Desactivarlo mantiene la conexión y la Gamertag en el perfil.",
              )
            : tri(
                lang,
                "Quando você estiver em um jogo no Xbox, seu perfil mostra qual é.",
                "While you are in a game on Xbox, your profile shows which one.",
                "Mientras estés en un juego en Xbox, tu perfil muestra cuál.",
              )
        }
      >
        {initialXboxConnected ? (
          <SettingsSwitchRow
            title={
              xboxPlaying
                ? tri(
                    lang,
                    "Seu perfil mostra o que você está jogando no Xbox",
                    "Your profile shows what you are playing on Xbox",
                    "Tu perfil muestra a qué estás jugando en Xbox",
                  )
                : tri(
                    lang,
                    "Seu perfil não mostra o que você está jogando no Xbox",
                    "Your profile does not show what you are playing on Xbox",
                    "Tu perfil no muestra a qué estás jugando en Xbox",
                  )
            }
            busy={spinner("xbox")}
            control={
              <Switch
                checked={xboxPlaying}
                disabled={Boolean(pending)}
                aria-label={tri(
                  lang,
                  "Mostrar o que estou jogando no Xbox",
                  "Show what I am playing on Xbox",
                  "Mostrar a qué estoy jugando en Xbox",
                )}
                onCheckedChange={(checked) => void updateXboxPlaying(checked)}
              />
            }
          />
        ) : (
          <NotConnected
            text={tri(
              lang,
              "Nenhuma conta Xbox conectada.",
              "No Xbox account connected.",
              "Ninguna cuenta de Xbox conectada.",
            )}
            action={tri(
              lang,
              "Conectar o Xbox",
              "Connect Xbox",
              "Conectar Xbox",
            )}
            lang={lang}
          />
        )}
        <FieldError text={errors.xbox} />
      </SettingsCard>

      <SettingsCard
        id="privacy-missions-title"
        icon={Flame}
        title={tri(
          lang,
          "Sequência de missões",
          "Mission streak",
          "Racha de misiones",
        )}
        description={tri(
          lang,
          "Seu perfil mostra sua sequência de missões e a melhor que você já fez, e quem segue você vê você no ranking de Missões. Desligar tira as duas coisas.",
          "Your profile shows your mission streak and your best one, and the people who follow you see you in their Missions ranking. Turning this off takes away both.",
          "Tu perfil muestra tu racha de misiones y la mejor que hiciste, y quienes te siguen te ven en su ranking de Misiones. Desactivarlo quita las dos cosas.",
        )}
      >
        <SettingsSwitchRow
          title={
            missionStreak
              ? tri(
                  lang,
                  "Sua sequência aparece no perfil e no ranking",
                  "Your streak shows on your profile and in the ranking",
                  "Tu racha aparece en el perfil y en el ranking",
                )
              : tri(
                  lang,
                  "Sua sequência não aparece no perfil nem no ranking",
                  "Your streak does not show on your profile or in the ranking",
                  "Tu racha no aparece en el perfil ni en el ranking",
                )
          }
          busy={spinner("missions")}
          control={
            <Switch
              checked={missionStreak}
              disabled={Boolean(pending)}
              aria-label={tri(
                lang,
                "Mostrar minha sequência de missões",
                "Show my mission streak",
                "Mostrar mi racha de misiones",
              )}
              onCheckedChange={(checked) => void updateMissionStreak(checked)}
            />
          }
        />
        <FieldError text={errors.missions} />
      </SettingsCard>

      <SettingsCard
        id="privacy-blocked-title"
        icon={UserX}
        title={tri(
          lang,
          "Contas bloqueadas",
          "Blocked accounts",
          "Cuentas bloqueadas",
        )}
        description={tri(
          lang,
          "Contas bloqueadas não podem seguir, comentar ou interagir com você. As conexões existentes são removidas.",
          "Blocked accounts cannot follow, comment, or interact with you. Existing connections are removed.",
          "Las cuentas bloqueadas no pueden seguirte, comentar ni interactuar contigo. Las conexiones existentes se eliminan.",
        )}
      >
        <PrivacyListSearch
          value={queries.blocked}
          busy={reading.blocked}
          placeholder={tri(
            lang,
            "Buscar conta bloqueada",
            "Search blocked accounts",
            "Buscar cuenta bloqueada",
          )}
          lang={lang}
          onChange={(next) => typeQuery("blocked", next)}
          onSubmit={() => searchNow("blocked")}
        />
        {listErrors.blocked && (
          <LoadError
            lang={lang}
            onRetry={() => retryList("blocked")}
            what={tri(
              lang,
              "as contas bloqueadas",
              "the blocked accounts",
              "las cuentas bloqueadas",
            )}
          />
        )}
        {blocked.rows.length === 0 ? (
          listErrors.blocked || reading.blocked ? null : (
            <EmptyList>
              {blocked.answered
                ? tri(
                    lang,
                    `Nenhuma conta bloqueada para “${blocked.answered}”.`,
                    `No blocked accounts match “${blocked.answered}”.`,
                    `Ninguna cuenta bloqueada para “${blocked.answered}”.`,
                  )
                : tri(
                    lang,
                    "Você não bloqueou nenhuma conta.",
                    "You have not blocked any accounts.",
                    "No has bloqueado ninguna cuenta.",
                  )}
            </EmptyList>
          )
        ) : (
          <ul className="m-0 grid list-none gap-2 p-0">
            {blocked.rows.map((person) => (
              <li key={person.id} className={settingsRowClass}>
                <PersonLink
                  person={person}
                  lang={lang}
                  since={
                    person.created_at
                      ? tri(
                          lang,
                          `Bloqueada em ${localDate(person.created_at, lang)}`,
                          `Blocked on ${localDate(person.created_at, lang)}`,
                          `Bloqueada el ${localDate(person.created_at, lang)}`,
                        )
                      : undefined
                  }
                />
                <button
                  type="button"
                  className={settingsButtonClass}
                  data-ui
                  disabled={Boolean(pending)}
                  onClick={() => void unblock(person)}
                >
                  {pending === `blocked-${person.id}` && (
                    <LoaderCircle className="spin" size={14} aria-hidden />
                  )}
                  {t.unblock}
                </button>
              </li>
            ))}
            {blocked.fetched < blocked.count && (
              <li>
                <PrivacyLoadMore
                  busy={reading.blocked}
                  lang={lang}
                  onClick={() => loadMore("blocked")}
                />
              </li>
            )}
          </ul>
        )}
        <FieldError text={errors.blocked} />
      </SettingsCard>

      <Dialog.Root
        open={openingAccount}
        onOpenChange={(open) => {
          if (!open) setOpeningAccount(false);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className={dialogBackdropClass()} />
          <Dialog.Content className={dialogPopupClass({ size: "sm" })}>
            <span className={dialogMarkClass()} aria-hidden>
              <LockKeyhole size={20} />
            </span>
            <div>
              <Dialog.Title className={dialogTitleClass}>
                {tri(
                  lang,
                  "Abrir a conta?",
                  "Open your account?",
                  "¿Abrir la cuenta?",
                )}
              </Dialog.Title>
              <Dialog.Description className={dialogDescriptionClass}>
                {/* A read that lands while this is open can turn an unknown
                    count into 0; that keeps the wording without a number. */}
                {waiting === null || waiting === 0
                  ? tri(
                      lang,
                      "Com a conta pública, as solicitações que estiverem esperando são aceitas agora, e essas pessoas passam a seguir você.",
                      "With a public account, any requests that are waiting are accepted now, and those people start following you.",
                      "Con la cuenta pública, las solicitudes que estén esperando se aceptan ahora, y esas personas pasan a seguirte.",
                    )
                  : waiting === 1
                    ? tri(
                        lang,
                        "Com a conta pública, a solicitação que está esperando é aceita agora, e essa pessoa passa a seguir você.",
                        "With a public account, the request that is waiting is accepted now, and that person starts following you.",
                        "Con la cuenta pública, la solicitud que está esperando se acepta ahora, y esa persona pasa a seguirte.",
                      )
                    : tri(
                        lang,
                        `Com a conta pública, as ${waiting} solicitações que estão esperando são aceitas agora, e essas pessoas passam a seguir você.`,
                        `With a public account, the ${waiting} requests that are waiting are accepted now, and those people start following you.`,
                        `Con la cuenta pública, las ${waiting} solicitudes que están esperando se aceptan ahora, y esas personas pasan a seguirte.`,
                      )}
              </Dialog.Description>
            </div>
            <footer className={dialogFooterClass}>
              <Dialog.Close className={dialogActionClass()} data-ui>
                {tri(
                  lang,
                  "Manter privada",
                  "Keep it private",
                  "Mantenerla privada",
                )}
              </Dialog.Close>
              <button
                type="button"
                className={dialogActionClass({ tone: "primary" })}
                data-ui
                onClick={() => void updatePrivacy(false, true)}
              >
                {tri(
                  lang,
                  "Abrir e aceitar",
                  "Open and accept",
                  "Abrir y aceptar",
                )}
              </button>
            </footer>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Declining everyone at once asks first, because it turns away people
          who may not even be on screen yet. Accepting everyone does not:
          each of them asked to follow. */}
      <Dialog.Root
        open={decliningAll}
        onOpenChange={(open) => {
          if (!open) setDecliningAll(false);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className={dialogBackdropClass()} />
          <Dialog.Content
            className={dialogPopupClass({ size: "sm", tone: "danger" })}
          >
            <span className={dialogMarkClass({ tone: "danger" })} aria-hidden>
              <UserX size={20} />
            </span>
            <div>
              <Dialog.Title className={dialogTitleClass}>
                {requests.count === 1
                  ? tri(
                      lang,
                      "Recusar a solicitação?",
                      "Decline the request?",
                      "¿Rechazar la solicitud?",
                    )
                  : tri(
                      lang,
                      `Recusar as ${requests.count} solicitações?`,
                      `Decline all ${requests.count} requests?`,
                      `¿Rechazar las ${requests.count} solicitudes?`,
                    )}
              </Dialog.Title>
              <Dialog.Description className={dialogDescriptionClass}>
                {tri(
                  lang,
                  "Todas as solicitações que estão esperando são recusadas, inclusive as que não aparecem na lista ainda, e essas pessoas não passam a seguir você.",
                  "Every request that is waiting is declined, including the ones not shown in the list yet, and those people do not start following you.",
                  "Se rechazan todas las solicitudes que están esperando, incluidas las que aún no aparecen en la lista, y esas personas no pasan a seguirte.",
                )}
              </Dialog.Description>
            </div>
            <footer className={dialogFooterClass}>
              <Dialog.Close className={dialogActionClass()} data-ui>
                {tri(
                  lang,
                  "Manter as solicitações",
                  "Keep the requests",
                  "Mantener las solicitudes",
                )}
              </Dialog.Close>
              <button
                type="button"
                className={dialogActionClass({ tone: "danger" })}
                data-ui
                onClick={() => void answerAllRequests(false)}
              >
                {tri(lang, "Recusar todas", "Decline all", "Rechazar todas")}
              </button>
            </footer>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}

function FieldError({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <p className={settingsErrorClass} role="alert">
      <AlertTriangle className="mt-px flex-none" size={14} aria-hidden />
      {text}
    </p>
  );
}

function Hint({ children }: { children: ReactNode }) {
  return (
    <p className="m-0 flex items-start gap-2 rounded-9 border border-brand/25 bg-brand-wash px-3.5 py-3 text-11 leading-[1.55] text-dim">
      <Info
        className="mt-px flex-none text-brand-bright"
        size={14}
        aria-hidden
      />
      {children}
    </p>
  );
}

function EmptyList({ children }: { children: ReactNode }) {
  return <p className={settingsEmptyClass}>{children}</p>;
}

function NotConnected({
  text,
  action,
  lang,
}: {
  text: string;
  action: string;
  lang: UiLang;
}) {
  return (
    <div className={settingsEmptyClass}>
      <p className="m-0">{text}</p>
      <ShallowLink
        href={`/${lang}/settings?tab=connections`}
        className={settingsButtonClass}
        data-ui
      >
        {action}
      </ShallowLink>
    </div>
  );
}

/**
 * A person in either list: their picture, name and handle, to their page.
 * It is part of a row that also holds buttons, so it answers the pointer on
 * its own patch of the row, the hover fill reaching into the row's padding
 * and the name turning to the accent, with the ring inside that patch. It
 * had no hover and no ring of its own.
 */
function PersonLink({
  person,
  lang,
  since,
}: {
  person: Person;
  lang: UiLang;
  since?: string;
}) {
  const name = person.display_name || `@${person.username}`;
  return (
    <Link
      href={`/${lang}/u/${person.username}`}
      className="group/person -my-1 -ml-1.5 flex min-w-0 flex-1 items-center gap-3 rounded-8 py-1 pr-2 pl-1.5 no-underline transition-colors duration-(--motion-quick) hover:bg-hover focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-bright"
      data-ui
    >
      <span
        className="grid size-9.5 flex-none place-items-center overflow-hidden rounded-full bg-inset text-12 font-semibold text-fg"
        aria-hidden
      >
        {person.avatar_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={getMediaUrl(person.avatar_url)}
            alt=""
            className="size-full object-cover"
          />
        ) : (
          avatarInitial(person)
        )}
      </span>
      <span className="grid min-w-0">
        <strong className="truncate text-12 font-semibold text-fg transition-colors duration-(--motion-quick) group-hover/person:text-brand-bright">
          {name}
        </strong>
        <small className="truncate text-11 text-muted">
          @{person.username}
          {since && (
            <>
              {" · "}
              <span suppressHydrationWarning>{since}</span>
            </>
          )}
        </small>
      </span>
    </Link>
  );
}

/** Search box shared by the follow request and blocked account lists. */
function PrivacyListSearch({
  value,
  busy,
  placeholder,
  lang,
  onChange,
  onSubmit,
}: {
  value: string;
  busy: boolean;
  placeholder: string;
  lang: UiLang;
  onChange: (next: string) => void;
  onSubmit: () => void;
}) {
  return (
    <form
      className="flex min-h-11 min-w-0 items-center gap-2 rounded-9 border border-field bg-(--field-fill) py-1 pr-1 pl-3 text-muted focus-within:border-brand-bright focus-within:outline-solid focus-within:outline-1 focus-within:-outline-offset-2 focus-within:outline-brand-bright"
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <label className="search-field-hit">
        {busy ? (
          <LoaderCircle className="spin" size={14} aria-hidden />
        ) : (
          <Search size={14} aria-hidden />
        )}
        <input
          className="min-w-0 border-0 bg-transparent text-12 text-fg outline-0 placeholder:text-muted"
          value={value}
          maxLength={60}
          enterKeyHint="search"
          placeholder={placeholder}
          aria-label={placeholder}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
      <SearchSubmit lang={lang} pending={busy} />
    </form>
  );
}

function PrivacyLoadMore({
  busy,
  lang,
  onClick,
}: {
  busy: boolean;
  lang: UiLang;
  onClick: () => void;
}) {
  const t = uiText(lang);
  return (
    <button
      type="button"
      className={cn(settingsButtonClass, "w-full")}
      data-ui
      disabled={busy}
      onClick={onClick}
    >
      {busy && <LoaderCircle className="spin" size={14} aria-hidden />}
      {busy ? t.loading : t.loadMore}
    </button>
  );
}
