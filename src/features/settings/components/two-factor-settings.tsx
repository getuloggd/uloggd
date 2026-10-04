"use client";

/* eslint-disable @next/next/no-img-element */

import * as Dialog from "@/components/ui/dialog";
import {
  Check,
  Clipboard,
  KeyRound,
  LoaderCircle,
  Plus,
  ShieldCheck,
  Smartphone,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { authClient } from "@/integrations/better-auth/client";
import { toDataURL } from "qrcode";
import "@/features/auth/styles/mfa.css";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";

type TotpFactor = {
  id: string;
  friendly_name?: string;
  status: "verified" | "unverified";
};

type Enrollment = {
  id: string;
  qr: string;
  secret: string;
  backupCodes: string[];
};

export function TwoFactorSettings({
  lang,
  hasPassword,
}: {
  lang: UiLang;
  hasPassword: boolean;
}) {
  const t = uiText(lang);
  const [factors, setFactors] = useState<TotpFactor[]>([]);
  const [pending, setPending] = useState<string | null>("load");
  const [error, setError] = useState<string | null>(null);
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [password, setPassword] = useState("");
  const [savedBackupCodes, setSavedBackupCodes] = useState(false);
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);
  const [removeFactor, setRemoveFactor] = useState<TotpFactor | null>(null);
  const [removeCode, setRemoveCode] = useState("");
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [recoverySaved, setRecoverySaved] = useState(false);

  async function regenerateRecovery(event: React.FormEvent) {
    event.preventDefault();
    if (pending || removeCode.length !== 6 || (hasPassword && !password))
      return;
    setPending("recovery");
    setError(null);
    try {
      const verification = await authClient.twoFactor.verifyTotp({
        code: removeCode,
      });
      if (verification.error) throw new Error("Invalid verification");
      const result = await authClient.twoFactor.generateBackupCodes({
        password: password || undefined,
      });
      if (result.error || !result.data)
        throw new Error("Recovery generation failed");
      setRecoveryCodes(result.data.backupCodes);
      setRemoveCode("");
      setPassword("");
    } catch {
      setError(
        tri(
          lang,
          "Não foi possível gerar os códigos. Confira sua senha e o código atual.",
          "Could not generate codes. Check your password and current code.",
          "No se pudieron generar los códigos. Revisa tu contraseña y el código actual.",
        ),
      );
    } finally {
      setPending(null);
    }
  }

  async function loadFactors() {
    try {
      const { data, error: actionError } = await authClient.getSession();
      if (actionError || !data)
        setError(
          tri(
            lang,
            "Não foi possível carregar a proteção da conta.",
            "Could not load account protection.",
            "No se pudo cargar la protección de la cuenta.",
          ),
        );
      else
        setFactors(
          data.user.twoFactorEnabled
            ? [{ id: "totp", status: "verified" }]
            : [],
        );
      setPending(null);
    } catch {
      setError(
        tri(
          lang,
          "Não foi possível carregar a proteção da conta.",
          "Could not load account protection.",
          "No se pudo cargar la protección de la cuenta.",
        ),
      );
      setPending(null);
    }
  }
  useEffect(() => {
    let active = true;
    void authClient
      .getSession()
      .then(({ data, error: failed }) => {
        if (!active) return;
        if (failed || !data)
          setError(
            tri(
              lang,
              "Não foi possível carregar a proteção da conta.",
              "Could not load account protection.",
              "No se pudo cargar la protección de la cuenta.",
            ),
          );
        else
          setFactors(
            data.user.twoFactorEnabled
              ? [{ id: "totp", status: "verified" }]
              : [],
          );
        setPending(null);
      })
      .catch(() => {
        if (active) {
          setError(
            tri(
              lang,
              "Não foi possível carregar a proteção da conta.",
              "Could not load account protection.",
              "No se pudo cargar la protección de la cuenta.",
            ),
          );
          setPending(null);
        }
      });
    return () => {
      active = false;
    };
  }, [lang]);
  async function beginEnrollment() {
    if (pending || factors.length) return;
    setPending("enroll");
    setError(null);
    try {
      const { data, error: failed } = await authClient.twoFactor.enable({
        password: password || undefined,
        issuer: "uloggd",
        method: "totp",
      });
      if (failed || !data || !("totpURI" in data) || !data.totpURI) {
        setError(
          tri(
            lang,
            "Não foi possível iniciar. Confira sua senha atual e tente novamente.",
            "Could not start. Check your current password and try again.",
            "No se pudo iniciar. Revisa tu contraseña actual e inténtalo de nuevo.",
          ),
        );
      } else {
        const qr = await toDataURL(data.totpURI, { width: 240, margin: 4 });
        setEnrollment({
          id: "totp",
          qr,
          secret: new URL(data.totpURI).searchParams.get("secret") ?? "",
          backupCodes: data.backupCodes,
        });
        setSavedBackupCodes(false);
        setCode("");
      }
    } catch {
      setError(
        tri(
          lang,
          "A conexão falhou. Tente novamente.",
          "Connection failed. Try again.",
          "La conexión falló. Inténtalo de nuevo.",
        ),
      );
    } finally {
      setPending(null);
    }
  }
  async function cancelEnrollment() {
    if (pending) return;
    setPending("cancel");
    try {
      if (
        enrollment &&
        (
          await authClient.twoFactor.disable({
            password: password || undefined,
          })
        ).error
      )
        throw new Error("Could not cancel");
      setEnrollment(null);
      setCode("");
      setError(null);
      setPassword("");
    } catch {
      setError(
        tri(
          lang,
          "Não foi possível cancelar. Tente novamente.",
          "Could not cancel. Try again.",
          "No se pudo cancelar. Inténtalo de nuevo.",
        ),
      );
    } finally {
      setPending(null);
    }
  }
  async function verifyEnrollment(event: React.FormEvent) {
    event.preventDefault();
    if (pending || !enrollment || !savedBackupCodes || !/^\d{6}$/.test(code))
      return;
    setPending("verify");
    setError(null);
    try {
      const { error: failed } = await authClient.twoFactor.verifyTotp({ code });
      if (failed)
        setError(
          tri(
            lang,
            "Código inválido ou expirado. Confira o aplicativo.",
            "Invalid or expired code. Check your app.",
            "Código inválido o caducado. Revisa la aplicación.",
          ),
        );
      else {
        setEnrollment(null);
        setPassword("");
        setCode("");
        await loadFactors();
      }
    } catch {
      setError(
        tri(
          lang,
          "A conexão falhou. Tente novamente.",
          "Connection failed. Try again.",
          "La conexión falló. Inténtalo de nuevo.",
        ),
      );
    } finally {
      setPending(null);
    }
  }

  async function copySecret() {
    if (!enrollment) return;
    await navigator.clipboard.writeText(enrollment.secret);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  async function confirmRemoval(event: React.FormEvent) {
    event.preventDefault();
    if (!removeFactor || !/^\d{6}$/.test(removeCode)) return;
    setPending(removeFactor.id);
    setError(null);
    try {
      const verification = await authClient.twoFactor.verifyTotp({
        code: removeCode,
      });
      const removal = verification.error
        ? null
        : await authClient.twoFactor.disable({
            password: password || undefined,
          });
      if (verification.error || removal?.error) {
        setError(
          tri(
            lang,
            "Não foi possível remover. Confira o código atual.",
            "Could not remove it. Check the current code.",
            "No se pudo quitar. Revisa el código actual.",
          ),
        );
      } else {
        setFactors((current) =>
          current.filter((factor) => factor.id !== removeFactor.id),
        );
        setRemoveFactor(null);
        setRemoveCode("");
        setPassword("");
        await loadFactors();
      }
    } catch {
      setError(
        tri(
          lang,
          "A conexão falhou. Tente novamente.",
          "Connection failed. Try again.",
          "La conexión falló. Inténtalo de nuevo.",
        ),
      );
    } finally {
      setPending(null);
    }
  }

  return (
    <section className="settings-security-card settings-mfa-card">
      <header>
        <span data-active={factors.length > 0 || undefined}>
          <ShieldCheck size={20} />
        </span>
        <div>
          <div className="settings-security-title-row">
            <h2>
              {tri(
                lang,
                "Verificação em duas etapas",
                "Two-factor authentication",
                "Verificación en dos pasos",
              )}
            </h2>
            <small data-active={factors.length > 0 || undefined}>
              {factors.length > 0
                ? tri(lang, "ATIVA", "ACTIVE", "ACTIVA")
                : tri(lang, "DESATIVADA", "OFF", "DESACTIVADA")}
            </small>
          </div>
          <p>
            {tri(
              lang,
              "Exija um código temporário do seu aplicativo autenticador sempre que entrar em um novo dispositivo.",
              "Require a temporary code from your authenticator app whenever you sign in on a new device.",
              "Exige un código temporal de tu aplicación de autenticación cada vez que entres en un dispositivo nuevo.",
            )}
          </p>
        </div>
      </header>

      {pending === "load" ? (
        <div className="settings-passkey-loading">
          <LoaderCircle className="spin" size={18} />
        </div>
      ) : factors.length > 0 ? (
        <div className="settings-mfa-list">
          {factors.map((factor) => (
            <article key={factor.id}>
              <span>
                <Smartphone size={17} />
              </span>
              <div>
                <strong>{factor.friendly_name || t.authenticatorApp}</strong>
              </div>
              <button
                type="button"
                onClick={() => setRemoveFactor(factor)}
                aria-label={tri(
                  lang,
                  "Remover autenticador",
                  "Remove authenticator",
                  "Quitar autenticador",
                )}
              >
                {pending === factor.id ? (
                  <LoaderCircle className="spin" size={15} />
                ) : (
                  <Trash2 size={15} />
                )}
              </button>
            </article>
          ))}
          {factors.length === 1 && (
            <div className="settings-mfa-backup-note">
              <ShieldCheck size={15} />
              <p>
                <strong>
                  {tri(
                    lang,
                    "Guarde seus códigos de recuperação",
                    "Keep your recovery codes",
                    "Guarda tus códigos de recuperación",
                  )}
                </strong>
                <span>
                  {tri(
                    lang,
                    "Cada código pode ser usado uma vez se você perder o autenticador. Guarde-os em um local seguro.",
                    "Each code works once if you lose your authenticator. Keep them somewhere safe.",
                    "Cada código se usa una vez si pierdes tu autenticador. Guárdalos en un lugar seguro.",
                  )}
                </span>
              </p>
            </div>
          )}
          <button
            type="button"
            className="btn btn-secondary"
            disabled={Boolean(pending)}
            onClick={() => {
              setRecoveryOpen(true);
              setRecoveryCodes(null);
              setRecoverySaved(false);
              setRemoveCode("");
              setPassword("");
              setError(null);
            }}
          >
            <RefreshCw size={15} />
            {tri(
              lang,
              "Gerar novos códigos",
              "Generate new codes",
              "Generar nuevos códigos",
            )}
          </button>
        </div>
      ) : (
        <div className="settings-mfa-empty">
          <KeyRound size={17} />
          <p>
            <strong>
              {tri(
                lang,
                "Sua conta usa apenas uma etapa",
                "Your account uses one step",
                "Tu cuenta usa un solo paso",
              )}
            </strong>
            <span>
              {tri(
                lang,
                "Adicione um autenticador para impedir acessos mesmo se sua senha for descoberta.",
                "Add an authenticator to prevent access even if your password is compromised.",
                "Añade un autenticador para impedir accesos aunque descubran tu contraseña.",
              )}
            </span>
          </p>
        </div>
      )}

      {error && (
        <p className="settings-security-error" role="alert">
          {error}
        </p>
      )}

      <Dialog.Root
        open={Boolean(enrollment)}
        onOpenChange={(next) => {
          if (!next) void cancelEnrollment();
        }}
      >
        <div className="settings-mfa-enroll-row">
          {hasPassword && !factors.length && (
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              placeholder={tri(
                lang,
                "Senha atual",
                "Current password",
                "Contraseña actual",
              )}
              aria-label={tri(
                lang,
                "Senha atual",
                "Current password",
                "Contraseña actual",
              )}
              disabled={Boolean(pending)}
            />
          )}
          <button
            type="button"
            onClick={beginEnrollment}
            disabled={
              Boolean(pending) ||
              factors.length > 0 ||
              (hasPassword && !password)
            }
          >
            {pending === "enroll" ? (
              <LoaderCircle className="spin" size={15} />
            ) : (
              <Plus size={15} />
            )}
            {factors.length > 0
              ? tri(
                  lang,
                  "Proteção ativa",
                  "Protection enabled",
                  "Protección activada",
                )
              : tri(
                  lang,
                  "Adicionar autenticador",
                  "Add authenticator",
                  "Añadir autenticador",
                )}
          </button>
        </div>
        <Dialog.Portal>
          <Dialog.Overlay className="mfa-dialog-overlay" />
          <Dialog.Content className="mfa-setup-dialog">
            <header>
              <div>
                <Dialog.Title>
                  {tri(
                    lang,
                    "Conecte seu autenticador",
                    "Connect your authenticator",
                    "Conecta tu autenticador",
                  )}
                </Dialog.Title>
                <Dialog.Description>
                  {tri(
                    lang,
                    "Escaneie o QR code e confirme com o código de seis dígitos.",
                    "Scan the QR code and confirm with the six-digit code.",
                    "Escanea el código QR y confirma con el código de seis dígitos.",
                  )}
                </Dialog.Description>
              </div>
              <Dialog.Close aria-label={t.close}>
                <X size={18} />
              </Dialog.Close>
            </header>
            {enrollment && (
              <form onSubmit={verifyEnrollment}>
                <div className="mfa-setup-grid">
                  <div className="mfa-qr-frame">
                    <img
                      src={enrollment.qr}
                      alt={tri(
                        lang,
                        "QR code do autenticador",
                        "Authenticator QR code",
                        "Código QR del autenticador",
                      )}
                    />
                  </div>
                  <div className="mfa-setup-steps">
                    <p>
                      <span>1</span>
                      {tri(
                        lang,
                        "Abra Google Authenticator, 1Password, Authy ou outro app TOTP.",
                        "Open Google Authenticator, 1Password, Authy, or another TOTP app.",
                        "Abre Google Authenticator, 1Password, Authy u otra app TOTP.",
                      )}
                    </p>
                    <p>
                      <span>2</span>
                      {tri(
                        lang,
                        "Escaneie o QR code. Se não conseguir, copie a chave abaixo.",
                        "Scan the QR code. If needed, copy the key below.",
                        "Escanea el código QR. Si no puedes, copia la clave de abajo.",
                      )}
                    </p>
                    <button
                      type="button"
                      className="mfa-secret"
                      onClick={copySecret}
                      data-copied={copied || undefined}
                    >
                      <code>{enrollment.secret}</code>
                      {copied ? <Check size={15} /> : <Clipboard size={15} />}
                    </button>
                  </div>
                </div>
                <section className="settings-mfa-recovery">
                  <h3>
                    {tri(
                      lang,
                      "Códigos de recuperação",
                      "Recovery codes",
                      "Códigos de recuperación",
                    )}
                  </h3>
                  <p>
                    {tri(
                      lang,
                      "Guarde estes códigos antes de continuar. Cada um funciona uma única vez.",
                      "Save these codes before continuing. Each works once.",
                      "Guarda estos códigos antes de continuar. Cada uno funciona una vez.",
                    )}
                  </p>
                  <pre>{enrollment.backupCodes.join("\n")}</pre>
                  <button
                    type="button"
                    onClick={() =>
                      void navigator.clipboard.writeText(
                        enrollment.backupCodes.join("\n"),
                      )
                    }
                  >
                    <Clipboard size={15} />
                    {tri(
                      lang,
                      "Copiar códigos",
                      "Copy codes",
                      "Copiar códigos",
                    )}
                  </button>
                  <label>
                    <Checkbox
                      checked={savedBackupCodes}
                      onCheckedChange={setSavedBackupCodes}
                    />
                    {tri(
                      lang,
                      "Guardei os códigos",
                      "I saved the codes",
                      "Guardé los códigos",
                    )}
                  </label>
                </section>
                <label>
                  {tri(
                    lang,
                    "Código de confirmação",
                    "Confirmation code",
                    "Código de confirmación",
                  )}
                  <input
                    value={code}
                    onChange={(event) =>
                      setCode(event.target.value.replace(/\D/g, "").slice(0, 6))
                    }
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]{6}"
                    placeholder="000000"
                    autoFocus
                  />
                </label>
                {error && <p role="alert">{error}</p>}
                <footer>
                  <Dialog.Close type="button">{t.cancel}</Dialog.Close>
                  <button
                    type="submit"
                    disabled={
                      pending === "verify" ||
                      code.length !== 6 ||
                      !savedBackupCodes
                    }
                  >
                    {pending === "verify" && (
                      <LoaderCircle className="spin" size={15} />
                    )}
                    {tri(
                      lang,
                      "Ativar proteção",
                      "Enable protection",
                      "Activar protección",
                    )}
                  </button>
                </footer>
              </form>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root
        open={recoveryOpen}
        onOpenChange={(next) => {
          if (!next && !pending && (!recoveryCodes || recoverySaved)) {
            setRecoveryOpen(false);
            setRecoveryCodes(null);
            setPassword("");
            setRemoveCode("");
          }
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="mfa-dialog-overlay" />
          <Dialog.Content className="mfa-remove-dialog">
            <Dialog.Title>
              {tri(
                lang,
                "Códigos de recuperação",
                "Recovery codes",
                "Códigos de recuperación",
              )}
            </Dialog.Title>
            <Dialog.Description>
              {tri(
                lang,
                "Os códigos antigos deixam de funcionar. Guarde os novos em um local seguro.",
                "Old codes stop working. Keep the new codes somewhere safe.",
                "Los códigos anteriores dejan de funcionar. Guarda los nuevos en un lugar seguro.",
              )}
            </Dialog.Description>
            {recoveryCodes ? (
              <section className="settings-mfa-recovery">
                <pre>{recoveryCodes.join("\n")}</pre>
                <button
                  type="button"
                  onClick={() =>
                    void navigator.clipboard.writeText(recoveryCodes.join("\n"))
                  }
                >
                  <Clipboard size={15} />
                  {tri(lang, "Copiar códigos", "Copy codes", "Copiar códigos")}
                </button>
                <label>
                  <Checkbox
                    checked={recoverySaved}
                    onCheckedChange={setRecoverySaved}
                  />
                  {tri(
                    lang,
                    "Guardei os códigos",
                    "I saved the codes",
                    "Guardé los códigos",
                  )}
                </label>
                <Dialog.Close disabled={!recoverySaved}>{t.close}</Dialog.Close>
              </section>
            ) : (
              <form onSubmit={regenerateRecovery}>
                {hasPassword && (
                  <input
                    type="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    autoComplete="current-password"
                    placeholder={tri(
                      lang,
                      "Senha atual",
                      "Current password",
                      "Contraseña actual",
                    )}
                    aria-label={tri(
                      lang,
                      "Senha atual",
                      "Current password",
                      "Contraseña actual",
                    )}
                    required
                  />
                )}
                <input
                  value={removeCode}
                  onChange={(event) =>
                    setRemoveCode(
                      event.target.value.replace(/\D/g, "").slice(0, 6),
                    )
                  }
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  placeholder="000000"
                  aria-label={tri(
                    lang,
                    "Código atual",
                    "Current code",
                    "Código actual",
                  )}
                  required
                />
                {error && <p role="alert">{error}</p>}
                <button
                  type="submit"
                  disabled={
                    Boolean(pending) ||
                    removeCode.length !== 6 ||
                    (hasPassword && !password)
                  }
                >
                  {pending === "recovery" && (
                    <LoaderCircle className="spin" size={15} />
                  )}{" "}
                  {tri(
                    lang,
                    "Gerar novos códigos",
                    "Generate new codes",
                    "Generar nuevos códigos",
                  )}
                </button>
                <Dialog.Close disabled={Boolean(pending)}>
                  {t.cancel}
                </Dialog.Close>
              </form>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root
        open={Boolean(removeFactor)}
        onOpenChange={(next) => !next && setRemoveFactor(null)}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="mfa-dialog-overlay" />
          <Dialog.Content className="mfa-remove-dialog">
            <Dialog.Close aria-label={t.close}>
              <X size={18} />
            </Dialog.Close>
            <span>
              <Trash2 size={22} />
            </span>
            <Dialog.Title>
              {tri(
                lang,
                "Remover autenticador?",
                "Remove authenticator?",
                "¿Quitar autenticador?",
              )}
            </Dialog.Title>
            <Dialog.Description>
              {tri(
                lang,
                "Confirme com um código atual. Você pode perder a proteção da conta se este for o único autenticador.",
                "Confirm with a current code. Your account may lose protection if this is your only authenticator.",
                "Confirma con un código actual. Tu cuenta puede perder protección si este es tu único autenticador.",
              )}
            </Dialog.Description>
            {error && <p role="alert">{error}</p>}
            <form onSubmit={confirmRemoval}>
              {hasPassword && (
                <input
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                  placeholder={tri(
                    lang,
                    "Senha atual",
                    "Current password",
                    "Contraseña actual",
                  )}
                  aria-label={tri(
                    lang,
                    "Senha atual",
                    "Current password",
                    "Contraseña actual",
                  )}
                  required
                />
              )}
              <input
                value={removeCode}
                onChange={(event) =>
                  setRemoveCode(
                    event.target.value.replace(/\D/g, "").slice(0, 6),
                  )
                }
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                placeholder="000000"
                aria-label={tri(
                  lang,
                  "Código atual",
                  "Current code",
                  "Código actual",
                )}
                autoFocus
              />
              <button
                type="submit"
                disabled={removeCode.length !== 6 || Boolean(pending)}
              >
                {tri(
                  lang,
                  "Confirmar remoção",
                  "Confirm removal",
                  "Confirmar eliminación",
                )}
              </button>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  );
}
