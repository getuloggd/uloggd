"use client";

import { ExternalLink } from "lucide-react";
import { SensitiveCover } from "@/components/shared/sensitive-cover";
import Image from "next/image";
import Link from "next/link";
import { statusPillClass } from "@/components/ui/status-pill";
import { CRITICAL_REPORT_REASONS } from "@/features/moderation/report-reasons";
import type {
  ModerationPostRef,
  ModerationTarget,
} from "@/features/moderation/types";
import { getMediaUrl } from "@/features/media/media-url";
import { avatarInitial } from "@/features/profile/avatar";
import { formatVerdict } from "@/features/reviews/review-rating";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { calendarDate } from "@/shared/utils/dates";
import { slugTitle } from "@/shared/utils/slug-title";
import { cn } from "@/shared/utils/utils";
import { consoleLinkClass } from "./console-classes";

/** The public address of a post or a profile, or null when it has none. */
export function targetHref(
  ref: Pick<ModerationPostRef, "kind" | "public_id" | "username">,
  lang: UiLang,
) {
  if (ref.kind === "PROFILE")
    return ref.username ? `/${lang}/u/${ref.username}` : null;
  if (!ref.public_id) return null;
  switch (ref.kind) {
    case "REVIEW":
      return `/${lang}/review/${ref.public_id}`;
    case "DIARY":
      return `/${lang}/entry/${ref.public_id}`;
    case "LIST":
      return `/${lang}/lists/${ref.public_id}`;
    case "SCREENSHOT":
      return `/${lang}/shot/${ref.public_id}`;
    case "AWARD":
      return `/${lang}/awards/${ref.public_id}`;
    default:
      return null;
  }
}

/** Where a report's "Abrir" goes: the item, or the comment inside its thread. */
export function reportOpenHref(target: ModerationTarget, lang: UiLang) {
  if (!target.exists || target.deleted) return null;
  if (target.kind === "PROFILE_COMMENT" || target.kind === "CONTENT_COMMENT") {
    const parent = target.posted_on;
    const base = parent?.exists ? targetHref(parent, lang) : null;
    return base && target.public_id
      ? `${base}#comment-${target.public_id}`
      : base;
  }
  if (target.kind === "PROFILE")
    return targetHref({ kind: "PROFILE", username: target.username }, lang);
  return targetHref(
    {
      kind: target.kind as ModerationPostRef["kind"],
      public_id: target.public_id,
    },
    lang,
  );
}

/**
 * Where an audit line's content can still be opened: the item itself, or,
 * for a comment taken down, the post or wall it was on. A profile is left
 * out because the line already links the account, and a deleted post has
 * nothing left to open.
 */
export function auditContentLink(
  content: ModerationTarget | null,
  lang: UiLang,
): { href: string; removed: boolean } | null {
  if (!content || content.kind === "PROFILE") return null;
  const href = reportOpenHref(content, lang);
  if (href) return { href, removed: false };
  const comment =
    content.kind === "PROFILE_COMMENT" || content.kind === "CONTENT_COMMENT";
  const parent = content.posted_on;
  if (comment && content.exists && content.deleted && parent?.exists) {
    const thread = targetHref(parent, lang);
    if (thread) return { href: thread, removed: true };
  }
  return null;
}

function gameName(ref: {
  game_name?: string | null;
  game_slug?: string | null;
}) {
  return ref.game_name || (ref.game_slug ? slugTitle(ref.game_slug) : null);
}

/** "Avaliação de Hades", "Lista “Favoritos”", "perfil de @ana": a parent named. */
function parentLabel(ref: ModerationPostRef, lang: UiLang) {
  const game = gameName(ref);
  switch (ref.kind) {
    case "REVIEW":
      return game
        ? tri(
            lang,
            `avaliação de ${game}`,
            `review of ${game}`,
            `reseña de ${game}`,
          )
        : tri(lang, "uma avaliação", "a review", "una reseña");
    case "DIARY":
      return game
        ? tri(
            lang,
            `sessão de ${game}`,
            `session of ${game}`,
            `sesión de ${game}`,
          )
        : tri(lang, "uma sessão", "a session", "una sesión");
    case "LIST":
      return ref.title
        ? tri(
            lang,
            `lista “${ref.title}”`,
            `list “${ref.title}”`,
            `lista “${ref.title}”`,
          )
        : tri(lang, "uma lista", "a list", "una lista");
    case "SCREENSHOT":
      return game
        ? tri(
            lang,
            `captura de ${game}`,
            `screenshot of ${game}`,
            `captura de ${game}`,
          )
        : tri(lang, "uma captura", "a screenshot", "una captura");
    case "AWARD":
      return ref.title
        ? tri(
            lang,
            `premiação “${ref.title}”`,
            `awards “${ref.title}”`,
            `premiación “${ref.title}”`,
          )
        : tri(lang, "uma premiação", "an awards edition", "una premiación");
    case "PROFILE":
      return ref.username
        ? tri(
            lang,
            `perfil de @${ref.username}`,
            `@${ref.username}'s profile`,
            `perfil de @${ref.username}`,
          )
        : tri(lang, "um perfil", "a profile", "un perfil");
  }
}

