"use client";
import { tabCountClass } from "@/components/ui/tabs";
import { getMediaUrl } from "@/features/media/media-url";

import { Switch } from "@/components/ui/switch";
import { avatarInitial } from "@/features/profile/avatar";

/* eslint-disable @next/next/no-img-element */

import * as Dialog from "@/components/ui/dialog";
import { rootVeilClass } from "@/components/ui/dialog-skin";
import { eyebrowClass } from "@/components/ui/eyebrow";
import { menuPanelClass } from "@/components/ui/dropdown-menu";
import * as Popover from "@/components/ui/popover";
import { popupScrollClass } from "@/components/ui/popup-bounds";
import { statusPillClass } from "@/components/ui/status-pill";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/shared/utils/utils";
import {
  Award,
  Bell,
  BellOff,
  CalendarCheck,
  CheckCheck,
  Flame,
  Gem,
  Gift,
  Heart,
  LoaderCircle,
  MessageCircle,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  TriangleAlert,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, settle, isReadAccessFailure } from "@/shared/api/api-client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Dictionary, Locale } from "@/shared/i18n/dictionaries";
import { COMMENT_REVEAL_EVENT } from "@/features/comments/components/comment-anchor";
import { moderationReasonText } from "@/features/moderation/infractions";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { RelativeTime } from "@/components/shared/relative-time";
import {
  InfiniteListFooter,
  useInfiniteList,
} from "@/components/shared/infinite-list";
import {
  isSystemPushKind,
  type PushKind,
} from "@/features/notifications/push-copy";
import { notificationLineEnd } from "@/features/notifications/notification-line";
import { AvatarFrame } from "@/features/shop/frames/avatar-frame";
import { giftText, say } from "@/features/shop/shop-catalogue";
import { findBadge } from "@/features/badges/badge-catalogue";
import { BadgeArt } from "@/features/badges/components/badge-art";
import { isFrame, isShopItem } from "@/features/shop/shop-types";
import { buttonClass } from "@/components/ui/button";
import {
  invitationRefusal,
  type AcceptedListInvitation,
} from "@/features/lists/list-invitations";

type Labels = Dictionary["notifications"];

/**
 * The notices moderation sends, which are not social activity.
 *
 * They read differently from everything else in the inbox: nobody liked
 * anything, a decision was taken about you. So they never carry the
 * moderator's name, they open a panel with the reason instead of going
 * somewhere, and they cannot be turned off in the preferences. Only the
 * comment removal existed before; a ban, an unban and a warning all reached
 * the account with no word anywhere.
 */
const MODERATION_KINDS = new Set<string>([
  "moderation_comment_removed",
  "moderation_screenshot_removed",
  "moderation_review_removed",
  "moderation_entry_removed",
  "moderation_list_removed",
  "moderation_warning",
  "moderation_suspended",
  "moderation_reinstated",
]);

