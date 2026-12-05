"use client";

import { api, settle } from "@/shared/api/api-client";

import { AnimatePresence, motion } from "motion/react";
import { useStill } from "@/shared/hooks/use-still";
import { EASE_OUT, MOTION_MS } from "@/shared/constants/motion";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Info,
  Link2,
  LoaderCircle,
  RefreshCw,
  Unlink,
} from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import {
  SteamIcon,
  TwitchIcon,
  XboxIcon,
  providerTileClass,
} from "@/components/shared/provider-icons";
import { RelativeTime } from "@/components/shared/relative-time";
import type {
  XboxConnection,
  XboxSyncOutcome,
} from "@/features/connections/xbox-connection";
import * as Dialog from "@/components/ui/dialog";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogDescriptionClass,
  dialogFooterClass,
  dialogMarkClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  SettingsCard,
  settingsButtonClass,
  settingsRemoveButtonClass,
  settingsRowClass,
} from "./settings-card";
import { settingsNoticeClass } from "./settings-parts";

/**
 * How a result reads. A cancel that the person chose is information, not a
 * failure, so it is neutral rather than drawn in the error colour.
 */
type Notice = { tone: "ok" | "info" | "error"; text: string };
type ServiceId = "twitch" | "steam" | "xbox";

/**
 * One service's worth of wiring, so adding the next one is a table entry
 * rather than another copy of the same row.
 */
type Service = {
  id: ServiceId;
  label: string;
  Icon: React.ComponentType<{ size?: number }>;
  /** The service's own colour, for its mark and its connect button. */
  brand: string;
  /** Where the linked account lives, for the outbound link on the handle. */
  profileUrl: (address: string) => string;
  /** What the connection shows on the profile, which is what leaving it removes. */
  powers: (lang: UiLang) => string[];
  /** Why connect, under the name while there is no connection. */
  pitch: (lang: UiLang) => string;
  /** Portuguese gives the name a gender: "da Twitch", "do Xbox". */
  pt: { of: "da" | "do"; the: "a" | "o" };
};

const SERVICES: Service[] = [
  {
    id: "twitch",
    label: "Twitch",
    pt: { of: "da", the: "a" },
    Icon: TwitchIcon,
    brand: providerTileClass.twitch,
    profileUrl: (handle) => `https://twitch.tv/${handle}`,
    powers: (lang) => [
      tri(
        lang,
        "O link do canal nas suas redes do perfil.",
        "The channel link among your profile's social networks.",
        "El enlace del canal en las redes de tu perfil.",
      ),
      tri(
        lang,
        "O card que avisa quando você está ao vivo.",
        "The card that says when you are live.",
        "La tarjeta que avisa cuando estás en directo.",
      ),
    ],
    pitch: (lang) =>
      tri(
        lang,
        "Conecte para mostrar seu canal no perfil e avisar quando você estiver ao vivo.",
        "Connect to show your channel on your profile and let people know when you are live.",
        "Conecta para mostrar tu canal en tu perfil y avisar cuando estés en directo.",
      ),
  },
  {
    id: "steam",
    label: "Steam",
    pt: { of: "da", the: "a" },
    Icon: SteamIcon,
    brand: providerTileClass.steam,
    // By id rather than by name: a Steam display name is not addressable and
    // changes whenever its owner feels like it.
    profileUrl: (id) => `https://steamcommunity.com/profiles/${id}`,
    powers: (lang) => [
      tri(
        lang,
        "O link do perfil da Steam nas suas redes do perfil.",
        "The Steam profile link among your profile's social networks.",
        "El enlace del perfil de Steam en las redes de tu perfil.",
      ),
      tri(
        lang,
        "O que você está jogando agora, mostrado no seu perfil.",
        "What you are playing right now, shown on your profile.",
        "Lo que estás jugando ahora, mostrado en tu perfil.",
      ),
    ],
    pitch: (lang) =>
      tri(
        lang,
        "Conecte para mostrar seu perfil da Steam e o que você está jogando agora.",
        "Connect to show your Steam profile and what you are playing right now.",
        "Conecta para mostrar tu perfil de Steam y a qué estás jugando ahora.",
      ),
  },
  {
    id: "xbox",
    label: "Xbox",
    pt: { of: "do", the: "o" },
    Icon: XboxIcon,
    brand: providerTileClass.xbox,
    profileUrl: (gamertag) =>
      `https://account.xbox.com/profile?gamertag=${encodeURIComponent(gamertag)}`,
    powers: (lang) => [
      tri(
        lang,
        "A Gamertag ligada à sua conta do uloggd.",
        "The Gamertag linked to your uloggd account.",
        "El Gamertag vinculado a tu cuenta de uloggd.",
      ),
      tri(
        lang,
        "O acesso guardado para sincronizar a Gamertag, que é apagado.",
        "The stored access used to sync the Gamertag, which is deleted.",
        "El acceso guardado para sincronizar el Gamertag, que se borra.",
      ),
    ],
    pitch: (lang) =>
      tri(
        lang,
        "Conecte com a sua conta Microsoft para ligar a sua Gamertag ao uloggd.",
        "Connect with your Microsoft account to link your Gamertag to uloggd.",
        "Conecta con tu cuenta de Microsoft para vincular tu Gamertag a uloggd.",
      ),
  },
];

