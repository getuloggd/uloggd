"use client";

import {
  ApiError,
  api,
  settle,
  isAccountChanged,
  isReadAccessFailure,
} from "@/shared/api/api-client";
import { LoadError } from "@/components/ui/load-error";
import { statusPillClass } from "@/components/ui/status-pill";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { BellRing, LoaderCircle, RotateCcw, Trash2 } from "lucide-react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import {
  SettingsCard,
  settingsButtonClass,
  settingsErrorClass,
  settingsRowClass,
} from "./settings-card";
import { settingsIconButtonClass, settingsNoticeClass } from "./settings-parts";

/**
 * Turns push notifications on for this device, and lists the others.
 *
 * Permission is only ever requested from a click. Browsers penalise a site that
 * asks on load, and more to the point someone who has not asked for
 * notifications should not be interrupted by a prompt for them.
 *
 * Everything here degrades to nothing: a browser without push support, or a
 * deployment without VAPID keys, renders an explanation instead of a control
 * that cannot work.
 */
type Device = {
  id: string;
  endpoint: string;
  device_label: string | null;
  created_at: string;
};

/** The VAPID key travels as base64url and the subscribe call wants bytes. */
function urlBase64ToUint8Array(base64: string) {
  const padded = base64.padEnd(
    base64.length + ((4 - (base64.length % 4)) % 4),
    "=",
  );
  const normalized = padded.replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(normalized);
  return Uint8Array.from([...raw].map((char) => char.charCodeAt(0)));
}

/** Something recognisable in a device list, without fingerprinting. */
function deviceLabel() {
  const agent = navigator.userAgent;
  const platform = /Android/i.test(agent)
    ? "Android"
    : /iPhone|iPad|iPod/i.test(agent)
      ? "iOS"
      : /Windows/i.test(agent)
        ? "Windows"
        : /Mac/i.test(agent)
          ? "Mac"
          : /Linux/i.test(agent)
            ? "Linux"
            : "";
  const browser = /Edg\//.test(agent)
    ? "Edge"
    : /OPR\//.test(agent)
      ? "Opera"
      : /Firefox\//.test(agent)
        ? "Firefox"
        : /Chrome\//.test(agent)
          ? "Chrome"
          : /Safari\//.test(agent)
            ? "Safari"
            : "";
  return [platform, browser].filter(Boolean).join(" · ").slice(0, 40) || null;
}

/**
 * The service worker that receives pushes, or null when there is none.
 *
 * `navigator.serviceWorker.ready` never settles when nothing registers one (a
 * development build, a registration that failed quietly), and the card used
 * to wait on it forever: no devices listed, and the enable button spinning
 * after permission was granted. A registration that is still installing gets
 * a few seconds to become active.
 */
export async function pushWorker(timeoutMs = 6000) {
  const existing = await navigator.serviceWorker.getRegistration();
  if (existing?.active) return existing;
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((resolve) =>
      window.setTimeout(() => resolve(null), timeoutMs),
    ),
  ]);
}

/**
 * Whether this device is on, by the server's list rather than the browser's
 * word. A browser keeps its subscription after a sign-out, so on a shared
 * browser, or after the server dropped the row, "subscribed here" hid the
 * enable button from an account that was not subscribed at all.
 */
export function enabledHere(
  devices: { endpoint: string }[],
  endpoint: string | null,
) {
  return (
    Boolean(endpoint) && devices.some((device) => device.endpoint === endpoint)
  );
}

