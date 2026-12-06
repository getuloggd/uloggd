"use client";

import { tabBarClass, tabClass } from "@/components/ui/tabs";
import type { SettingsProfile as Profile } from "@/features/settings/account-profile";
import type { XboxConnection } from "@/features/connections/xbox-connection";

import {
  AlertTriangle,
  CalendarDays,
  CloudDownload,
  CircleUserRound,
  Link2,
  SlidersHorizontal,
  Database,
  ShieldCheck,
  SwatchBook,
  UserRound,
  LockKeyhole,
  type LucideIcon,
} from "lucide-react";

import { calendarDate, localDate } from "@/shared/utils/dates";
import Link from "next/link";
import {
  guidelinesHref,
  guidelinesLabel,
} from "@/features/moderation/guidelines";
import {
  infractionIsWarning,
  infractionKindLabel,
  moderationReasonText,
  type InfractionEntry,
} from "@/features/moderation/infractions";
import { usePathname, useSearchParams } from "next/navigation";
import { shallowNavigate } from "@/components/shared/shallow-link";
import { motion } from "motion/react";
import { EASE_OUT, MOTION_MS } from "@/shared/constants/motion";
import { useStill } from "@/shared/hooks/use-still";
import { useApi } from "@/shared/hooks/use-api";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/shared/utils/utils";
import {
  SETTINGS_TABS,
  parseSettingsTab,
  settingsDocumentTitle,
  settingsTabLabel,
  type SettingsTab,
} from "@/features/settings/settings-tabs";
import { ProfileSettingsPanel } from "./profile-settings-panel";
import { PasskeySettings } from "./passkey-settings";
import { TwoFactorSettings } from "./two-factor-settings";
import { DeleteAccount } from "./delete-account";
import { AppearanceSettings } from "./appearance-settings";
import { PushSettings } from "./push-settings";
import { InstallSettings } from "./install-settings";
import { ContentPreferences } from "./content-preferences";
import { PrivacySettings, type FollowRequest } from "./privacy-settings";
import { UsernameSettings } from "./username-settings";
import { BackloggdImportSettings } from "./backloggd-import-settings";
import { settingsLinkClass } from "./settings-card";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { DataSettings } from "./data-settings";
import { SessionSettings } from "./session-settings";
import { LoginMethods } from "./login-methods";
import { EmailSettings } from "./email-settings";
import { PasswordSettings } from "./password-settings";
import { ConnectionSettings } from "./connection-settings";
import { SecurityOverview, type SecurityFacts } from "./security-overview";
import { ONE_VISIT_PARAMS, revealSettingsCard } from "./settings-search";
import { SettingsTabDirtyContext } from "./settings-tab-state";
import {
  SettingsFactCard,
  countLabel,
  factNoteClass,
  factValueClass,
} from "./settings-parts";

type BlockedProfile = {
  id: string;
  username: string;
  display_name: string | null;
};

const TAB_ICONS: Record<SettingsTab, LucideIcon> = {
  general: CircleUserRound,
  profile: UserRound,
  preferences: SlidersHorizontal,
  privacy: LockKeyhole,
  appearance: SwatchBook,
  // Beside appearance rather than under privacy: connecting an account is
  // something you set up once, not a decision about who sees what.
  connections: Link2,
  import: CloudDownload,
  security: ShieldCheck,
  data: Database,
};

/** How wide the fade at a scrolled edge of the tab row is, in pixels. */
const EDGE = 28;

