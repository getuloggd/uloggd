"use client";

import { useState } from "react";
import {
  CalendarDays,
  CalendarFold,
  CalendarRange,
  Check,
  ChevronDown,
  Copy,
  Infinity as Forever,
  KeyRound,
  LoaderCircle,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { selectTriggerClass } from "@/components/ui/field";
import * as Select from "@/components/ui/select";
import { RelativeTime } from "@/components/shared/relative-time";
import { api } from "@/shared/api/api-client";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import type { DeveloperAppKey } from "@/features/developers/app-types";
import { usePortalData } from "./portal-data";
import {
  formError,
  portalCard,
  portalDanger,
  portalInput,
  portalLabel,
  portalPrimary,
} from "./portal-ui";

const LIFETIMES = [30, 90, 365, 0] as const;

/** The mark of each lifetime: a month, a season, a year, for good. */
const LIFETIME_ICONS: Record<(typeof LIFETIMES)[number], LucideIcon> = {
  30: CalendarDays,
  90: CalendarRange,
  365: CalendarFold,
  0: Forever,
};

/**
 * An app's keys: making one (its token shown once, here, and never again),
 * the ones it has, and revoking them.
 */
export function AppKeysPanel({
  lang,
  appId,
  keys,
  hasScopes,
}: {
  lang: UiLang;
  appId: string;
  keys: DeveloperAppKey[];
  hasScopes: boolean;
}) {
  const t = (pt: string, en: string, es: string) => tri(lang, pt, en, es);
  const { loadApp, reloadApps } = usePortalData();
  const [name, setName] = useState("");
  const [lifetime, setLifetime] = useState<number>(90);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const lifetimeLabel = (days: number) =>
    days === 0
      ? t("Nunca", "Never", "Nunca")
      : days === 365
        ? t("1 ano", "1 year", "1 año")
        : t(`${days} dias`, `${days} days`, `${days} días`);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim() || pending) return;
    setPending("create");
    setError(null);
    try {
      const { data } = await api.post<{ data: { token: string } }>(
        `/account/apps/${appId}/keys`,
        { name: name.trim(), expires_in_days: lifetime || null },
      );
      setToken(data.token);
      setCopied(false);
      setName("");
      await Promise.all([loadApp(appId, true), reloadApps()]);
    } catch {
      setError(
        t(
          "Não deu para criar a chave. Uma conta tem no máximo 20 chaves ativas.",
          "The key could not be made. An account holds at most 20 active keys.",
          "No se pudo crear la llave. Una cuenta tiene como máximo 20 llaves activas.",
        ),
      );
    } finally {
      setPending(null);
    }
  }

  async function revoke(id: string) {
    setPending(id);
    setError(null);
    try {
      await api.delete(`/account/keys/${id}`);
      await Promise.all([loadApp(appId, true), reloadApps()]);
    } catch {
      setError(
        t(
          "Não deu para revogar a chave.",
          "The key could not be revoked.",
          "No se pudo revocar la llave.",
        ),
      );
    } finally {
      setPending(null);
    }
  }

  const status = (key: DeveloperAppKey) =>
    key.revoked_at
      ? { label: t("Revogada", "Revoked", "Revocada"), tone: "text-muted" }
      : key.expires_at && new Date(key.expires_at) < new Date()
        ? { label: t("Expirada", "Expired", "Expirada"), tone: "text-warning" }
        : { label: t("Ativa", "Active", "Activa"), tone: "text-success" };

  return (
    <div className="flex flex-col gap-6">
      {token && (
        <section
          className="flex flex-col gap-3 rounded-16 border border-warning/40 bg-warning/10 p-5"
          aria-live="polite"
        >
          <h2 className="flex items-center gap-2 text-15 font-semibold text-fg">
            <TriangleAlert size={17} className="text-warning" aria-hidden />
            {t(
              "Copie a chave agora",
              "Copy the key now",
              "Copia la llave ahora",
            )}
          </h2>
          <p className="text-13 leading-relaxed text-dim">
            {t(
              "Ela não aparece de novo: só um hash dela é guardado. Se perder, crie outra.",
              "It will not be shown again: only a hash of it is kept. If you lose it, make another.",
              "No volverá a aparecer: solo se guarda un hash. Si la pierdes, crea otra.",
            )}
          </p>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-10 border border-line bg-inset px-3.5 py-2.5 font-mono text-12 text-fg">
              {token}
            </code>
            <button
              type="button"
              className={cn(portalPrimary, "flex-none")}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(token);
                  setCopied(true);
                } catch {}
              }}
              data-ui
            >
              {copied ? (
                <Check size={15} aria-hidden />
              ) : (
                <Copy size={15} aria-hidden />
              )}
              {copied
                ? t("Copiada", "Copied", "Copiada")
                : t("Copiar", "Copy", "Copiar")}
            </button>
          </div>
        </section>
      )}

      <form
        className={cn(portalCard, "flex flex-col gap-5 p-5 sm:p-6")}
        onSubmit={create}
      >
        <div className="flex flex-col gap-1.5">
          <h2 className="text-17 font-semibold text-fg">
            {t("Nova chave", "New key", "Nueva llave")}
          </h2>
          <p className="text-13 leading-relaxed text-dim">
            {hasScopes
              ? t(
                  "Ela terá as permissões do aplicativo. Prefira uma expiração a nunca.",
                  "It will hold the app's permissions. Prefer an expiry to never.",
                  "Tendrá los permisos de la aplicación. Prefiere una expiración a nunca.",
                )
              : t(
                  "O aplicativo ainda não tem permissões: a chave só vai responder /api/v1/me. Escolha as permissões primeiro.",
                  "The app has no permissions yet: the key will only answer /api/v1/me. Choose the permissions first.",
                  "La aplicación aún no tiene permisos: la llave solo responderá /api/v1/me. Elige los permisos primero.",
                )}
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_200px]">
          <label className={portalLabel}>
            {t("Nome", "Name", "Nombre")}
            <input
              className={cn(portalInput, "h-11")}
              value={name}
              maxLength={60}
              onChange={(event) => setName(event.target.value)}
              placeholder={t(
                "Servidor de produção",
                "Production server",
                "Servidor de producción",
              )}
            />
          </label>
          <div className={portalLabel}>
            <span id="key-lifetime">
              {t("Expira em", "Expires in", "Expira en")}
            </span>
            {/* A select, the list every select draws, on the portal
                fields' 44px. */}
            <Select.Root
              value={String(lifetime)}
              onValueChange={(next) => setLifetime(Number(next))}
            >
              <Select.Trigger
                aria-labelledby="key-lifetime"
                className={selectTriggerClass({
                  size: "lg",
                  className: "w-full",
                })}
                data-ui
              >
                <Select.ValueIcon />
                <Select.Value />
                <Select.Icon>
                  <ChevronDown size={15} aria-hidden />
                </Select.Icon>
              </Select.Trigger>
              <Select.Portal>
                <Select.Content align="start">
                  <Select.Viewport>
                    {LIFETIMES.map((days) => {
                      const Mark = LIFETIME_ICONS[days];
                      return (
                        <Select.Option
                          key={days}
                          value={String(days)}
                          label={lifetimeLabel(days)}
                          icon={<Mark size={14} aria-hidden />}
                        />
                      );
                    })}
                  </Select.Viewport>
                </Select.Content>
              </Select.Portal>
            </Select.Root>
          </div>
        </div>
        {error && (
          <p className={formError} role="alert">
            {error}
          </p>
        )}
        <div className="flex justify-end border-t border-line pt-5">
          <button
            type="submit"
            className={portalPrimary}
            disabled={!name.trim() || pending === "create"}
            data-ui
          >
            {pending === "create" ? (
              <LoaderCircle className="spin" size={16} />
            ) : (
              <KeyRound size={16} aria-hidden />
            )}
            {t("Criar chave", "Create key", "Crear llave")}
          </button>
        </div>
      </form>

      <section className="flex flex-col gap-3" aria-labelledby="app-keys">
        <h2 id="app-keys" className="text-17 font-semibold text-fg">
          {t(
            "Chaves do aplicativo",
            "The app's keys",
            "Llaves de la aplicación",
          )}
        </h2>
        {keys.length === 0 ? (
          <p className="rounded-12 border border-dashed border-line-strong px-4 py-6 text-center text-13 text-muted">
            {t("Nenhuma chave ainda.", "No keys yet.", "Aún no hay llaves.")}
          </p>
        ) : (
          <ul className={cn(portalCard, "divide-y divide-line")}>
            {keys.map((key) => {
              const state = status(key);
              return (
                <li
                  key={key.id}
                  className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center"
                >
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-14 font-semibold text-fg">
                        {key.name}
                      </span>
                      <span className={cn("text-11 font-semibold", state.tone)}>
                        {state.label}
                      </span>
                    </span>
                    <code className="text-12 text-muted">
                      ulg_live_{key.prefix}…
                    </code>
                    <span className="text-12 text-muted">
                      {t("Criada ", "Created ", "Creada ")}
                      <RelativeTime value={key.created_at} lang={lang} />
                      {" · "}
                      {key.last_used_at ? (
                        <>
                          {t("usada ", "used ", "usada ")}
                          <RelativeTime value={key.last_used_at} lang={lang} />
                        </>
                      ) : (
                        t("nunca usada", "never used", "nunca usada")
                      )}
                      {key.expires_at && !key.revoked_at && (
                        <>
                          {" · "}
                          {t("expira ", "expires ", "expira ")}
                          <RelativeTime value={key.expires_at} lang={lang} />
                        </>
                      )}
                    </span>
                  </div>
                  {!key.revoked_at && (
                    <button
                      type="button"
                      className={cn(portalDanger, "min-h-9 flex-none px-3")}
                      disabled={pending === key.id}
                      onClick={() => revoke(key.id)}
                      data-ui
                    >
                      {pending === key.id && (
                        <LoaderCircle className="spin" size={15} />
                      )}
                      {t("Revogar", "Revoke", "Revocar")}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