export function PushSettings({
  lang,
  vapidPublicKey,
}: {
  lang: UiLang;
  vapidPublicKey: string;
}) {
  // Read as an external store rather than resolved in an effect: it is a
  // browser capability, it never changes during a session, and the server
  // snapshot is deliberately null so the card renders nothing until the client
  // knows the answer, instead of rendering the wrong answer and correcting it.
  const supported = useSyncExternalStore(
    () => () => {},
    () =>
      "serviceWorker" in navigator &&
      "PushManager" in window &&
      Boolean(vapidPublicKey),
    () => null,
  );
  const [devices, setDevices] = useState<Device[]>([]);
  const [thisEndpoint, setThisEndpoint] = useState<string | null>(null);
  const [worker, setWorker] = useState<"checking" | "ready" | "missing">(
    "checking",
  );
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [readError, setReadError] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await settle(
      api.get<{ data: Device[] }>("/notifications/devices"),
    );
    if (error) {
      if (isReadAccessFailure(error)) setDevices([]);
      setReadError(true);
    } else {
      setDevices(data ?? []);
      setReadError(false);
    }
  }, []);

  useEffect(() => {
    if (!supported) return;
    let cancelled = false;
    void (async () => {
      const registration = await pushWorker();
      if (cancelled) return;
      if (!registration) {
        setWorker("missing");
        return;
      }
      setWorker("ready");
      const existing = await registration.pushManager.getSubscription();
      if (cancelled) return;
      setThisEndpoint(existing?.endpoint ?? null);
      await load();
    })().catch(() => {
      if (!cancelled) setReadError(true);
    });
    return () => {
      cancelled = true;
    };
  }, [load, supported, attempt]);

  async function enable() {
    setPending("enable");
    setError(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setError(
          tri(
            lang,
            "As notificações estão bloqueadas para este site. Libere nas configurações do navegador.",
            "Notifications are blocked for this site. Allow them in your browser settings.",
            "Las notificaciones están bloqueadas para este sitio. Permítelas en tu navegador.",
          ),
        );
        return;
      }
      const registration = await pushWorker();
      if (!registration) {
        setWorker("missing");
        return;
      }
      // A subscription this browser already holds is sent again rather than
      // replaced: it is the one the server lost, or another account's on a
      // shared browser, and either way this account needs it on its list.
      const subscription =
        (await registration.pushManager.getSubscription()) ??
        (await registration.pushManager.subscribe({
          // Required by every browser that implements push: a subscription
          // that could deliver silently is not allowed.
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
        }));
      const raw = subscription.toJSON();
      await api.post<{ data: unknown }>("/notifications/devices", {
        endpoint: subscription.endpoint,
        p256dh: raw.keys?.p256dh ?? "",
        auth: raw.keys?.auth ?? "",
        device_label: deviceLabel(),
      });
      setThisEndpoint(subscription.endpoint);
      await load();
    } catch (failure) {
      setError(
        // A browser's subscription belongs to one account: the one that
        // turned notifications on here keeps receiving them, and another
        // account in the same browser is refused (409).
        failure instanceof ApiError &&
          failure.status === 409 &&
          !isAccountChanged(failure)
          ? tri(
              lang,
              "Outra conta neste navegador recebe as notificações aqui. Para recebê-las nesta, desative-as naquela conta ou saia dela.",
              "Another account in this browser receives notifications here. To get them in this one, turn them off in that account or sign out of it.",
              "Otra cuenta en este navegador recibe las notificaciones aquí. Para recibirlas en esta, desactívalas en esa cuenta o cierra sesión en ella.",
            )
          : tri(
              lang,
              "Não foi possível ativar as notificações agora.",
              "Could not turn notifications on right now.",
              "No se pudieron activar las notificaciones ahora.",
            ),
      );
    } finally {
      setPending(null);
    }
  }

  async function remove(device: Device) {
    setPending(device.id);
    setError(null);
    try {
      await api.delete<{ data: unknown }>(
        `/notifications/devices/${device.id}`,
      );
      // Only unsubscribe the browser when removing the device being used, since
      // the others belong to browsers this code cannot reach.
      if (device.endpoint === thisEndpoint) {
        const registration = await pushWorker();
        const subscription = await registration?.pushManager.getSubscription();
        await subscription?.unsubscribe();
        setThisEndpoint(null);
      }
      await load();
    } catch {
      setError(
        tri(
          lang,
          "Não foi possível remover este aparelho.",
          "Could not remove this device.",
          "No se pudo eliminar este dispositivo.",
        ),
      );
    } finally {
      setPending(null);
    }
  }

  // Nothing at all while support is still being determined, so the card does
  // not appear and then contradict itself a frame later.
  if (supported === null) return null;

  const on = enabledHere(devices, thisEndpoint);

  return (
    <SettingsCard
      id="push-title"
      icon={BellRing}
      title={tri(
        lang,
        "Notificações push",
        "Push notifications",
        "Notificaciones push",
      )}
      description={
        supported
          ? tri(
              lang,
              "Receba um aviso quando alguém curtir, comentar ou seguir você, mesmo com o uloggd fechado. Vale por aparelho; os tipos de aviso são escolhidos no sino de notificações, em Preferências.",
              "Get a heads-up when someone likes, comments or follows you, even with uloggd closed. Per device; which kinds arrive is chosen in the notification bell, under Preferences.",
              "Recibe un aviso cuando alguien te dé me gusta, comente o te siga, incluso con uloggd cerrado. Por dispositivo; los tipos de aviso se eligen en la campana de notificaciones, en Preferencias.",
            )
          : tri(
              lang,
              "Este navegador não oferece notificações push. No iPhone, é preciso instalar o uloggd na tela de início primeiro.",
              "This browser does not support push notifications. On iPhone, uloggd has to be installed to the home screen first.",
              "Este navegador no admite notificaciones push. En iPhone, hay que instalar uloggd en la pantalla de inicio primero.",
            )
      }
    >
      {supported &&
        (worker === "missing" ? (
          <div className={settingsNoticeClass({ tone: "warning" })}>
            <span className="min-w-0 flex-1">
              {tri(
                lang,
                "O uloggd ainda não está pronto para receber avisos neste navegador. Recarregue a página e tente de novo.",
                "uloggd is not ready to receive notices in this browser yet. Reload the page and try again.",
                "uloggd todavía no está listo para recibir avisos en este navegador. Recarga la página e inténtalo de nuevo.",
              )}
            </span>
            <button
              type="button"
              onClick={() => {
                setWorker("checking");
                setAttempt((value) => value + 1);
              }}
              className={settingsButtonClass}
              data-ui
            >
              <RotateCcw size={14} aria-hidden />
              {tri(lang, "Tentar de novo", "Try again", "Intentar de nuevo")}
            </button>
          </div>
        ) : (
          <>
            {!on && (
              <div>
                <button
                  type="button"
                  className={settingsButtonClass}
                  onClick={enable}
                  disabled={pending !== null || worker === "checking"}
                  data-ui
                >
                  {pending === "enable" ? (
                    <LoaderCircle className="spin" size={15} aria-hidden />
                  ) : (
                    <BellRing size={15} aria-hidden />
                  )}
                  {tri(
                    lang,
                    "Ativar neste aparelho",
                    "Turn on for this device",
                    "Activar en este dispositivo",
                  )}
                </button>
              </div>
            )}

            {readError && (
              <LoadError
                lang={lang}
                onRetry={() => void load()}
                what={tri(
                  lang,
                  "os dispositivos",
                  "the devices",
                  "los dispositivos",
                )}
              />
            )}
            {devices.length > 0 && (
              <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                {devices.map((device) => {
                  const label =
                    device.device_label ||
                    tri(lang, "Aparelho", "Device", "Dispositivo");
                  return (
                    <li key={device.id} className={settingsRowClass}>
                      <span className="flex min-w-0 items-center gap-2">
                        <strong className="truncate text-12 font-[620] text-fg">
                          {label}
                        </strong>
                        {device.endpoint === thisEndpoint && (
                          <span className={statusPillClass({ tone: "brand" })}>
                            {tri(
                              lang,
                              "este aparelho",
                              "this device",
                              "este dispositivo",
                            )}
                          </span>
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={() => void remove(device)}
                        disabled={pending !== null}
                        aria-label={tri(
                          lang,
                          `Remover ${label}`,
                          `Remove ${label}`,
                          `Eliminar ${label}`,
                        )}
                        className={settingsIconButtonClass({ tone: "danger" })}
                        data-ui
                      >
                        {pending === device.id ? (
                          <LoaderCircle
                            className="spin"
                            size={14}
                            aria-hidden
                          />
                        ) : (
                          <Trash2 size={14} aria-hidden />
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            {error && (
              <p className={settingsErrorClass} role="alert">
                {error}
              </p>
            )}
          </>
        ))}
    </SettingsCard>
  );
}