export function AccountSettings({
  profile,
  blockedProfiles,
  followRequests,
  blockedFetchedCount,
  requestsFetchedCount,
  requestTotal,
  blockedTotal,
  blockedReadFailed = false,
  requestsReadFailed = false,
  infractions,
  infractionHistory = null,
  appealHref,
  currentEmail,
  hasPassword,
  lang,
  vapidPublicKey,
  xboxConnection = null,
}: {
  profile: Profile;
  blockedProfiles: BlockedProfile[];
  followRequests: FollowRequest[];
  blockedFetchedCount: number;
  requestsFetchedCount: number;
  requestTotal: number;
  blockedTotal: number;
  /** The server could not read the list, so its card offers a retry. */
  blockedReadFailed?: boolean;
  requestsReadFailed?: boolean;
  /** Null when the account state could not be read. */
  infractions: number | null;
  /** The record itself, newest first, when the account state carries it. */
  infractionHistory?: InfractionEntry[] | null;
  /** A mail to support with the account named, the same the suspended page sends. */
  appealHref: string;
  currentEmail: string | null;
  /** Null when the sign-in methods could not be read on the server. */
  hasPassword: boolean | null;
  lang: UiLang;
  /** Empty when the deployment has no keys, which hides the control. */
  vapidPublicKey: string;
  /** The Xbox link, null when there is none or it could not be read. */
  xboxConnection?: XboxConnection | null;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tab = parseSettingsTab(searchParams.get("tab"));
  const still = useStill();

  // Every tab opened stays mounted, hidden while another is showing. Drawing
  // only the current one threw away whatever the others held: a profile draft
  // vanished on a tab switch, and a privacy choice saved a moment ago came
  // back with its old value, because the panel was rebuilt from what the page
  // read when it first loaded.
  const [visited, setVisited] = useState<ReadonlySet<SettingsTab>>(
    () => new Set([tab]),
  );
  if (!visited.has(tab)) setVisited(new Set([...visited, tab]));
  // The tab the page opened on arrives without an entrance; the ones opened
  // later rise in like a section changing.
  const [firstTab] = useState(tab);

  const [dirty, setDirty] = useState<ReadonlySet<SettingsTab>>(new Set());
  const reporters = useMemo(
    () =>
      Object.fromEntries(
        SETTINGS_TABS.map((id) => [
          id,
          (isDirty: boolean) =>
            setDirty((current) => {
              if (current.has(id) === isDirty) return current;
              const next = new Set(current);
              if (isDirty) next.add(id);
              else next.delete(id);
              return next;
            }),
        ]),
      ) as Record<SettingsTab, (dirty: boolean) => void>,
    [],
  );

  // Sign-in methods the server could not read are asked for here, so the
  // password card can still tell "change" from "create".
  const identities = useApi<{ data: { provider: string }[] }>(
    hasPassword === null ? "/account/identities" : null,
  );
  const knownHasPassword =
    hasPassword ??
    (identities.payload
      ? identities.payload.data.some(({ provider }) => provider === "email")
      : null);
  // Both reads failed: the cards that depend on it say so and offer a retry
  // instead of a skeleton that never resolves.
  const identitiesFailed =
    knownHasPassword === null && identities.error != null;

  const [security, setSecurity] = useState<SecurityFacts>({
    twoFactor: null,
    passkeys: null,
    sessions: null,
  });
  // Stable, and a no-op when nothing changed: the cards report from effects
  // that depend on these, so a new function or a new object every render
  // would report again forever.
  const report = useMemo(() => {
    const set =
      <K extends keyof SecurityFacts>(key: K) =>
      (value: SecurityFacts[K]) =>
        setSecurity((current) =>
          current[key] === value ? current : { ...current, [key]: value },
        );
    return {
      twoFactor: set("twoFactor"),
      passkeys: set("passkeys"),
      sessions: set("sessions"),
    };
  }, []);

  function selectTab(nextTab: SettingsTab) {
    const nextParams = new URLSearchParams(searchParams.toString());
    nextParams.set("tab", nextTab);
    // The result of a connect flow or an email link belongs to the tab that
    // started it. Carried along, it would greet somebody with "Twitch account
    // connected" on a tab they opened an hour later.
    for (const key of ONE_VISIT_PARAMS) nextParams.delete(key);
    const query = nextParams.toString();
    // The address only. Every tab is drawn here from what the page already
    // read, and asking the router made the server read all six of those
    // things again just to change which panel was showing.
    shallowNavigate(query ? `${pathname}?${query}` : pathname, {
      replace: true,
    });
  }

  function moveTab(event: React.KeyboardEvent<HTMLElement>) {
    if (
      event.key !== "ArrowLeft" &&
      event.key !== "ArrowRight" &&
      event.key !== "Home" &&
      event.key !== "End"
    )
      return;
    event.preventDefault();
    const currentIndex = SETTINGS_TABS.indexOf(tab);
    const nextIndex =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? SETTINGS_TABS.length - 1
          : (currentIndex +
              (event.key === "ArrowRight" ? 1 : -1) +
              SETTINGS_TABS.length) %
            SETTINGS_TABS.length;
    const nextTab = SETTINGS_TABS[nextIndex];
    selectTab(nextTab);
    window.requestAnimationFrame(() =>
      document.getElementById(`settings-tab-${nextTab}`)?.focus(),
    );
  }

  // The browser tab names the section, so history and a row of open tabs
  // tell "Segurança" from "Perfil". The root layout's template adds the site's
  // name; a client-side title has to add it itself.
  useEffect(() => {
    document.title = `${settingsDocumentTitle(tab, lang)} · uloggd`;
  }, [tab, lang]);

  // A link to a card (`?tab=privacy#privacy-blocked-title`) that arrives by
  // the address rather than through the search: scroll to it once its tab is
  // up. On a full load the browser does this itself.
  const arrived = useRef(false);
  useEffect(() => {
    if (!arrived.current) {
      arrived.current = true;
      return;
    }
    const id = window.location.hash.slice(1);
    if (id) revealSettingsCard(id, tab, still);
  }, [tab, still]);

  // The row of tabs scrolls inside itself when it is wider than the column,
  // which on a phone is always. It keeps the current tab in view (a link to
  // ?tab=data used to open with "Dados" off the edge) and fades whichever
  // edge has more tabs beyond it, so the row says it scrolls.
  const rail = useRef<HTMLElement>(null);
  const [edges, setEdges] = useState({ start: false, end: false });
  const placed = useRef(false);
  useLayoutEffect(() => {
    const node = rail.current;
    const current = node?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!node || !current) return;
    const left = current.offsetLeft - EDGE;
    const right = current.offsetLeft + current.offsetWidth + EDGE;
    const target =
      left < node.scrollLeft
        ? left
        : right > node.scrollLeft + node.clientWidth
          ? right - node.clientWidth
          : null;
    if (target !== null)
      node.scrollTo({
        left: Math.max(0, target),
        behavior: still || !placed.current ? "auto" : "smooth",
      });
    placed.current = true;
  }, [tab, still]);
  useEffect(() => {
    const node = rail.current;
    if (!node) return;
    const measure = () => {
      const start = node.scrollLeft > 1;
      const end = node.scrollLeft + node.clientWidth < node.scrollWidth - 1;
      setEdges((current) =>
        current.start === start && current.end === end
          ? current
          : { start, end },
      );
    };
    measure();
    node.addEventListener("scroll", measure, { passive: true });
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => {
      node.removeEventListener("scroll", measure);
      observer.disconnect();
    };
  }, []);

  // Written out whole so Tailwind finds them; 28px matches EDGE.
  const fade = edges.start
    ? edges.end
      ? "[mask-image:linear-gradient(to_right,transparent,black_28px,black_calc(100%-28px),transparent)]"
      : "[mask-image:linear-gradient(to_right,transparent,black_28px)]"
    : edges.end
      ? "[mask-image:linear-gradient(to_right,black_calc(100%-28px),transparent)]"
      : "";

  function panel(id: SettingsTab) {
    switch (id) {
      case "general":
        return (
          <div className="grid gap-3 md:grid-cols-2">
            <UsernameSettings
              initialUsername={profile.username}
              changedAt={profile.username_changed_at}
              lang={lang}
            />
            {/* In General rather than Security: it answers "what is this
                account", not "how is it protected", and it is the thing
                somebody locked out needs first. */}
            <LoginMethods lang={lang} />
            <SettingsFactCard
              id="general-birth-date-title"
              icon={CalendarDays}
              label={tri(
                lang,
                "Data de nascimento",
                "Birth date",
                "Fecha de nacimiento",
              )}
            >
              <p className={factValueClass}>
                {profile.birth_date
                  ? calendarDate(profile.birth_date, lang, "long")
                  : tri(lang, "Não informada", "Not provided", "No indicada")}
              </p>
              <p className={factNoteClass}>
                {tri(
                  lang,
                  "Informação privada e permanente.",
                  "Private and permanent information.",
                  "Información privada y permanente.",
                )}
              </p>
            </SettingsFactCard>
            <Infractions
              count={infractions}
              history={infractionHistory}
              appealHref={appealHref}
              lang={lang}
            />
          </div>
        );
      case "profile":
        return <ProfileSettingsPanel initial={profile} lang={lang} />;
      case "preferences":
        return (
          <div className="grid gap-4">
            <ContentPreferences
              initialScope={profile.custom_cover_scope}
              lang={lang}
            />
            {/* Above push on purpose: on iPhone, installing is what makes
                push possible at all, so the order matches the dependency.
                Which kinds of notice arrive is chosen in the notification
                centre; this is only whether this device can be reached. */}
            <InstallSettings lang={lang} />
            <PushSettings lang={lang} vapidPublicKey={vapidPublicKey} />
          </div>
        );
      case "privacy":
        return (
          <PrivacySettings
            initialScope={profile.profile_comment_scope}
            initialContentScope={profile.content_comment_scope}
            initialVisibility={profile.profile_visibility}
            initialLibraryVisibility={profile.library_visibility}
            initialPrivate={profile.is_private ?? false}
            initialTwitchUsername={profile.twitch_username}
            initialTwitchLive={profile.twitch_live_visible ?? true}
            initialSteamConnected={Boolean(profile.steam_id)}
            initialSteamPlaying={profile.steam_playing_visible ?? true}
            initialXboxConnected={Boolean(profile.xbox_gamertag)}
            initialXboxPlaying={profile.xbox_playing_visible ?? true}
            initialMissionStreak={profile.mission_streak_visible ?? true}
            initialRequests={followRequests}
            initialBlocked={blockedProfiles}
            initialRequestsFetched={requestsFetchedCount}
            initialBlockedFetched={blockedFetchedCount}
            requestTotal={requestTotal}
            blockedTotal={blockedTotal}
            requestsReadFailed={requestsReadFailed}
            blockedReadFailed={blockedReadFailed}
            lang={lang}
          />
        );
      case "appearance":
        return <AppearanceSettings lang={lang} />;
      case "connections":
        return (
          <ConnectionSettings
            twitchUsername={profile.twitch_username}
            steamId={profile.steam_id}
            steamUsername={profile.steam_username}
            xbox={xboxConnection}
            lang={lang}
          />
        );
      case "import":
        return (
          <BackloggdImportSettings lang={lang} username={profile.username} />
        );
      case "security":
        return (
          <div className="grid gap-4">
            <SecurityOverview
              lang={lang}
              currentEmail={currentEmail}
              hasPassword={knownHasPassword}
              passwordUnknown={identitiesFailed}
              facts={security}
            />
            {/* First, and in this order: the address is how you get back in,
                the password is what you get back in with, and everything
                below is protection layered on top of those two. */}
            <EmailSettings currentEmail={currentEmail} lang={lang} />
            <PasswordSettings
              hasPassword={knownHasPassword}
              readFailed={identitiesFailed}
              onRetry={identities.reload}
              lang={lang}
            />
            <TwoFactorSettings
              lang={lang}
              hasPassword={knownHasPassword}
              onStatusChange={report.twoFactor}
            />
            <PasskeySettings lang={lang} onCountChange={report.passkeys} />
            <SessionSettings lang={lang} onCountChange={report.sessions} />
          </div>
        );
      case "data":
        return (
          <div className="grid gap-4">
            <DataSettings
              lang={lang}
              username={profile.username ?? ""}
              hasPassword={knownHasPassword}
            />
            {/* Here rather than in General, where the page opens: the one
                action that cannot be undone at all sits with the other
                destructive ones, at the end of the last tab. */}
            <DeleteAccount
              username={profile.username}
              lang={lang}
              hasPassword={knownHasPassword}
            />
          </div>
        );
    }
  }

  return (
    <div className="flex min-w-0 flex-col">
      <nav
        ref={rail}
        className={tabBarClass({
          className: cn("relative mb-5.5", fade),
        })}
        role="tablist"
        aria-label={tri(
          lang,
          "Seções das configurações",
          "Settings sections",
          "Secciones de los ajustes",
        )}
        onKeyDown={moveTab}
      >
        {SETTINGS_TABS.map((id) => {
          const Icon = TAB_ICONS[id];
          const unsaved = dirty.has(id);
          return (
            <button
              key={id}
              type="button"
              role="tab"
              id={`settings-tab-${id}`}
              // Only a panel that exists: tabs not opened yet have none.
              aria-controls={
                visited.has(id) ? `settings-panel-${id}` : undefined
              }
              aria-selected={tab === id}
              className={tabClass()}
              data-ui
              tabIndex={tab === id ? 0 : -1}
              onClick={() => selectTab(id)}
            >
              <Icon size={15} aria-hidden />
              {settingsTabLabel(id, lang)}
              {unsaved && (
                <>
                  <span
                    aria-hidden
                    className="size-1.5 flex-none rounded-full bg-warning"
                  />
                  <span className="sr-only">
                    {tri(
                      lang,
                      "(alterações não salvas)",
                      "(unsaved changes)",
                      "(cambios sin guardar)",
                    )}
                  </span>
                </>
              )}
            </button>
          );
        })}
      </nav>
      {SETTINGS_TABS.filter((id) => visited.has(id)).map((id) => {
        const active = id === tab;
        return (
          <SettingsTabDirtyContext.Provider key={id} value={reporters[id]}>
            {/* One entrance for the section rather than one per card inside:
                the section arrived, not eleven separate things. Ids inside a
                panel are card addresses, so scrolling to one stops below the
                sticky header instead of under it. */}
            <motion.div
              className="min-w-0 outline-none [&_[id]]:scroll-mt-24"
              id={`settings-panel-${id}`}
              role="tabpanel"
              aria-labelledby={`settings-tab-${id}`}
              hidden={!active}
              tabIndex={0}
              initial={still || id === firstTab ? false : { opacity: 0, y: 6 }}
              animate={active ? { opacity: 1, y: 0 } : { opacity: 0, y: 6 }}
              transition={
                still || !active
                  ? { duration: 0 }
                  : { duration: MOTION_MS.enter / 1000, ease: EASE_OUT }
              }
            >
              {panel(id)}
            </motion.div>
          </SettingsTabDirtyContext.Provider>
        );
      })}
    </div>
  );
}