/**
 * Accounts on other sites that this account has proved it owns.
 *
 * Its own tab rather than fields in the profile form, because these are not
 * things you write about yourself. A handle typed into a text box is a claim;
 * a handle that arrived through the other site's own sign-in is that site
 * confirming it, and the two do not belong side by side where they would look
 * equally trustworthy.
 *
 * Only proved connections live here. YouTube, Instagram and X stay in the
 * profile form: those are links somebody chose to show, and the site does not
 * pretend to have checked them.
 */
export function ConnectionSettings({
  twitchUsername,
  steamId,
  steamUsername,
  xbox = null,
  lang,
}: {
  twitchUsername: string | null;
  steamId: string | null;
  steamUsername: string | null;
  /** The Xbox link: its Gamertag, status and last sync. */
  xbox?: XboxConnection | null;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const router = useRouter();
  const searchParams = useSearchParams();
  const [connected, setConnected] = useState<
    Record<ServiceId, { handle: string; address: string } | null>
  >({
    twitch: twitchUsername
      ? { handle: twitchUsername, address: twitchUsername }
      : null,
    // The name is what people read; the id is what the link needs. Without a
    // Steam API key the name is missing, and the id stands in for it.
    steam: steamId
      ? { handle: steamUsername || steamId, address: steamId }
      : null,
    xbox: xbox ? { handle: xbox.gamertag, address: xbox.gamertag } : null,
  });
  // Xbox has more to say than a handle: whether Microsoft still accepts the
  // grant, and when the Gamertag was last read.
  const [xboxLink, setXboxLink] = useState(xbox);
  const still = useStill();
  const [pending, setPending] = useState<ServiceId | null>(null);
  const [actionNotice, setActionNotice] = useState<Notice | null>(null);
  // The service whose disconnect is being confirmed. Reconnecting is another
  // round trip through that site's sign-in, so one click is not enough.
  const [leaving, setLeaving] = useState<Service | null>(null);

  // The connect flow leaves the site and comes back, so its result arrives in
  // the URL rather than from a promise. Read straight from the parameter
  // instead of copied into state in an effect: it is already derived from the
  // address, and the settings tabs drop the parameter when you leave this tab,
  // which is what keeps a month-old "connected" from reappearing.
  const outcome = SERVICES.map(
    (service) => [service, searchParams.get(service.id)] as const,
  ).find(([, value]) => value);
  const urlNotice = outcome ? noticeFor(outcome[0], outcome[1]!, lang) : null;
  // Whatever happened most recently. Disconnecting after arriving back from a
  // failed connect should not leave the failure on screen.
  const notice = actionNotice ?? urlNotice;

  async function disconnect(service: Service) {
    if (pending) return;
    setLeaving(null);
    setPending(service.id);
    setActionNotice(null);
    const { error } = await settle(
      api.delete<{ data: unknown }>(`/account/connections/${service.id}`),
    );
    if (error)
      setActionNotice({
        tone: "error",
        text: tri(
          lang,
          "Não foi possível desconectar. Tente de novo.",
          "Could not disconnect. Try again.",
          "No se pudo desconectar. Inténtalo de nuevo.",
        ),
      });
    else {
      setConnected((current) => ({ ...current, [service.id]: null }));
      if (service.id === "xbox") setXboxLink(null);
      setActionNotice({
        tone: "ok",
        text: tri(
          lang,
          `Conta ${service.pt.of} ${service.label} desconectada.`,
          `${service.label} account disconnected.`,
          `Cuenta de ${service.label} desconectada.`,
        ),
      });
      router.refresh();
    }
    setPending(null);
  }

  async function syncXbox() {
    if (pending) return;
    setPending("xbox");
    setActionNotice(null);
    const { data, error } = await settle(
      api.post<{
        data: { connection: XboxConnection | null; outcome: XboxSyncOutcome };
      }>("/account/connections/xbox/sync"),
    );
    const outcome = error || !data ? "failed" : data.outcome;
    const link = data?.connection ?? null;
    if (link) {
      setXboxLink(link);
      setConnected((current) => ({
        ...current,
        xbox: { handle: link.gamertag, address: link.gamertag },
      }));
    }
    setActionNotice(syncNotice(outcome, lang));
    setPending(null);
  }

  return (
    <div className="grid min-w-0 gap-3">
      <SettingsCard
        id="connections-title"
        icon={Link2}
        title={t.connections}
        description={tri(
          lang,
          "Contas de outros serviços que você provou ser suas. A conexão passa pelo site do serviço, então o uloggd só mostra o que ele confirmou.",
          "Accounts on other services that you have proved are yours. The connection goes through the service itself, so uloggd only shows what it confirmed.",
          "Cuentas de otros servicios que has probado que son tuyas. La conexión pasa por el sitio del servicio, así que uloggd solo muestra lo que confirmó.",
        )}
      >
        {/* The notice enters only when an action brings it. The one that is
            there from the start (the return from Twitch or Steam, often the
            first tab drawn) was server-rendered at opacity 0 and stayed
            invisible until hydration; the section's own entrance covers it
            when the tab opens later. */}
        <AnimatePresence initial={false}>
          {notice && (
            <motion.p
              key="notice"
              className={settingsNoticeClass({
                tone:
                  notice.tone === "error"
                    ? "danger"
                    : notice.tone === "ok"
                      ? "success"
                      : "neutral",
              })}
              role={notice.tone === "error" ? "alert" : "status"}
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={
                still
                  ? { duration: 0 }
                  : { duration: MOTION_MS.normal / 1000, ease: EASE_OUT }
              }
            >
              {notice.tone === "error" ? (
                <AlertTriangle size={14} aria-hidden />
              ) : notice.tone === "ok" ? (
                <CheckCircle2 size={14} aria-hidden />
              ) : (
                <Info size={14} aria-hidden />
              )}
              {notice.text}
            </motion.p>
          )}
        </AnimatePresence>

        {SERVICES.map((service) => {
          const link = connected[service.id];
          return (
            // No entrance of their own: the panel already rises in as one
            // section, and these were server-rendered at opacity 0, hidden
            // until hydration on the return from a connect flow.
            <article
              key={service.id}
              className={cn(settingsRowClass, "flex-wrap")}
              data-service={service.id}
              data-connected={link ? "true" : "false"}
            >
              <span
                className={cn(
                  "grid size-10 flex-none place-items-center rounded-10 text-white",
                  service.brand,
                )}
                aria-hidden
              >
                <service.Icon size={20} />
              </span>
              <div className="grid min-w-0 flex-[1_1_190px] gap-0.5">
                <strong className="text-13 font-[620] text-fg">
                  {service.label}
                </strong>
                {link ? (
                  <a
                    className="inline-flex w-fit max-w-full min-w-0 items-center gap-1.5 rounded-4 text-11 text-dim no-underline transition-colors duration-(--motion-quick) hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright"
                    href={service.profileUrl(link.address)}
                    target="_blank"
                    rel="noreferrer"
                    data-ui
                  >
                    <span className="truncate">{link.handle}</span>
                    <ExternalLink className="flex-none" size={12} aria-hidden />
                  </a>
                ) : (
                  <small className="text-11 leading-[1.45] text-muted">
                    {service.pitch(lang)}
                  </small>
                )}
                {service.id === "xbox" && link && xboxLink && (
                  <small
                    className={cn(
                      "text-10 leading-[1.45]",
                      xboxLink.status === "reconnect"
                        ? "text-danger"
                        : "text-muted",
                    )}
                    data-xbox-status={xboxLink.status}
                  >
                    {xboxLink.status === "reconnect" ? (
                      tri(
                        lang,
                        "A Microsoft pediu para você entrar de novo antes de sincronizar.",
                        "Microsoft asked you to sign in again before syncing.",
                        "Microsoft pidió que vuelvas a iniciar sesión antes de sincronizar.",
                      )
                    ) : (
                      <>
                        {tri(lang, "Sincronizada ", "Synced ", "Sincronizada ")}
                        <RelativeTime value={xboxLink.synced_at} lang={lang} />
                      </>
                    )}
                  </small>
                )}
              </div>
              {service.id === "xbox" &&
                link &&
                xboxLink &&
                (xboxLink.status === "reconnect" ? (
                  <a
                    className={settingsButtonClass}
                    href={`/api/xbox/connect?lang=${lang}`}
                    data-ui
                  >
                    <RefreshCw size={14} aria-hidden />
                    {tri(lang, "Reconectar", "Reconnect", "Reconectar")}
                  </a>
                ) : (
                  <button
                    type="button"
                    className={settingsButtonClass}
                    data-ui
                    onClick={() => void syncXbox()}
                    disabled={Boolean(pending)}
                  >
                    <RefreshCw
                      className={pending === "xbox" ? "spin" : undefined}
                      size={14}
                      aria-hidden
                    />
                    {tri(lang, "Sincronizar", "Sync", "Sincronizar")}
                  </button>
                ))}
              {link ? (
                <button
                  type="button"
                  className={settingsRemoveButtonClass}
                  data-ui
                  onClick={() => setLeaving(service)}
                  disabled={Boolean(pending)}
                >
                  {pending === service.id ? (
                    <LoaderCircle className="spin" size={14} aria-hidden />
                  ) : (
                    <Unlink size={14} aria-hidden />
                  )}
                  {tri(lang, "Desconectar", "Disconnect", "Desconectar")}
                </button>
              ) : (
                // A link, not a fetch. The flow is a full page trip to the
                // other site and back, and a button that quietly navigates
                // would be a button that lies about what it does. Hovered it
                // lights a white ring inside its edge, on every service. Not
                // a brightness filter: a filter changes the white label with
                // the fill, so lighter took Twitch's violet to 3.6:1 and
                // darker greyed the label to 4.3:1; the ring leaves both.
                <a
                  className={cn(
                    "inline-flex min-h-10 flex-none items-center justify-center gap-1.5 rounded-8 px-3.5 text-11 font-semibold text-white no-underline transition-[box-shadow] duration-(--motion-quick) hover:text-white hover:inset-ring-2 hover:inset-ring-white/55 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
                    service.brand,
                  )}
                  href={`/api/${service.id}/connect?lang=${lang}`}
                  data-ui
                >
                  <service.Icon size={14} />
                  {tri(lang, "Conectar", "Connect", "Conectar")}
                </a>
              )}
            </article>
          );
        })}

        <p className="m-0 text-10 leading-[1.55] text-muted">
          {tri(
            lang,
            "Se você entrou no uloggd com a Twitch, sua conta já aparece conectada aqui. Desconectar não remove o método de login.",
            "If you signed in to uloggd with Twitch, your account already shows as connected here. Disconnecting does not remove the sign-in method.",
            "Si entraste a uloggd con Twitch, tu cuenta ya aparece conectada aquí. Desconectar no elimina el método de inicio de sesión.",
          )}
        </p>
      </SettingsCard>

      <Dialog.Root
        open={leaving !== null}
        onOpenChange={(open) => {
          if (!open) setLeaving(null);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className={dialogBackdropClass()} />
          <Dialog.Content
            className={dialogPopupClass({ size: "sm", tone: "danger" })}
          >
            <span className={dialogMarkClass({ tone: "danger" })} aria-hidden>
              <Unlink size={20} />
            </span>
            <div>
              <Dialog.Title className={dialogTitleClass}>
                {leaving &&
                  tri(
                    lang,
                    `Desconectar ${leaving.pt.the} ${leaving.label}?`,
                    `Disconnect ${leaving.label}?`,
                    `¿Desconectar ${leaving.label}?`,
                  )}
              </Dialog.Title>
              <Dialog.Description className={dialogDescriptionClass}>
                {tri(
                  lang,
                  "Seu perfil deixa de mostrar:",
                  "Your profile stops showing:",
                  "Tu perfil deja de mostrar:",
                )}
              </Dialog.Description>
              {leaving && (
                <ul className="mt-2 mb-0 grid list-disc gap-1 pl-5 text-12 leading-relaxed text-dim">
                  {leaving.powers(lang).map((power) => (
                    <li key={power}>{power}</li>
                  ))}
                </ul>
              )}
              <p className="mt-3 mb-0 text-12 leading-relaxed text-pretty text-muted">
                {leaving &&
                  tri(
                    lang,
                    `Para conectar de novo, você passa outra vez pelo site ${leaving.pt.of} ${leaving.label}. Se você entra no uloggd com essa conta, o login continua funcionando.`,
                    `To connect again, you go through the ${leaving.label} site once more. If you sign in to uloggd with that account, signing in keeps working.`,
                    `Para conectar de nuevo, pasas otra vez por el sitio de ${leaving.label}. Si entras a uloggd con esa cuenta, el inicio de sesión sigue funcionando.`,
                  )}
              </p>
            </div>
            <footer className={dialogFooterClass}>
              <Dialog.Close className={dialogActionClass()} data-ui>
                {t.cancel}
              </Dialog.Close>
              <button
                type="button"
                className={dialogActionClass({ tone: "danger" })}
                data-ui
                onClick={() => leaving && void disconnect(leaving)}
              >
                <Unlink size={15} aria-hidden />
                {tri(lang, "Desconectar", "Disconnect", "Desconectar")}
              </button>
            </footer>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}

/** The message for one round trip, named by what came back in the URL. */
function noticeFor(service: Service, result: string, lang: UiLang): Notice {
  const { label, pt } = service;
  if (result === "connected")
    return {
      tone: "ok",
      text: tri(
        lang,
        `Conta ${pt.of} ${label} conectada.`,
        `${label} account connected.`,
        `Cuenta de ${label} conectada.`,
      ),
    };
  if (result === "cancelled")
    return {
      tone: "info",
      text: tri(
        lang,
        "Conexão cancelada. Nada foi alterado.",
        "Connection cancelled. Nothing changed.",
        "Conexión cancelada. Nada cambió.",
      ),
    };
  if (result === "taken")
    return {
      tone: "error",
      text: tri(
        lang,
        `Essa conta ${pt.of} ${label} já está conectada a outra conta do uloggd.`,
        `That ${label} account is already connected to another uloggd account.`,
        `Esa cuenta de ${label} ya está conectada a otra cuenta de uloggd.`,
      ),
    };
  if (result === "refused")
    return {
      tone: "error",
      text: tri(
        lang,
        `${pt.the === "o" ? "O" : "A"} ${label} recusou o acesso a essa conta. Ela pode não ter perfil Xbox, ser uma conta infantil sem permissão da família ou estar numa região sem Xbox.`,
        `${label} refused access to that account. It may have no Xbox profile, be a child account without family permission, or be in a region without Xbox.`,
        `${label} rechazó el acceso a esa cuenta. Puede no tener perfil de Xbox, ser una cuenta infantil sin permiso familiar o estar en una región sin Xbox.`,
      ),
    };
  if (result === "unavailable")
    return {
      tone: "error",
      text: tri(
        lang,
        `A conexão com ${pt.the} ${label} não está disponível agora.`,
        `The ${label} connection is not available right now.`,
        `La conexión con ${label} no está disponible ahora.`,
      ),
    };
  return {
    tone: "error",
    text: tri(
      lang,
      "Não foi possível conectar. Tente de novo.",
      "Could not connect. Try again.",
      "No se pudo conectar. Inténtalo de nuevo.",
    ),
  };
}

/** What a press of Sincronizar did, in the notice above the rows. */
function syncNotice(outcome: XboxSyncOutcome, lang: UiLang): Notice {
  switch (outcome) {
    case "synced":
      return {
        tone: "ok",
        text: tri(
          lang,
          "Gamertag sincronizada.",
          "Gamertag synced.",
          "Gamertag sincronizado.",
        ),
      };
    case "recent":
      return {
        tone: "info",
        text: tri(
          lang,
          "Já sincronizada há menos de um minuto.",
          "Already synced less than a minute ago.",
          "Ya se sincronizó hace menos de un minuto.",
        ),
      };
    case "reconnect":
      return {
        tone: "error",
        text: tri(
          lang,
          "A Microsoft não aceita mais o acesso guardado. Use Reconectar para entrar de novo.",
          "Microsoft no longer accepts the stored access. Use Reconnect to sign in again.",
          "Microsoft ya no acepta el acceso guardado. Usa Reconectar para iniciar sesión de nuevo.",
        ),
      };
    case "refused":
      return {
        tone: "error",
        text: tri(
          lang,
          "O Xbox recusou o acesso a essa conta agora.",
          "Xbox refused access to that account just now.",
          "Xbox rechazó el acceso a esa cuenta ahora.",
        ),
      };
    case "unavailable":
      return {
        tone: "error",
        text: tri(
          lang,
          "A Microsoft ou o Xbox não responderam. Tente de novo daqui a pouco.",
          "Microsoft or Xbox did not answer. Try again in a moment.",
          "Microsoft o Xbox no respondieron. Inténtalo de nuevo en un momento.",
        ),
      };
    default:
      return {
        tone: "error",
        text: tri(
          lang,
          "Não foi possível sincronizar. Tente de novo.",
          "Could not sync. Try again.",
          "No se pudo sincronizar. Inténtalo de nuevo.",
        ),
      };
  }
}