function moderationCopy(kind: string, lang: Locale) {
  switch (kind) {
    case "moderation_warning":
      return {
        icon: TriangleAlert,
        line: tri(
          lang,
          "enviou um aviso sobre a sua conta",
          "sent a warning about your account",
          "envió un aviso sobre tu cuenta",
        ),
        title: tri(
          lang,
          "Aviso da moderação",
          "A warning from moderation",
          "Aviso de moderación",
        ),
        body: tri(
          lang,
          "Sua conta continua funcionando. Este aviso fica registrado, e novos casos podem levar a uma suspensão.",
          "Your account keeps working. This warning is on record, and further cases can lead to a suspension.",
          "Tu cuenta sigue funcionando. Este aviso queda registrado, y nuevos casos pueden llevar a una suspensión.",
        ),
      };
    case "moderation_suspended":
      return {
        icon: ShieldAlert,
        line: tri(
          lang,
          "suspendeu a sua conta",
          "suspended your account",
          "suspendió tu cuenta",
        ),
        title: tri(
          lang,
          "Conta suspensa",
          "Account suspended",
          "Cuenta suspendida",
        ),
        body: tri(
          lang,
          "Enquanto a suspensão estiver ativa você não consegue usar o uloggd. A tela de suspensão mostra até quando.",
          "While the suspension is active you cannot use uloggd. The suspension screen says until when.",
          "Mientras la suspensión esté activa no puedes usar uloggd. La pantalla de suspensión indica hasta cuándo.",
        ),
      };
    case "moderation_reinstated":
      return {
        icon: ShieldCheck,
        line: tri(
          lang,
          "liberou a sua conta",
          "reinstated your account",
          "restableció tu cuenta",
        ),
        title: tri(
          lang,
          "Conta liberada",
          "Account reinstated",
          "Cuenta restablecida",
        ),
        body: tri(
          lang,
          "A suspensão acabou e você voltou a ter acesso a tudo.",
          "The suspension is over and you have full access again.",
          "La suspensión terminó y vuelves a tener acceso completo.",
        ),
      };
    case "moderation_review_removed":
      return {
        icon: ShieldAlert,
        line: tri(
          lang,
          "removeu uma avaliação sua",
          "removed one of your reviews",
          "eliminó una reseña tuya",
        ),
        title: tri(
          lang,
          "Avaliação removida pela moderação",
          "Review removed by moderation",
          "Reseña eliminada por moderación",
        ),
        body: tri(
          lang,
          "A avaliação saiu do ar e a nota que ela deixava no seu card do jogo foi retirada.",
          "The review is gone, and the score it put on your game card came off with it.",
          "La reseña ya no está, y la nota que ponía en tu tarjeta del juego se retiró con ella.",
        ),
      };
    case "moderation_entry_removed":
      return {
        icon: ShieldAlert,
        line: tri(
          lang,
          "removeu uma sessão sua",
          "removed one of your sessions",
          "eliminó una sesión tuya",
        ),
        title: tri(
          lang,
          "Sessão removida pela moderação",
          "Session removed by moderation",
          "Sesión eliminada por moderación",
        ),
        body: tri(
          lang,
          "O registro saiu do seu diário e das linhas do tempo em que aparecia.",
          "The entry is gone from your journal and from the timelines it appeared in.",
          "El registro salió de tu diario y de las líneas de tiempo donde aparecía.",
        ),
      };
    case "moderation_list_removed":
      return {
        icon: ShieldAlert,
        line: tri(
          lang,
          "removeu uma lista sua",
          "removed one of your lists",
          "eliminó una lista tuya",
        ),
        title: tri(
          lang,
          "Lista removida pela moderação",
          "List removed by moderation",
          "Lista eliminada por moderación",
        ),
        body: tri(
          lang,
          "A lista e os jogos que estavam nela saíram do ar.",
          "The list and the games in it are gone.",
          "La lista y los juegos que contenía ya no están.",
        ),
      };
    case "moderation_screenshot_removed":
      return {
        icon: ShieldAlert,
        line: tri(
          lang,
          "removeu algo da sua galeria",
          "removed something from your gallery",
          "eliminó algo de tu galería",
        ),
        title: tri(
          lang,
          "Removido da galeria pela moderação",
          "Removed from your gallery by moderation",
          "Eliminado de tu galería por moderación",
        ),
        body: tri(
          lang,
          "O shot ou clip deixou de aparecer publicamente.",
          "The shot or clip is no longer public.",
          "El shot o clip ha dejado de aparecer públicamente.",
        ),
      };
    default:
      return {
        icon: ShieldAlert,
        line: tri(
          lang,
          "removeu um comentário seu",
          "removed one of your comments",
          "eliminó un comentario tuyo",
        ),
        title: tri(
          lang,
          "Comentário removido pela moderação",
          "Comment removed by moderation",
          "Comentario eliminado por moderación",
        ),
        body: tri(
          lang,
          "O conteúdo deixou de aparecer publicamente e não pode mais receber respostas.",
          "The content is no longer public and cannot receive new replies.",
          "El contenido ha dejado de aparecer públicamente y ya no puede recibir respuestas.",
        ),
      };
  }
}
type NotificationKind = PushKind;
type Actor = {
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  /** The shop frame the actor wears; absent from a server before frames. */
  avatar_frame?: string | null;
};
/**
 * A notification, already resolved.
 *
 * `path` is where it points, without the language prefix, and null when there
 * is nowhere left to go: the post was deleted, or the reader may no longer
 * see it. Working this out used to take eleven reads from the browser; it is
 * a join, and it happens where the joins are.
 */
type NotificationRow = {
  id: string;
  kind: NotificationKind;
  target_title: string | null;
  created_at: string;
  read_at: string | null;
  actor: Actor | null;
  path: string | null;
  /**
   * For the six kinds about a comment, the comment's own page
   * (`comment/<public id>`), where it stands with what it answers and what
   * answers it; null whenever `path` is, and absent from a server before
   * comment pages, whose `path` is the item's page at the comment's anchor.
   */
  comment_path?: string | null;
  /**
   * Whether the comment a comment's notice is about carries a GIF, so one
   * with no words to quote still says what it was; absent from a server
   * before it, which reads as no GIF.
   */
  comment_gif?: boolean;
  is_reply: boolean;
  /**
   * On an invitation to edit a list, the list it is for and whether it still
   * waits on an answer; null on other kinds, absent from a server before
   * invitations.
   */
  invitation?: { list_id: string; pending: boolean } | null;
  /**
   * On a shop_gift, what was given: any item's slug (a frame, a protection,
   * a swap or a repair); absent from a server before frames, which reads as
   * a protection.
   */
  gift_item?: string | null;
  /**
   * On a badge_earned, the badge's slug; absent from a server before badge
   * notices, which never sends one.
   */
  badge?: string | null;
};
type Preferences = {
  follows_enabled: boolean;
  review_likes_enabled: boolean;
  list_likes_enabled: boolean;
  comments_enabled: boolean;
  screenshots_enabled: boolean;
  journal_likes_enabled: boolean;
  releases_enabled: boolean;
  missions_enabled: boolean;
  badges_enabled: boolean;
};
const defaultPreferences: Preferences = {
  follows_enabled: true,
  review_likes_enabled: true,
  list_likes_enabled: true,
  comments_enabled: true,
  screenshots_enabled: true,
  journal_likes_enabled: true,
  releases_enabled: true,
  missions_enabled: true,
  badges_enabled: true,
};

