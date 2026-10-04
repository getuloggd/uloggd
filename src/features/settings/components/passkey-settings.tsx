"use client";

import {
  KeyRound,
  LoaderCircle,
  Plus,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useEffect, useState } from "react";
import { RelativeTime } from "@/components/shared/relative-time";
import { authClient } from "@/integrations/better-auth/client";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { LoadError } from "@/components/ui/load-error";

type Passkey = {
  id: string;
  friendly_name?: string;
  created_at: string;
  last_used_at?: string;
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
    friendly_name: item.name ?? undefined,
    created_at: item.createdAt
      ? new Date(item.createdAt).toISOString()
      : new Date(0).toISOString(),
  }));
}

export function PasskeySettings({ lang }: { lang: UiLang }) {
  const current = authClient.useSession();
  const [items, setItems] = useState<Passkey[]>([]);
  const [pending, setPending] = useState<string | null>("load");
  const [error, setError] = useState<string | null>(null);
  const [readError, setReadError] = useState(false);

  async function load() {
    try {
      const { data, error: actionError } =
        await authClient.passkey.listUserPasskeys();
      if (actionError) {
        if ([401, 403, 404].includes(actionError.status ?? 0)) setItems([]);
        setReadError(true);
      } else {
        setItems(displayPasskeys(data ?? []));
        setReadError(false);
      }
      setPending(null);
    } catch {
      setReadError(true);
      setPending(null);
    }
  }
  useEffect(() => {
    void authClient.passkey
      .listUserPasskeys()
      .then(({ data, error: actionError }) => {
        if (actionError) setReadError(true);
        else {
          setItems(displayPasskeys(data ?? []));
          setReadError(false);
        }
        setPending(null);
      })
      .catch(() => {
        setReadError(true);
        setPending(null);
      });
  }, [lang]);

  async function register() {
    if (!("PublicKeyCredential" in window)) {
      setError(
        tri(
          lang,
          "Este dispositivo não oferece suporte a passkeys.",
          "This device does not support passkeys.",
          "Este dispositivo no admite passkeys.",
        ),
      );
      return;
    }
    setPending("register");
    setError(null);
    try {
      const { error: actionError } = await authClient.passkey.addPasskey();
      if (actionError)
        setError(
          "code" in actionError && actionError.code === "PASSKEY_DISABLED"
            ? tri(
                lang,
                "Passkeys ainda não estão habilitadas no projeto.",
                "Passkeys are not enabled for this project yet.",
                "Las passkeys todavía no están habilitadas en el proyecto.",
              )
            : tri(
                lang,
                "Cadastro cancelado ou não concluído.",
                "Registration was cancelled or not completed.",
                "Registro cancelado o no completado.",
              ),
        );
      else await load();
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
    try {
      const { error: actionError } = await authClient.passkey.deletePasskey({
        id,
      });
      if (actionError)
        setError(
          tri(
            lang,
            "Não foi possível remover esta passkey.",
            "Could not remove this passkey.",
            "No se pudo quitar esta passkey.",
          ),
        );
      else setItems((current) => current.filter((item) => item.id !== id));
    } catch {
      setError(
        tri(
          lang,
          "Não foi possível remover esta passkey.",
          "Could not remove this passkey.",
          "No se pudo quitar esta passkey.",
        ),
      );
    } finally {
      setPending(null);
    }
  }

  return (
    <section className="settings-security-card">
      <header>
        <span>
          <ShieldCheck size={20} />
        </span>
        <div>
          <h2>Passkeys</h2>
          <p>
            {tri(
              lang,
              "Entre com biometria, PIN ou uma chave física. A chave privada nunca sai do seu dispositivo.",
              "Sign in with biometrics, a PIN, or a hardware key. Your private key never leaves your device.",
              "Entra con biometría, PIN o una llave física. La clave privada nunca sale de tu dispositivo.",
            )}
          </p>
        </div>
      </header>
      {current.data?.user.legacyPasskeyReenrollment && (
        <p className="settings-security-status" role="status">
          {tri(
            lang,
            "Cadastre sua passkey novamente após a atualização de segurança. Entre com sua senha ou um serviço conectado enquanto isso.",
            "Register your passkey again after the security update. Use your password or a linked provider meanwhile.",
            "Registra tu passkey de nuevo tras la actualización de seguridad. Usa tu contraseña o un proveedor conectado mientras tanto.",
          )}
        </p>
      )}
      {pending === "load" ? (
        <div className="settings-passkey-loading">
          <LoaderCircle className="spin" size={18} />
        </div>
      ) : items.length ? (
        <div className="settings-passkey-list">
          {items.map((item) => (
            <article key={item.id}>
              <span>
                <KeyRound size={17} />
              </span>
              <div>
                <strong>
                  {item.friendly_name ||
                    tri(
                      lang,
                      "Passkey sem nome",
                      "Unnamed passkey",
                      "Passkey sin nombre",
                    )}
                </strong>
                <small>
                  {tri(lang, "Criada em", "Created", "Creada el")}{" "}
                  <RelativeTime value={item.created_at} lang={lang} />
                </small>
              </div>
              <button
                type="button"
                onClick={() => remove(item.id)}
                disabled={Boolean(pending)}
                aria-label={tri(
                  lang,
                  "Remover passkey",
                  "Remove passkey",
                  "Quitar passkey",
                )}
              >
                {pending === item.id ? (
                  <LoaderCircle className="spin" size={15} />
                ) : (
                  <Trash2 size={15} />
                )}
              </button>
            </article>
          ))}
        </div>
      ) : readError ? null : (
        <p className="settings-passkey-empty">
          {tri(
            lang,
            "Nenhuma passkey cadastrada nesta conta.",
            "No passkeys registered for this account.",
            "Ninguna passkey registrada en esta cuenta.",
          )}
        </p>
      )}
      {readError && (
        <LoadError
          lang={lang}
          what={tri(lang, "as suas passkeys", "your passkeys", "tus passkeys")}
          onRetry={() => void load()}
        />
      )}
      {error && (
        <p className="settings-security-error" role="alert">
          {error}
        </p>
      )}
      <button
        className="settings-passkey-add"
        type="button"
        onClick={register}
        disabled={Boolean(pending)}
      >
        {pending === "register" ? (
          <LoaderCircle className="spin" size={15} />
        ) : (
          <Plus size={15} />
        )}
        {tri(
          lang,
          "Cadastrar passkey",
          "Register passkey",
          "Registrar passkey",
        )}
      </button>
    </section>
  );
}