/**
 * The account's standing. A shield when there is nothing on record, a
 * warning only when there is: the warning triangle in green read as an alarm
 * that said all was well.
 *
 * With the history, each entry says what it was (in the reader's language:
 * the database stores the kind in Portuguese), when, until when, the
 * moderator's words, and links to the rules and to an appeal. A count alone
 * told somebody they had a record and nothing about it.
 */
export function Infractions({
  count,
  history,
  appealHref,
  lang,
}: {
  count: number | null;
  history: InfractionEntry[] | null;
  appealHref: string;
  lang: UiLang;
}) {
  const clean = count === 0;
  return (
    <SettingsFactCard
      id="general-infractions-title"
      icon={clean ? ShieldCheck : AlertTriangle}
      tone={count === null ? "default" : clean ? "success" : "warning"}
      label={tri(lang, "Infrações", "Infractions", "Infracciones")}
    >
      <p className={factValueClass}>
        {count === null
          ? tri(
              lang,
              "Não foi possível consultar agora",
              "Could not be checked right now",
              "No se pudo consultar ahora",
            )
          : clean
            ? tri(
                lang,
                "Conta em situação regular",
                "Account in good standing",
                "Cuenta en regla",
              )
            : countLabel(
                lang,
                count,
                ["registro", "record", "registro"],
                ["registros", "records", "registros"],
              )}
      </p>
      {!clean && history && history.length > 0 && (
        <ol className="m-0 mt-1 grid list-none gap-1.5 p-0">
          {history.map((entry) => {
            const details = moderationReasonText(entry.details, lang);
            const ends = entry.expires_at ? new Date(entry.expires_at) : null;
            return (
              <li
                key={entry.id}
                className="grid min-w-0 gap-0.5 rounded-9 border border-edge bg-raised px-3 py-2 text-11 leading-normal"
              >
                <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                  <strong className="font-[620] text-fg">
                    {infractionKindLabel(entry.reason, lang)}
                  </strong>
                  {/* A moment, in the reader's zone; the server may draw
                      it in its own. */}
                  <span className="text-muted" suppressHydrationWarning>
                    {localDate(entry.created_at, lang, "long")}
                  </span>
                </span>
                {ends && !infractionIsWarning(entry.reason) && (
                  <span className="text-muted" suppressHydrationWarning>
                    {tri(
                      lang,
                      `Até ${localDate(ends, lang, "long")}`,
                      `Until ${localDate(ends, lang, "long")}`,
                      `Hasta el ${localDate(ends, lang, "long")}`,
                    )}
                  </span>
                )}
                {details && (
                  <span className="text-dim wrap-anywhere">{details}</span>
                )}
              </li>
            );
          })}
        </ol>
      )}
      <p className={factNoteClass}>
        {count === null ? (
          tri(
            lang,
            "Recarregue a página para tentar de novo.",
            "Reload the page to try again.",
            "Recarga la página para intentarlo de nuevo.",
          )
        ) : clean ? (
          tri(
            lang,
            "Nenhuma infração registrada na sua conta.",
            "No infractions recorded on your account.",
            "Ninguna infracción registrada en tu cuenta.",
          )
        ) : (
          <>
            {tri(
              lang,
              "As regras estão nas ",
              "The rules are in the ",
              "Las reglas están en las ",
            )}
            <Link
              className={settingsLinkClass}
              href={guidelinesHref(lang)}
              target="_blank"
              data-ui
            >
              {guidelinesLabel(lang).toLocaleLowerCase(lang)}
            </Link>
            {tri(
              lang,
              ". Acha que alguma decisão foi um engano? ",
              ". Think a decision was a mistake? ",
              ". ¿Crees que alguna decisión fue un error? ",
            )}
            <a className={settingsLinkClass} href={appealHref} data-ui>
              {tri(
                lang,
                "Escreva para o suporte",
                "Write to support",
                "Escribe a soporte",
              )}
            </a>
          </>
        )}
      </p>
    </SettingsFactCard>
  );
}