/**
 * The inbox is a dropdown under the bell, as the header's other menus are,
 * not a dialog in the middle of the window under a veil (the owner,
 * 2026-10-25: "deveria ser um dropdown e não um modal"). It is the menus'
 * panel at 400px, or the window less 12px a side on a phone, as the create
 * menu beside it narrows, and no taller than the room under the bell; its
 * title stays and the list scrolls under it.
 */
const PANEL = menuPanelClass(
  "flex max-h-170 w-[min(400px,calc(100vw-24px))] flex-col p-0",
);

// The panel's own controls: mark all read, the preferences toggle, retry.
const ACTION =
  "inline-flex min-h-9 items-center gap-1.75 rounded-6 px-2 text-11 font-medium text-dim transition-colors duration-(--motion-quick) enabled:hover:bg-hover enabled:hover:text-fg disabled:opacity-42 aria-pressed:bg-hover aria-pressed:text-fg pointer-coarse:min-h-11";

// One notification, edge to edge with a divider, as it was in the dialog:
// 76px (80 on a phone, as the placeholder), the unread ones in the accent's
// wash. A link or a button, so the button's own look is taken off too.
// `notification-item` is the specs' hook.
const ROW =
  "notification-item relative grid min-h-19 w-full grid-cols-[44px_minmax(0,1fr)_8px] items-center gap-3 border-b border-line px-4 py-3 text-left text-dim transition-colors duration-(--motion-quick) hover:bg-hover focus-visible:bg-hover focus-visible:-outline-offset-2 data-unread:bg-brand-wash data-unread:text-fg data-unread:hover:bg-brand/18 max-md:min-h-20 max-md:px-3.5";

// Nothing to show, or nothing could be read: the icon and its words
// together in the middle of the list's room.
const STATE =
  "grid min-h-70 place-items-center content-center p-8 text-center text-muted";