/** The reported text, quoted, with the spoiler mark it already carries. */
function Quote({
  text,
  lang,
  spoiler,
}: {
  text: string | null | undefined;
  lang: UiLang;
  spoiler?: boolean;
}) {
  const clean = text?.trim();
  return (
    <blockquote className="m-0 grid min-w-0 gap-1.5 rounded-r-8 border-l-2 border-line-strong bg-inset px-3 py-2.5 text-12 leading-relaxed text-dim [overflow-wrap:anywhere]">
      {spoiler && (
        <span
          className={statusPillClass({
            tone: "warning",
            className: "justify-self-start",
          })}
        >
          {tri(
            lang,
            "Marcado como spoiler",
            "Marked as a spoiler",
            "Marcado como spoiler",
          )}
        </span>
      )}
      {clean ? (
        <span className="line-clamp-6 whitespace-pre-line">{clean}</span>
      ) : (
        <span className="text-muted italic">
          {tri(lang, "Sem texto", "No text", "Sin texto")}
        </span>
      )}
    </blockquote>
  );
}

/**
 * What a report is about, shown so it can be judged from the card.
 *
 * Lists, reviews and sessions reached the queue as a raw kind and an id with
 * nothing to act on: no title, no link, no removal. Every kind now draws its
 * own preview, with the link to the item and, for a comment, where it was
 * posted. Images reported for sexual content, child safety or violence come
 * covered, so the moderator chooses to look rather than having the worst of
 * the queue put in front of them, and of anyone behind them.
 */
