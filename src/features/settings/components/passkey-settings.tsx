"use client";

import {
  Check,
  Fingerprint,
  KeyRound,
  LoaderCircle,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { RelativeTime } from "@/components/shared/relative-time";
import { authClient } from "@/integrations/better-auth/client";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { LoadError } from "@/components/ui/load-error";
import { cn } from "@/shared/utils/utils";
import {
  SettingsCard,
  SettingsResult,
  settingsButtonClass,
  settingsDangerButtonClass,
  settingsErrorClass,
  settingsQuietButtonClass,
  settingsRowClass,
} from "./settings-card";
import {
  SettingsListSkeleton,
  cancelsRow,
  settingsIconButtonClass,
  settingsInputClass,
  settingsNoticeClass,
} from "./settings-parts";
import { SignInAgainStep, needsRecentSignIn } from "./presence-proof";
import type { SecurityFact } from "./security-overview";

type Passkey = {
  id: string;
  name: string | null;
  created_at: string;
};

function displayPasskeys(
  items: Array<{
    id: string;
    name?: string | null;
    createdAt?: Date | string | null;
  }>,
): Passkey[] {
  return items.map((item) => ({
    id: item.id,
    name: item.name?.trim() || null,
    created_at: item.createdAt
      ? new Date(item.createdAt).toISOString()
      : new Date(0).toISOString(),
  }));
}

/**
 * A name for a new passkey, from the browser that makes it: "Chrome ·
 * Windows". Registered without one, every row read "Passkey sem nome" and
 * nobody could tell which device a key belonged to before removing it.
 */
export function passkeyName(agent: string) {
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
  const system = /Android/.test(agent)
    ? "Android"
    : /iPhone|iPad|iPod/.test(agent)
      ? "iOS"
      : /Windows/.test(agent)
        ? "Windows"
        : /Mac OS/.test(agent)
          ? "macOS"
          : /Linux/.test(agent)
            ? "Linux"
            : "";
  return [browser, system].filter(Boolean).join(" · ").slice(0, 40) || null;
}

export function PasskeySettings({
  lang,
  onCountChange,
}: {
  lang: UiLang;
  /**
   * How many keys the account has, once known, or "failed" when the card
   * could not read them; for the security summary.
   */
  onCountChange?: (count: SecurityFact<number>) => void;
}) {
  const t = uiText(lang);
  const current = authClient.useSession();
  const [items, setItems] = useState<Passkey[] | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [readError, setReadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // The row asking "remove?" and the row being renamed, at most one each.
  const [arming, setArming] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(
    null,
  );
  // Better Auth refused a new key because the session is too old for an
  // account with no password; the card asks to sign in again.
  const [signInNeeded, setSignInNeeded] = useState(false);
  // Where focus goes once the list has redrawn. Arming a removal, cancelling
  // it and finishing a rename each swap the focused button for another, and
  // without this the keyboard and the screen reader fell back to the top of
  // the page (the same reason data-settings.tsx keeps a `focusNext`). Keys
  // are `${control}:${passkey id}`, or "register" for the button below.
  const controls = useRef<Record<string, HTMLElement | null>>({});
  const registerButton = useRef<HTMLButtonElement>(null);
  const focusNext = useRef<string | null>(null);
  const control = (name: string, id: string) => (node: HTMLElement | null) => {
    controls.current[`${name}:${id}`] = node;
  };

  useEffect(() => {
    const next = focusNext.current;
    if (!next || pending) return;
    focusNext.current = null;
    (next === "register"
      ? registerButton.current
      : controls.current[next]
    )?.focus();
  }, [arming, renaming?.id, items, pending]);

  useEffect(() => {
    let active = true;
    void authClient.passkey
      .listUserPasskeys()
      .then(({ data, error: actionError }) => {
        if (!active) return;
        if (actionError) setReadError(true);
        else {
          setItems(displayPasskeys(data ?? []));
          setReadError(false);
        }
      })
      .catch(() => {
        if (active) setReadError(true);
      });
    return () => {
      active = false;
    };
  }, [lang, attempt]);

  useEffect(() => {
    onCountChange?.(items ? items.length : readError ? "failed" : null);
  }, [items, readError, onCountChange]);

  async function register() {
    if (!("PublicKeyCredential" in window)) {
      setError(
        tri(
          lang,
          "Este dispositivo não oferece suporte a chaves de acesso.",
          "This device does not support passkeys.",
          "Este dispositivo no admite llaves de acceso.",
        ),
      );
      return;
    }
    setPending("register");
    setError(null);
    setResult(null);
    setSignInNeeded(false);
    // The button is disabled while the browser asks for the key, which drops
    // focus; it comes back to it unless the step below takes it.
    focusNext.current = "register";
    try {
      const name = passkeyName(navigator.userAgent) ?? undefined;
      const { error: actionError } = await authClient.passkey.addPasskey({
        name,
      });
      if (needsRecentSignIn(actionError)) {
        focusNext.current = null;
        setSignInNeeded(true);
      } else if (actionError)
        setError(
          "code" in actionError && actionError.code === "PASSKEY_DISABLED"
            ? tri(
                lang,
                "As chaves de acesso ainda não estão habilitadas no projeto.",
                "Passkeys are not enabled for this project yet.",
                "Las llaves de acceso todavía no están habilitadas en el proyecto.",
              )
            : tri(
                lang,
                "Cadastro cancelado ou não concluído.",
                "Registration was cancelled or not completed.",
                "Registro cancelado o no completado.",
              ),
        );
      else {
        const { data } = await authClient.passkey.listUserPasskeys();
        if (data) setItems(displayPasskeys(data));
        setResult(
          tri(
            lang,
            "Chave de acesso cadastrada.",
            "Passkey registered.",
            "Llave de acceso registrada.",
          ),
        );
      }
    } catch {
      setError(
        tri(
          lang,
          "Não foi possível cadastrar. Tente novamente.",
          "Could not register. Try again.",
          "No se pudo registrar. Inténtalo de nuevo.",
        ),
      );
    } finally {
      setPending(null);
    }
  }

  async function remove(id: string) {
    setPending(id);
    setError(null);
    setResult(null);
    // The row goes away: focus moves to the same button on the row that takes
    // its place, or to "Cadastrar" when it was the last key.
    const index = items?.findIndex((item) => item.id === id) ?? -1;
    const neighbour = items?.[index + 1] ?? items?.[index - 1];
    try {
      const { error: actionError } = await authClient.passkey.deletePasskey({
        id,
      });
      if (actionError) throw new Error("Could not delete");
      focusNext.current =
        neighbour && neighbour.id !== id
          ? `remove:${neighbour.id}`
          : "register";
      setItems((list) => list?.filter((item) => item.id !== id) ?? list);
      setArming(null);
      setResult(
        tri(
          lang,
          "Chave de acesso removida.",
          "Passkey removed.",
          "Llave de acceso eliminada.",
        ),
      );
    } catch {
      // Back to the row's own trash button, as a failed clear does in Data.
      focusNext.current = `remove:${id}`;
      setArming(null);
      setError(
        tri(
          lang,
          "Não foi possível remover esta chave de acesso.",
          "Could not remove this passkey.",
          "No se pudo eliminar esta llave de acceso.",
        ),
      );
    } finally {
      setPending(null);
    }
  }

  async function rename(event: React.FormEvent) {
    event.preventDefault();
    if (!renaming || pending) return;
    const name = renaming.name.trim().slice(0, 40);
    if (!name) return;
    setPending(renaming.id);
    setError(null);
    setResult(null);
    try {
      const { error: actionError } = await authClient.passkey.updatePasskey({
        id: renaming.id,
        name,
      });
      if (actionError) throw new Error("Could not rename");
      focusNext.current = `rename:${renaming.id}`;
      setItems(
        (list) =>
          list?.map((item) =>
            item.id === renaming.id ? { ...item, name } : item,
          ) ?? list,
      );
      setRenaming(null);
      setResult(tri(lang, "Nome salvo.", "Name saved.", "Nombre guardado."));
    } catch {
      // The field was disabled while saving; it takes focus again with what
      // was typed still in it.
      focusNext.current = `name:${renaming.id}`;
      setError(
        tri(
          lang,
          "Não foi possível renomear esta chave de acesso.",
          "Could not rename this passkey.",
          "No se pudo renombrar esta llave de acceso.",
        ),
      );
    } finally {
      setPending(null);
    }
  }

  const unnamed = tri(
    lang,
    "Chave sem nome",
    "Unnamed passkey",
    "Llave sin nombre",
  );

  return (
    <SettingsCard
      id="security-passkeys-title"
      icon={Fingerprint}
      title={tri(lang, "Chaves de acesso", "Passkeys", "Llaves de acceso")}
      description={tri(
        lang,
        "Entre com biometria, PIN ou uma chave física, sem digitar senha. A chave privada nunca sai do seu dispositivo.",
        "Sign in with biometrics, a PIN, or a hardware key, without typing a password. Your private key never leaves your device.",
        "Entra con biometría, PIN o una llave física, sin escribir contraseña. La clave privada nunca sale de tu dispositivo.",
      )}
    >
      {current.data?.user.legacyPasskeyReenrollment && (
        <p className={settingsNoticeClass({ tone: "warning" })} role="status">
          {tri(
            lang,
            "Cadastre sua chave de acesso novamente após a atualização de segurança. Enquanto isso, entre com sua senha ou um serviço conectado.",
            "Register your passkey again after the security update. Meanwhile, use your password or a linked provider.",
            "Registra tu llave de acceso de nuevo tras la actualización de seguridad. Mientras tanto, usa tu contraseña o un proveedor conectado.",
          )}
        </p>
      )}
      {items === null ? (
        readError ? (
          <LoadError
            lang={lang}
            what={tri(
              lang,
              "as suas chaves de acesso",
              "your passkeys",
              "tus llaves de acceso",
            )}
            onRetry={() => {
              setReadError(false);
              setAttempt((value) => value + 1);
            }}
          />
        ) : (
          <SettingsListSkeleton lang={lang} />
        )
      ) : items.length ? (
        <ul
          className="m-0 flex list-none flex-col gap-1.5 p-0"
          aria-label={tri(
            lang,
            "Chaves de acesso cadastradas",
            "Registered passkeys",
            "Llaves de acceso registradas",
          )}
        >
          {items.map((item) => {
            const label = item.name ?? unnamed;
            const busy = pending === item.id;
            // The two cancel buttons' answers, also given to Escape from
            // anywhere in the row; focus goes where the button sends it.
            const stopRenaming = () => {
              focusNext.current = `rename:${item.id}`;
              setRenaming(null);
            };
            const keep = () => {
              focusNext.current = `remove:${item.id}`;
              setArming(null);
            };
            return (
              <li key={item.id} className={cn(settingsRowClass, "flex-wrap")}>
                {renaming?.id === item.id ? (
                  <form
                    className="flex min-w-0 flex-1 flex-wrap items-center gap-2"
                    onSubmit={rename}
                    onKeyDown={(event) => {
                      if (!busy && cancelsRow(event)) stopRenaming();
                    }}
                  >
                    <input
                      ref={control("name", item.id)}
                      value={renaming.name}
                      onChange={(event) =>
                        setRenaming({ id: item.id, name: event.target.value })
                      }
                      maxLength={40}
                      autoFocus
                      aria-label={tri(
                        lang,
                        "Nome da chave de acesso",
                        "Passkey name",
                        "Nombre de la llave de acceso",
                      )}
                      className={cn(settingsInputClass, "min-w-40 flex-1")}
                      disabled={busy}
                    />
                    <button
                      type="submit"
                      className={settingsButtonClass}
                      disabled={busy || !renaming.name.trim()}
                      data-ui
                    >
                      {busy ? (
                        <LoaderCircle className="spin" size={14} aria-hidden />
                      ) : (
                        <Check size={14} aria-hidden />
                      )}
                      {t.save}
                    </button>
                    <button
                      type="button"
                      className={settingsQuietButtonClass}
                      onClick={stopRenaming}
                      disabled={busy}
                      data-ui
                    >
                      {t.cancel}
                    </button>
                  </form>
                ) : (
                  <>
                    <span className="flex min-w-0 flex-1 items-center gap-3">
                      <KeyRound
                        size={17}
                        aria-hidden
                        className="flex-none text-brand-bright"
                      />
                      <span className="grid min-w-0 gap-0.5">
                        <strong className="truncate text-12 font-[620] text-fg">
                          {label}
                        </strong>
                        <small className="text-11 text-muted">
                          {tri(lang, "Criada", "Created", "Creada")}{" "}
                          <RelativeTime value={item.created_at} lang={lang} />
                        </small>
                      </span>
                    </span>
                    {arming === item.id ? (
                      // Asked once, in the row: a key went with a single tap
                      // on a small icon before, with nothing to undo it.
                      <span
                        className="flex flex-none items-center gap-1.5"
                        onKeyDown={(event) => {
                          if (!busy && cancelsRow(event)) keep();
                        }}
                      >
                        <span className="text-11 text-dim">
                          {tri(lang, "Remover?", "Remove?", "¿Eliminar?")}
                        </span>
                        <button
                          type="button"
                          className={settingsDangerButtonClass}
                          onClick={() => void remove(item.id)}
                          disabled={busy}
                          data-ui
                        >
                          {busy && (
                            <LoaderCircle
                              className="spin"
                              size={14}
                              aria-hidden
                            />
                          )}
                          {tri(
                            lang,
                            "Confirmar remoção",
                            "Confirm removal",
                            "Confirmar eliminación",
                          )}
                        </button>
                        {/* Focus lands here after arming, the safe answer,
                            as in Data; its name says what it keeps. */}
                        <button
                          type="button"
                          ref={control("keep", item.id)}
                          className={settingsIconButtonClass()}
                          onClick={keep}
                          disabled={busy}
                          aria-label={tri(
                            lang,
                            `Cancelar a remoção de ${label}`,
                            `Cancel removing ${label}`,
                            `Cancelar la eliminación de ${label}`,
                          )}
                          data-ui
                        >
                          <X size={15} aria-hidden />
                        </button>
                      </span>
                    ) : (
                      <span className="flex flex-none items-center gap-0.5">
                        <button
                          type="button"
                          ref={control("rename", item.id)}
                          className={settingsIconButtonClass()}
                          onClick={() => {
                            setArming(null);
                            setRenaming({ id: item.id, name: item.name ?? "" });
                          }}
                          disabled={Boolean(pending)}
                          aria-label={tri(
                            lang,
                            `Renomear ${label}`,
                            `Rename ${label}`,
                            `Renombrar ${label}`,
                          )}
                          data-ui
                        >
                          <Pencil size={14} aria-hidden />
                        </button>
                        <button
                          type="button"
                          ref={control("remove", item.id)}
                          className={settingsIconButtonClass({
                            tone: "danger",
                          })}
                          onClick={() => {
                            focusNext.current = `keep:${item.id}`;
                            setRenaming(null);
                            setArming(item.id);
                          }}
                          disabled={Boolean(pending)}
                          aria-label={tri(
                            lang,
                            `Remover ${label}`,
                            `Remove ${label}`,
                            `Eliminar ${label}`,
                          )}
                          data-ui
                        >
                          <Trash2 size={15} aria-hidden />
                        </button>
                      </span>
                    )}
                  </>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="m-0 rounded-9 border border-edge bg-inset px-3.5 py-3 text-11 text-muted">
          {tri(
            lang,
            "Nenhuma chave de acesso cadastrada nesta conta.",
            "No passkeys registered for this account.",
            "Ninguna llave de acceso registrada en esta cuenta.",
          )}
        </p>
      )}
      {error && (
        <p className={settingsErrorClass} role="alert">
          {error}
        </p>
      )}
      {signInNeeded && (
        <SignInAgainStep lang={lang} tab="security" align="start" focus />
      )}
      <SettingsResult>{result}</SettingsResult>
      <div>
        <button
          ref={registerButton}
          className={settingsButtonClass}
          type="button"
          onClick={register}
          disabled={Boolean(pending) || (items === null && !readError)}
          data-ui
        >
          {pending === "register" ? (
            <LoaderCircle className="spin" size={15} aria-hidden />
          ) : (
            <Plus size={15} aria-hidden />
          )}
          {tri(
            lang,
            "Cadastrar chave de acesso",
            "Register passkey",
            "Registrar llave de acceso",
          )}
        </button>
      </div>
    </SettingsCard>
  );
}