export function NotificationCenter({
  lang,
  labels,
}: {
  lang: Locale;
  labels: Labels;
}) {
  const t = uiText(lang);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<"inbox" | "preferences">("inbox");
  const [items, setItems] = useState<NotificationRow[]>([]);
  // Where the page after the first starts (`next_cursor`), null at the end
  // or from a server that pages no further than the first.
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  // What was read here, laid over every page loaded: a page after the first
  // is the infinite list's, and rewriting the first page would start the
  // list again from the top.
  const [readHere, setReadHere] = useState<{
    ids: ReadonlyMap<string, string>;
    allAt: string | null;
  }>({ ids: new Map(), allAt: null });
  const [preferences, setPreferences] =
    useState<Preferences>(defaultPreferences);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [saving, setSaving] = useState(false);
  const [detail, setDetail] = useState<NotificationRow | null>(null);
  // The invitation being answered, and what went wrong with the last answer.
  const [answering, setAnswering] = useState<string | null>(null);
  const [answerError, setAnswerError] = useState<{
    id: string;
    text: string;
  } | null>(null);
  const router = useRouter();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setStatus("loading");
    try {
      const answer = await api.get<{
        data: NotificationRow[];
        preferences: Preferences | null;
        next_cursor?: string | null;
      }>("/notifications");
      setItems(answer.data);
      setNextCursor(answer.next_cursor ?? null);
      // A replica still on the build before a switch sends no value for it,
      // which reads as on, as the column's default.
      if (answer.preferences)
        setPreferences({ ...defaultPreferences, ...answer.preferences });
      setStatus("ready");
    } catch (error) {
      if (isReadAccessFailure(error)) setItems([]);
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    const initialLoad = window.setTimeout(() => void load(), 0);
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearTimeout(initialLoad);
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);

  const list = useInfiniteList<NotificationRow, string>({
    key: "notifications",
    first: { items, next: nextCursor },
    idOf: (item) => item.id,
    // A popup's place means nothing once it closes.
    keep: false,
    load: async (before, signal) => {
      const answer = await api.get<{
        data: NotificationRow[];
        next_cursor?: string | null;
      }>(`/notifications?before=${encodeURIComponent(before)}`, signal);
      return { items: answer.data, next: answer.next_cursor ?? null };
    },
  });
  const shown = useMemo(
    () =>
      list.items.map((item) =>
        item.read_at
          ? item
          : readHere.ids.has(item.id)
            ? { ...item, read_at: readHere.ids.get(item.id) ?? null }
            : readHere.allAt && item.created_at <= readHere.allAt
              ? { ...item, read_at: readHere.allAt }
              : item,
      ),
    [list.items, readHere],
  );
  const unreadCount = useMemo(
    () => shown.filter((item) => !item.read_at).length,
    [shown],
  );

  async function markRead(item: NotificationRow) {
    if (item.read_at) return;
    const readAt = new Date().toISOString();
    setReadHere((current) => ({
      ...current,
      ids: new Map(current.ids).set(item.id, readAt),
    }));
    const { error } = await settle(
      api.patch<{ data: unknown }>(`/notifications/${item.id}`),
    );
    if (error) {
      setReadHere((current) => {
        const ids = new Map(current.ids);
        ids.delete(item.id);
        return { ...current, ids };
      });
      void load();
    }
  }

  async function markAllRead() {
    const readAt = new Date().toISOString();
    const before = readHere.allAt;
    setReadHere((current) => ({ ...current, allAt: readAt }));
    const { error } = await settle(
      api.patch<{ data: unknown }>("/notifications"),
    );
    if (error) {
      setReadHere((current) => ({ ...current, allAt: before }));
      void load();
    }
  }

  async function updatePreference(key: keyof Preferences) {
    if (saving) return;
    const previous = preferences;
    const next = { ...preferences, [key]: !preferences[key] };
    setPreferences(next);
    setSaving(true);
    const { error } = await settle(
      api.patch<{ data: unknown }>("/notifications/preferences", {
        [key]: next[key],
      }),
    );
    if (error) setPreferences(previous);
    setSaving(false);
  }

  // A comment's anchor on its item's page, where a server from before comment
  // pages still points (`comment_path` absent).
  function openComment(href: string) {
    setOpen(false);
    // Navigating is the whole job now: CommentAnchor watches the hash and waits
    // for the comment to arrive, which the old poll here could not do, the
    // thread is fetched after mount and the two-second budget ran out first.
    router.push(href, { scroll: false });
    // Same page, same hash: neither the router nor hashchange fires, so the
    // reveal has to be asked for explicitly.
    window.setTimeout(
      () => window.dispatchEvent(new Event(COMMENT_REVEAL_EVENT)),
      0,
    );
  }

  // Accepting opens the list, ready to add a game, as being added always
  // did; declining only takes the invitation away. Either way the inbox is
  // read again, since the notice goes with the invitation.
  async function answerInvitation(item: NotificationRow, accept: boolean) {
    const listId = item.invitation?.list_id;
    if (!listId || answering) return;
    setAnswering(`${item.id}:${accept ? "accept" : "decline"}`);
    setAnswerError(null);
    void markRead(item);
    const path = `/lists/invitations/${listId}`;
    const { data, error } = accept
      ? await settle(api.post<{ data: AcceptedListInvitation }>(path))
      : await settle(api.delete<{ data: { declined: boolean } }>(path));
    setAnswering(null);
    if (error) {
      const gone = invitationRefusal(error) === "not_found";
      setAnswerError({
        id: item.id,
        text: gone
          ? tri(
              lang,
              "Este convite não está mais disponível.",
              "This invitation is no longer available.",
              "Esta invitación ya no está disponible.",
            )
          : invitationRefusal(error) === "limit"
            ? tri(
                lang,
                "A lista já tem o máximo de pessoas.",
                "The list already has as many people as it can.",
                "La lista ya tiene el máximo de personas.",
              )
            : tri(
                lang,
                "Não foi possível responder. Tente de novo.",
                "Could not answer. Try again.",
                "No se pudo responder. Inténtalo de nuevo.",
              ),
      });
      if (gone) void load();
      return;
    }
    const publicId = data && "public_id" in data ? data.public_id : null;
    if (publicId) {
      setOpen(false);
      router.push(`/${lang}/lists/${publicId}?edit=1`);
    }
    void load();
  }

  return (
    <>
      <Popover.Root
        open={open}
        onOpenChange={(nextOpen) => {
          setOpen(nextOpen);
          if (nextOpen) void load();
        }}
        // Back to the list once the panel has gone, not while it leaves.
        onOpenChangeComplete={(nextOpen) => !nextOpen && setView("inbox")}
      >
        <Popover.Trigger
          ref={trigger}
          className="notification-trigger"
          aria-label={labels.trigger}
        >
          <Bell size={18} />
          {unreadCount > 0 && (
            <span
              className={tabCountClass({
                className: "absolute -top-1 -right-1 h-4.5 min-w-4.5 px-1 py-0",
              })}
              aria-hidden
            >
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          )}
        </Popover.Trigger>
        <Popover.Portal>
          {/* Non-modal: the page keeps scrolling and taking clicks, and a
            press outside, Escape or a notification followed closes it,
            focus going back to the bell. It takes the focus itself, so its
            name is read and the first Tab reaches "Marcar todas como lidas"
            rather than starting on it. */}
          <Popover.Content
            ref={panel}
            side="bottom"
            align="end"
            className={PANEL}
            initialFocus={panel}
          >
            {/* On a 320 to 360px phone the row cannot hold the title and
              "Marcar todas como lidas" on one line. The title keeps its
              words and the action's label breaks onto two lines, which
              still reads, where a cut "Notifica..." would not. The
              preferences' longer title has the row to itself but for the
              toggle. */}
            <div className="flex flex-none items-center justify-between gap-2 border-b border-line py-1.5 pr-1.5 pl-4">
              <Popover.Title className="m-0 shrink-0 text-13 font-[640] text-fg">
                {view === "inbox" ? labels.title : labels.preferencesTitle}
              </Popover.Title>
              <div className="flex items-center gap-0.5">
                {view === "inbox" && (
                  <button
                    type="button"
                    className={ACTION}
                    disabled={unreadCount === 0}
                    onClick={() => void markAllRead()}
                    data-ui
                  >
                    <CheckCheck size={15} className="flex-none" aria-hidden />
                    <span className="leading-[1.2] text-balance">
                      {labels.markAll}
                    </span>
                  </button>
                )}
                {/* One place for both ways: it opens the preferences and,
                  pressed, brings the list back, so the panel needs no
                  "Voltar". Its name is in the hint: the row has no room
                  for it beside the title on a phone. */}
                <Tooltip label={labels.settings}>
                  <button
                    type="button"
                    className={cn(
                      ACTION,
                      "min-w-9 justify-center px-0 pointer-coarse:min-w-11",
                    )}
                    aria-label={labels.settings}
                    aria-pressed={view === "preferences"}
                    onClick={() =>
                      setView(view === "inbox" ? "preferences" : "inbox")
                    }
                    data-ui
                  >
                    <Settings2 size={15} aria-hidden />
                  </button>
                </Tooltip>
              </div>
            </div>

            {view === "preferences" ? (
              <div className={popupScrollClass("grid gap-1 p-3")}>
                <Popover.Description className="m-0 px-1 pb-2 text-11 leading-[1.5] text-muted">
                  {labels.preferencesDescription}
                </Popover.Description>
                {(
                  [
                    ["follows_enabled", labels.follows],
                    ["review_likes_enabled", labels.reviewLikes],
                    ["list_likes_enabled", labels.listLikes],
                    ["comments_enabled", labels.comments],
                    ["screenshots_enabled", labels.screenshots],
                    ["journal_likes_enabled", labels.journalLikes],
                    ["releases_enabled", labels.releases],
                    ["missions_enabled", labels.missions],
                    ["badges_enabled", labels.badges],
                  ] as const
                ).map(([key, label]) => (
                  <label
                    className="flex min-h-13 items-center justify-between gap-5 rounded-8 border border-edge px-3 text-12 text-dim"
                    key={key}
                  >
                    <span>{label}</span>
                    <Switch
                      checked={preferences[key]}
                      disabled={saving}
                      aria-label={label}
                      onCheckedChange={() => void updatePreference(key)}
                    />
                  </label>
                ))}
                {saving && (
                  <span className="px-3 py-2 text-10 text-muted">
                    <LoaderCircle className="spin" size={13} aria-hidden />{" "}
                    {labels.saving}
                  </span>
                )}
              </div>
            ) : (
              <div
                className={popupScrollClass()}
                aria-busy={status === "loading"}
              >
                {status === "loading" && items.length === 0 && (
                  <NotificationSkeleton lang={lang} />
                )}
                {status === "error" && (
                  <div className={STATE} role="alert">
                    <BellOff size={24} aria-hidden />
                    <strong className="mt-3.5 text-13 text-fg">
                      {labels.error}
                    </strong>
                    <button
                      type="button"
                      className={cn(ACTION, "mt-3 text-brand-bright")}
                      onClick={() => void load()}
                      data-ui
                    >
                      {labels.retry}
                    </button>
                  </div>
                )}
                {status === "ready" && items.length === 0 && (
                  <div className={STATE}>
                    <Bell size={24} aria-hidden />
                    <strong className="mt-3.5 text-13 text-fg">
                      {labels.empty}
                    </strong>
                    <span className="mt-1.5 max-w-60 text-11 leading-[1.55]">
                      {labels.emptyDescription}
                    </span>
                  </div>
                )}
                {shown.map((item) => {
                  // A system notice shows nobody: whatever actor a row from
                  // an older server still carries, its face and name stay
                  // out of the inbox.
                  const system = isSystemPushKind(item.kind);
                  const actor = system ? null : item.actor;
                  const name =
                    actor?.display_name ||
                    actor?.username ||
                    labels.unknownUser;
                  const actorProfile = actor?.username
                    ? `/${lang}/u/${actor.username}`
                    : `/${lang}`;
                  // Nowhere to go means the post is gone or out of reach.
                  // The words still stand; only the link falls back.
                  // A clip's notice leads to its page, `clip/<id>`, and its
                  // words say clip; one from a build before clips leads to a
                  // shot's page and reads as a shot.
                  const clip = item.path?.startsWith("clip/") ?? false;
                  const end = notificationLineEnd(item);
                  // A comment's notice opens the comment's own page; from a
                  // server before those pages, its anchor on the item's.
                  const destination = item.comment_path ?? item.path;
                  const href = destination
                    ? `/${lang}/${destination}`
                    : actorProfile;
                  const moderation = MODERATION_KINDS.has(item.kind)
                    ? moderationCopy(item.kind, lang)
                    : null;
                  const release = item.kind === "wishlist_release";
                  const mission =
                    item.kind === "mission_streak_risk" ||
                    item.kind === "mission_reward";
                  // A badge the build does not know (a newer release's) is
                  // told without its name or its art.
                  const earned = item.kind === "badge_earned";
                  const badge =
                    earned && item.badge ? findBadge(item.badge) : undefined;
                  const Icon = moderation
                    ? moderation.icon
                    : release
                      ? CalendarCheck
                      : earned
                        ? Award
                        : item.kind === "mission_streak_risk"
                          ? Flame
                          : item.kind === "mineral_transfer" ||
                              item.kind === "mission_reward"
                            ? Gem
                            : item.kind === "follow"
                              ? UserPlus
                              : item.kind === "list_collaborator" ||
                                  item.kind === "list_invitation"
                                ? Users
                                : item.kind === "list_invitation_accepted"
                                  ? UserCheck
                                  : item.kind === "list_collaborator_left"
                                    ? UserMinus
                                    : item.kind === "profile_comment" ||
                                        item.kind === "screenshot_comment" ||
                                        item.kind === "post_comment"
                                      ? MessageCircle
                                      : item.kind.endsWith("_like")
                                        ? Heart
                                        : item.kind === "shop_gift"
                                          ? Gift
                                          : Bell;
                  const content = (
                    <>
                      <span
                        className={cn(
                          "group/avatar relative grid size-10.5 place-items-center rounded-full text-12 font-[650] text-fg [&>img]:size-full [&>img]:rounded-full [&>img]:object-cover",
                          !badge && "border border-control bg-inset",
                        )}
                      >
                        {badge ? (
                          <BadgeArt badge={badge} size={42} />
                        ) : system ? (
                          <img src="/icons/icon-192.png" alt="" />
                        ) : actor?.avatar_url ? (
                          <img src={getMediaUrl(actor.avatar_url)} alt="" />
                        ) : (
                          avatarInitial(actor)
                        )}
                        {isFrame(actor?.avatar_frame) && (
                          <AvatarFrame
                            frame={actor.avatar_frame}
                            motion="hover"
                          />
                        )}
                        {/* What happened, in a ring of the panel's colour
                          over the face's corner. */}
                        <span className="absolute -right-0.75 -bottom-0.75 grid size-5 place-items-center rounded-full border-2 border-overlay bg-brand text-white">
                          <Icon size={12} aria-hidden />
                        </span>
                      </span>
                      <span className="grid min-w-0 gap-1.25 text-12 leading-[1.45] [&_b]:font-semibold [&_strong]:font-[650] [&_strong]:text-fg">
                        <span>
                          {moderation ? (
                            <>
                              <strong>
                                {tri(
                                  lang,
                                  "Moderação",
                                  "Moderation",
                                  "Moderación",
                                )}
                              </strong>{" "}
                              {moderation.line}
                            </>
                          ) : release ? (
                            <>
                              <strong>{end.words}</strong>{" "}
                              {tri(
                                lang,
                                "saiu hoje, e está na sua lista de desejos",
                                "is out today, and it is on your wishlist",
                                "sale hoy, y está en tu lista de deseos",
                              )}
                            </>
                          ) : earned ? (
                            <>
                              <strong>
                                {tri(lang, "Insígnias", "Badges", "Insignias")}
                              </strong>{" "}
                              {badge ? (
                                <>
                                  {badge.secret
                                    ? tri(
                                        lang,
                                        "Você desbloqueou a conquista secreta",
                                        "You unlocked the secret achievement",
                                        "Desbloqueaste el logro secreto",
                                      )
                                    : tri(
                                        lang,
                                        "Você ganhou",
                                        "You earned",
                                        "Ganaste",
                                      )}{" "}
                                  <b>{tri(lang, ...badge.name)}</b>.
                                </>
                              ) : (
                                tri(
                                  lang,
                                  "Você ganhou uma insígnia.",
                                  "You earned a badge.",
                                  "Ganaste una insignia.",
                                )
                              )}
                            </>
                          ) : mission ? (
                            <>
                              <strong>
                                {tri(lang, "Missões", "Missions", "Misiones")}
                              </strong>{" "}
                              {item.kind === "mission_streak_risk"
                                ? tri(
                                    lang,
                                    "Sua sequência acaba à meia-noite. Cumpra uma missão hoje para mantê-la.",
                                    "Your streak ends at midnight. Do a mission today to keep it.",
                                    "Tu racha termina a medianoche. Cumple una misión hoy para mantenerla.",
                                  )
                                : tri(
                                    lang,
                                    "Você tem minérios para receber.",
                                    "You have minerals to claim.",
                                    "Tienes minerales por recibir.",
                                  )}
                            </>
                          ) : (
                            <>
                              <strong>{name}</strong>{" "}
                              {item.kind === "mineral_transfer"
                                ? tri(
                                    lang,
                                    "te enviou minérios",
                                    "sent you minerals",
                                    "te envió minerales",
                                  )
                                : item.kind === "follow"
                                  ? labels.newFollower
                                  : item.kind === "review_like"
                                    ? labels.reviewLike
                                    : item.kind === "profile_comment"
                                      ? item.is_reply
                                        ? labels.profileReply
                                        : labels.profileComment
                                      : item.kind === "profile_comment_like"
                                        ? labels.profileCommentLike
                                        : item.kind === "screenshot_like"
                                          ? clip
                                            ? labels.clipLike
                                            : labels.screenshotLike
                                          : item.kind === "screenshot_comment"
                                            ? item.is_reply
                                              ? clip
                                                ? labels.clipReply
                                                : labels.screenshotReply
                                              : clip
                                                ? labels.clipComment
                                                : labels.screenshotComment
                                            : item.kind ===
                                                "screenshot_comment_like"
                                              ? clip
                                                ? labels.clipCommentLike
                                                : labels.screenshotCommentLike
                                              : item.kind === "journal_like"
                                                ? labels.journalLike
                                                : item.kind === "post_comment"
                                                  ? item.is_reply
                                                    ? labels.postReply
                                                    : labels.postComment
                                                  : item.kind ===
                                                      "post_comment_like"
                                                    ? labels.postCommentLike
                                                    : item.kind === "list_like"
                                                      ? labels.listLike
                                                      : item.kind ===
                                                          "list_invitation"
                                                        ? tri(
                                                            lang,
                                                            "convidou você para colaborar na lista",
                                                            "invited you to collaborate on the list",
                                                            "te invitó a colaborar en la lista",
                                                          )
                                                        : item.kind ===
                                                            "list_invitation_accepted"
                                                          ? tri(
                                                              lang,
                                                              "aceitou seu convite para a lista",
                                                              "accepted your invitation to the list",
                                                              "aceptó tu invitación a la lista",
                                                            )
                                                          : item.kind ===
                                                              "list_collaborator"
                                                            ? tri(
                                                                lang,
                                                                "adicionou você como colaborador da lista",
                                                                "added you as a collaborator on the list",
                                                                "te añadió como colaborador de la lista",
                                                              )
                                                            : item.kind ===
                                                                "list_collaborator_left"
                                                              ? tri(
                                                                  lang,
                                                                  "saiu da sua lista",
                                                                  "left your list",
                                                                  "salió de tu lista",
                                                                )
                                                              : item.kind ===
                                                                  "award_like"
                                                                ? labels.awardLike
                                                                : item.kind ===
                                                                    "shop_gift"
                                                                  ? say(
                                                                      lang,
                                                                      giftText(
                                                                        item.gift_item &&
                                                                          isShopItem(
                                                                            item.gift_item,
                                                                          )
                                                                          ? item.gift_item
                                                                          : "streak-protection",
                                                                      ),
                                                                    )
                                                                  : tri(
                                                                      lang,
                                                                      "enviou uma atualização",
                                                                      "sent an update",
                                                                      "envió una actualización",
                                                                    )}
                              {end.colon && ":"}
                              {end.words && (
                                <>
                                  {" "}
                                  <b>
                                    {item.kind === "mineral_transfer"
                                      ? `(${end.words})`
                                      : end.words}
                                  </b>
                                </>
                              )}
                              {/* A tag, not the GIF: the inbox loads no
                                media. 16px tall, inside the line's 17px, so
                                a wrapped line keeps its spacing. */}
                              {end.gif && (
                                <>
                                  {" "}
                                  <span
                                    className={statusPillClass({
                                      className: "h-4 align-middle",
                                    })}
                                  >
                                    GIF
                                  </span>
                                </>
                              )}
                            </>
                          )}
                        </span>
                        <RelativeTime
                          className="text-10 text-muted"
                          value={item.created_at}
                          lang={lang}
                        />
                        {item.invitation &&
                          (item.invitation.pending ? (
                            <span className="flex flex-wrap items-center gap-2 pt-1">
                              <button
                                type="button"
                                className={buttonClass({
                                  tone: "primary",
                                  size: "sm",
                                })}
                                disabled={answering !== null}
                                onClick={() =>
                                  void answerInvitation(item, true)
                                }
                                data-ui
                              >
                                {answering === `${item.id}:accept` && (
                                  <LoaderCircle
                                    className="spin"
                                    size={13}
                                    aria-hidden
                                  />
                                )}
                                {tri(lang, "Aceitar", "Accept", "Aceptar")}
                              </button>
                              <button
                                type="button"
                                className={buttonClass({
                                  tone: "quiet",
                                  size: "sm",
                                })}
                                disabled={answering !== null}
                                onClick={() =>
                                  void answerInvitation(item, false)
                                }
                                data-ui
                              >
                                {answering === `${item.id}:decline` && (
                                  <LoaderCircle
                                    className="spin"
                                    size={13}
                                    aria-hidden
                                  />
                                )}
                                {tri(lang, "Recusar", "Decline", "Rechazar")}
                              </button>
                            </span>
                          ) : (
                            <span className="text-10 text-muted">
                              {tri(
                                lang,
                                "Convite expirado",
                                "Invitation expired",
                                "Invitación caducada",
                              )}
                            </span>
                          ))}
                        {answerError?.id === item.id && (
                          <span className="text-11 text-danger" role="alert">
                            {answerError.text}
                          </span>
                        )}
                      </span>
                      {!item.read_at && (
                        <span
                          className="size-1.75 rounded-full bg-brand-bright"
                          aria-label={labels.unread}
                        />
                      )}
                    </>
                  );
                  // An invitation is answered where it is, so its row is not a
                  // link: its two buttons are the way forward.
                  return item.invitation ? (
                    <div
                      key={item.id}
                      className={ROW}
                      data-unread={!item.read_at || undefined}
                    >
                      {content}
                    </div>
                  ) : moderation ? (
                    <button
                      type="button"
                      key={item.id}
                      className={ROW}
                      data-unread={!item.read_at || undefined}
                      data-ui
                      onClick={() => {
                        void markRead(item);
                        // The reason opens beside the panel, which closes,
                        // as the account menu does for its dialog; focus
                        // goes back to the bell when it is read.
                        setOpen(false);
                        setDetail(item);
                      }}
                    >
                      {content}
                    </button>
                  ) : destination?.includes("#comment-") ? (
                    <button
                      type="button"
                      key={item.id}
                      className={ROW}
                      data-unread={!item.read_at || undefined}
                      data-ui
                      onClick={() => {
                        void markRead(item);
                        openComment(href);
                      }}
                    >
                      {content}
                    </button>
                  ) : (
                    <Link
                      key={item.id}
                      href={href}
                      className={ROW}
                      data-unread={!item.read_at || undefined}
                      data-ui
                      onClick={() => {
                        void markRead(item);
                        setOpen(false);
                      }}
                    >
                      {content}
                    </Link>
                  );
                })}
                <InfiniteListFooter
                  list={list}
                  lang={lang}
                  rootMargin="400px 0px"
                  endNote={null}
                  className="mt-0 mb-3 px-4"
                  skeleton={<NotificationSkeleton lang={lang} />}
                />
              </div>
            )}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      <Dialog.Root
        open={Boolean(detail)}
        onOpenChange={(open) => !open && setDetail(null)}
      >
        <Dialog.Portal>
          <Dialog.Overlay
            className={cn(
              "notification-detail-backdrop",
              rootVeilClass("scrim"),
            )}
          />
          <Dialog.Content
            className="notification-detail-dialog"
            finalFocus={trigger}
          >
            <Dialog.Close aria-label={t.close}>
              <X size={18} />
            </Dialog.Close>
            <span aria-hidden data-kind={detail?.kind}>
              {(() => {
                const Icon = moderationCopy(detail?.kind ?? "", lang).icon;
                return <Icon size={22} />;
              })()}
            </span>
            <Dialog.Title>
              {moderationCopy(detail?.kind ?? "", lang).title}
            </Dialog.Title>
            <Dialog.Description>
              {moderationCopy(detail?.kind ?? "", lang).body}
            </Dialog.Description>
            <div>
              <span className={cn(eyebrowClass, "block")}>
                {tri(lang, "Justificativa", "Reason", "Motivo")}
              </span>
              <p>
                {moderationReasonText(detail?.target_title ?? null, lang) ||
                  tri(
                    lang,
                    "Sem justificativa registrada.",
                    "No reason on record.",
                    "Sin motivo registrado.",
                  )}
              </p>
            </div>
            <Dialog.Close className="notification-detail-confirm">
              {t.gotIt}
            </Dialog.Close>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}

// The rows of a notification, waiting: the same 76px row (80 on a phone),
// its avatar and two lines. `skeleton-block`, so the fill and the pulse are
// every other placeholder's, on the shared clock. The drawing is hidden; the
// status beside it is what a screen reader hears while the inbox is read.
function NotificationSkeleton({ lang }: { lang: UiLang }) {
  return (
    <>
      <p className="sr-only" role="status">
        {uiText(lang).loading}
      </p>
      <div className="grid" aria-hidden>
        {[0, 1, 2, 3].map((item) => (
          <div
            className="grid min-h-19 grid-cols-[44px_minmax(0,1fr)] items-center gap-3 border-b border-line px-4 py-3 max-md:min-h-20 max-md:px-3.5"
            key={item}
          >
            <span className="skeleton-block size-10.5 rounded-full" />
            <span className="grid gap-2">
              <span className="skeleton-block h-2.25 w-[88%] rounded-4" />
              <span className="skeleton-block h-2.25 w-[34%] rounded-4" />
            </span>
          </div>
        ))}
      </div>
    </>
  );
}