export function ReportTarget({
  target,
  reason,
  lang,
}: {
  target: ModerationTarget;
  reason: string;
  lang: UiLang;
}) {
  if (!target.exists)
    return (
      <p className="m-0 rounded-8 border border-dashed border-line-strong px-3 py-2.5 text-11 text-muted italic">
        {tri(
          lang,
          "Este conteúdo não existe mais: foi excluído pelo autor ou já removido.",
          "This content no longer exists: its author deleted it or it was already removed.",
          "Este contenido ya no existe: su autor lo eliminó o ya se quitó.",
        )}
      </p>
    );
  if (target.deleted)
    return (
      <p className="m-0 rounded-8 border border-dashed border-line-strong px-3 py-2.5 text-11 text-muted italic">
        {/* A comment says who took it down, as its thread does: staff, or
            its author or the owner of the post it was on. */}
        {target.kind === "SCREENSHOT"
          ? tri(
              lang,
              "Captura removida",
              "Screenshot removed",
              "Captura eliminada",
            )
          : target.removed_by_staff
            ? tri(
                lang,
                "Comentário removido pela moderação",
                "Comment removed by moderation",
                "Comentario eliminado por moderación",
              )
            : tri(
                lang,
                "Comentário excluído",
                "Comment deleted",
                "Comentario eliminado",
              )}
      </p>
    );

  const game = gameName(target);
  const meta = (items: (string | null | undefined | false)[]) => {
    const shown = items.filter(Boolean) as string[];
    return shown.length ? (
      <p className="m-0 flex min-w-0 flex-wrap gap-x-2 gap-y-0.5 text-11 text-muted">
        {shown.map((item, index) => (
          <span key={index} className="min-w-0 [overflow-wrap:anywhere]">
            {item}
          </span>
        ))}
      </p>
    ) : null;
  };

  switch (target.kind) {
    case "PROFILE":
      return (
        <div className="grid min-w-0 gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className="grid size-9 flex-none place-items-center overflow-hidden rounded-full bg-inset text-12 font-semibold text-dim"
              aria-hidden
            >
              {target.avatar_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={getMediaUrl(target.avatar_url)}
                  alt=""
                  className="size-full object-cover"
                />
              ) : (
                avatarInitial({
                  display_name: target.title ?? null,
                  username: target.username ?? null,
                })
              )}
            </span>
            <span className="grid min-w-0">
              <strong className="truncate text-13 font-semibold text-fg">
                {target.title || `@${target.username ?? "?"}`}
              </strong>
              {target.username && (
                <span className="truncate text-11 text-muted">
                  @{target.username}
                </span>
              )}
            </span>
          </div>
          {target.excerpt && <Quote text={target.excerpt} lang={lang} />}
        </div>
      );
    case "REVIEW":
      return (
        <div className="grid min-w-0 gap-2">
          {meta([
            game,
            formatVerdict(
              target.rating ?? null,
              target.rating_mode,
              target.recommended ?? null,
              lang,
            ),
          ])}
          {target.title && (
            <strong className="text-13 font-semibold text-fg [overflow-wrap:anywhere]">
              {target.title}
            </strong>
          )}
          <Quote
            text={target.excerpt}
            lang={lang}
            spoiler={target.contains_spoilers}
          />
        </div>
      );
    case "DIARY":
      return (
        <div className="grid min-w-0 gap-2">
          {meta([
            game,
            target.played_on && calendarDate(target.played_on, lang, "long"),
          ])}
          <Quote
            text={target.excerpt}
            lang={lang}
            spoiler={target.contains_spoilers}
          />
        </div>
      );
    case "LIST":
      return (
        <div className="grid min-w-0 gap-2">
          {meta([
            target.list_kind === "TIERLIST"
              ? "Tier list"
              : tri(lang, "Coleção", "Collection", "Colección"),
            typeof target.item_count === "number" &&
              tri(
                lang,
                `${target.item_count.toLocaleString(lang)} ${target.item_count === 1 ? "jogo" : "jogos"}`,
                `${target.item_count.toLocaleString(lang)} ${target.item_count === 1 ? "game" : "games"}`,
                `${target.item_count.toLocaleString(lang)} ${target.item_count === 1 ? "juego" : "juegos"}`,
              ),
          ])}
          {target.title && (
            <strong className="text-13 font-semibold text-fg [overflow-wrap:anywhere]">
              {target.title}
            </strong>
          )}
          {target.excerpt && <Quote text={target.excerpt} lang={lang} />}
        </div>
      );
    case "SCREENSHOT": {
      const cover =
        target.sensitive ||
        CRITICAL_REPORT_REASONS.includes(reason) ||
        reason === "SEXUAL_CONTENT";
      const width = Math.max(1, target.width ?? 16);
      const height = Math.max(1, target.height ?? 9);
      const image = target.image_url ? (
        <Image
          src={target.image_url}
          alt=""
          width={Math.min(width, 760)}
          height={Math.round((height / width) * Math.min(width, 760))}
          unoptimized
          className="block h-auto max-h-80 w-auto max-w-full rounded-8 object-contain"
        />
      ) : (
        <p className="m-0 text-11 text-muted italic">
          {tri(
            lang,
            "Prévia indisponível",
            "Preview unavailable",
            "Vista previa no disponible",
          )}
        </p>
      );
      return (
        <div className="grid min-w-0 justify-items-start gap-2">
          {meta([game])}
          {/* The site's own cover, the one a sensitive screenshot already
              gets: one control for "you decide whether to look". */}
          <SensitiveCover
            sensitive={cover && Boolean(target.image_url)}
            lang={lang}
          >
            {image}
          </SensitiveCover>
          {target.contains_spoilers && (
            <span className={statusPillClass({ tone: "warning" })}>
              {tri(
                lang,
                "Marcada como spoiler",
                "Marked as a spoiler",
                "Marcada como spoiler",
              )}
            </span>
          )}
          {target.excerpt && <Quote text={target.excerpt} lang={lang} />}
        </div>
      );
    }
    case "PROFILE_COMMENT":
    case "CONTENT_COMMENT": {
      const parent = target.posted_on;
      const parentHref = parent?.exists ? targetHref(parent, lang) : null;
      return (
        <div className="grid min-w-0 gap-2">
          <Quote
            text={target.excerpt}
            lang={lang}
            spoiler={target.contains_spoilers}
          />
          {parent && (
            <p className="m-0 flex min-w-0 flex-wrap items-center gap-x-1.5 text-11 text-muted">
              {target.parent_id
                ? tri(lang, "Resposta em", "Reply on", "Respuesta en")
                : tri(lang, "Publicado em", "Posted on", "Publicado en")}{" "}
              {parentHref ? (
                <Link
                  href={parentHref}
                  target="_blank"
                  className={cn(consoleLinkClass, "font-semibold")}
                  data-ui
                >
                  <span className="min-w-0 truncate">
                    {parentLabel(parent, lang)}
                  </span>
                  <ExternalLink size={11} aria-hidden className="flex-none" />
                </Link>
              ) : (
                <span>
                  {parent.exists
                    ? parentLabel(parent, lang)
                    : tri(
                        lang,
                        "algo que não existe mais",
                        "something that no longer exists",
                        "algo que ya no existe",
                      )}
                </span>
              )}
            </p>
          )}
        </div>
      );
    }
    default:
      return null;
  }
}
