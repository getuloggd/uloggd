import {
  BADGES,
  EARLY_MEMBER_DEADLINE,
  badgeOrder,
  findBadge,
  type BadgeDefinition,
} from "@/features/badges/badge-catalogue";
import type { ProfileBadgesAnswer } from "@/features/badges/badge-types";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { localDate } from "@/shared/utils/dates";

/**
 * A badge as a page draws it: the definition, when it was earned (null when
 * not yet), whether moderation hid it, the owner's progress in the unit a
 * person reads (hours, not minutes) and how many members hold it.
 */
export type BadgeEntry = {
  badge: BadgeDefinition;
  earnedAt: string | null;
  hidden: boolean;
  progress: { current: number; target: number } | null;
  holders: number;
  /** A badge that can no longer be earned (joining before 2027). */
  closed: boolean;
};

function shownProgress(
  badge: BadgeDefinition,
  progress: { current: number; target: number } | undefined,
) {
  if (!progress || badge.unit === "once") return null;
  if (badge.unit === "minutes")
    return {
      current: Math.floor(progress.current / 60),
      target: Math.round(progress.target / 60),
    };
  return { current: progress.current, target: progress.target };
}

/**
 * A secret badge not earned yet, as it is drawn: a mystery on the badge's
 * own frame and colours, named only as a secret, with its hint for a rule.
 */
function veiled(badge: BadgeDefinition): BadgeDefinition {
  if (!badge.secret) return badge;
  return {
    ...badge,
    picture: "mystery",
    name: ["Conquista secreta", "Secret achievement", "Logro secreto"],
    rule: badge.secret,
  };
}

/**
 * The answer split into what was earned (newest first, hidden ones only
 * for whoever the answer showed them to) and, for the owner, what was not
 * (in the catalogue's order, closest to done first within it is left to
 * the reader: the order is the catalogue's, so related badges stay
 * together). Slugs this build does not know are left out.
 */
export function badgeEntries(answer: ProfileBadgesAnswer, joinedAt?: string) {
  const progress = new Map(
    (answer.progress ?? []).map((row) => [row.slug, row]),
  );
  const earnedSlugs = new Set(answer.earned.map((row) => row.slug));
  const holders = (slug: string) => answer.holders[slug] ?? 0;
  const earned: BadgeEntry[] = answer.earned.flatMap((row) => {
    const badge = findBadge(row.slug);
    return badge
      ? [
          {
            badge,
            earnedAt: row.earned_at,
            hidden: row.hidden,
            progress: null,
            holders: holders(row.slug),
            closed: false,
          },
        ]
      : [];
  });
  const joined = joinedAt ? Date.parse(joinedAt) : NaN;
  const locked: BadgeEntry[] = answer.progress
    ? BADGES.filter((badge) => !earnedSlugs.has(badge.slug))
        .map((badge) => ({
          badge: veiled(badge),
          earnedAt: null,
          hidden: false,
          progress: shownProgress(badge, progress.get(badge.slug)),
          holders: holders(badge.slug),
          closed:
            badge.family === "early" &&
            (Number.isNaN(joined) ? Date.now() : joined) >=
              EARLY_MEMBER_DEADLINE,
        }))
        .sort((a, b) => badgeOrder(a.badge.slug) - badgeOrder(b.badge.slug))
    : [];
  return { earned, locked };
}

/** The share of a badge's progress done, 0 to 1. */
export function progressShare(progress: { current: number; target: number }) {
  return progress.target > 0
    ? Math.min(1, Math.max(0, progress.current / progress.target))
    : 0;
}

/** "7/10", "42/100 h", "120/365 dias". */
export function progressText(entry: BadgeEntry, lang: UiLang) {
  const progress = entry.progress;
  if (!progress) return "";
  const number = new Intl.NumberFormat(lang);
  const pair = `${number.format(Math.min(progress.current, progress.target))}/${number.format(progress.target)}`;
  if (entry.badge.unit === "minutes") return `${pair} h`;
  if (entry.badge.unit === "days")
    return `${pair} ${tri(lang, "dias", "days", "días")}`;
  return pair;
}

/** "5 de jan. de 2026": a moment, so in the reader's own zone. */
export function badgeDate(iso: string, lang: UiLang) {
  return localDate(iso, lang, "short");
}

/** "Conquistada em 5 de jan. de 2026". */
export function earnedText(iso: string, lang: UiLang) {
  const date = badgeDate(iso, lang);
  return tri(
    lang,
    `Conquistada em ${date}`,
    `Earned on ${date}`,
    `Conseguida el ${date}`,
  );
}

/** How many members hold it, said whole. */
export function holdersText(count: number, lang: UiLang) {
  if (count === 0)
    return tri(
      lang,
      "Ninguém tem esta insígnia ainda",
      "Nobody has this badge yet",
      "Nadie tiene esta insignia todavía",
    );
  const n = new Intl.NumberFormat(lang).format(count);
  return count === 1
    ? tri(
        lang,
        "1 membro tem esta insígnia",
        "1 member has this badge",
        "1 miembro tiene esta insignia",
      )
    : tri(
        lang,
        `${n} membros têm esta insígnia`,
        `${n} members have this badge`,
        `${n} miembros tienen esta insignia`,
      );
}

export const badgeText = {
  title: ["Insígnias", "Badges", "Insignias"],
  earnedTab: ["Conquistadas", "Earned", "Conseguidas"],
  lockedTab: ["Ainda não", "Not yet", "Todavía no"],
  viewAll: ["Ver todas", "View all", "Ver todas"],
  hidden: [
    "Ocultada pela moderação",
    "Hidden by moderation",
    "Ocultada por la moderación",
  ],
  closed: [
    "Não pode mais ser conquistada",
    "Can no longer be earned",
    "Ya no se puede conseguir",
  ],
  howTo: ["Como conquistar", "How to earn it", "Cómo conseguirla"],
  close: ["Fechar", "Close", "Cerrar"],
  locked: ["Ainda não conquistada", "Not earned yet", "Todavía no conseguida"],
} as const satisfies Record<string, readonly [string, string, string]>;

export function say(key: keyof typeof badgeText, lang: UiLang) {
  const [pt, en, es] = badgeText[key];
  return tri(lang, pt, en, es);
}
