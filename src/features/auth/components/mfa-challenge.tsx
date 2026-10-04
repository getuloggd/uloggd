"use client";

import { KeyRound, LoaderCircle, LogOut, ShieldCheck } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { safeInternalNext } from "@/features/auth/auth-validation";
import { authClient } from "@/integrations/better-auth/client";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Checkbox } from "@/components/ui/checkbox";
import "@/features/auth/styles/mfa.css";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";

export function MfaChallenge({ lang }: { lang: UiLang }) {
  const t = uiText(lang);
  const searchParams = useSearchParams();
  const [selected, setSelected] = useState("totp");
  const [trustDevice, setTrustDevice] = useState(false);
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function verify(event: React.FormEvent) {
    event.preventDefault();
    if (pending || (selected === "totp" ? !/^\d{6}$/.test(code) : !code.trim()))
      return;
    setPending(true);
    setError(null);
    try {
      const { error: actionError } =
        selected === "totp"
          ? await authClient.twoFactor.verifyTotp({ code, trustDevice })
          : await authClient.twoFactor.verifyBackupCode({
              code: code.trim(),
              trustDevice,
            });
      if (actionError) {
        setError(
          tri(
            lang,
            "Código inválido ou expirado. Abra o aplicativo e tente novamente.",
            "Invalid or expired code. Open your app and try again.",
            "Código inválido o caducado. Abre la aplicación e inténtalo de nuevo.",
          ),
        );
        setCode("");
        setPending(false);
        return;
      }
      window.location.replace(safeInternalNext(searchParams.get("next"), lang));
    } catch {
      setError(
        tri(
          lang,
          "Não foi possível verificar. Tente novamente.",
          "Could not verify. Try again.",
          "No se pudo verificar. Inténtalo de nuevo.",
        ),
      );
    } finally {
      setPending(false);
    }
  }

  async function signOut() {
    setPending(true);
    try {
      const result = await authClient.signOut();
      if (result.error) throw new Error("Sign out failed");
      window.location.replace(`/${lang}/login`);
    } catch {
      setError(
        tri(
          lang,
          "Não foi possível sair. Tente novamente.",
          "Could not sign out. Try again.",
          "No se pudo cerrar la sesión. Inténtalo de nuevo.",
        ),
      );
      setPending(false);
    }
  }

  return (
    <section className="mfa-challenge-card">
      <div className="mfa-challenge-mark">
        <ShieldCheck size={28} />
      </div>
      <h1>
        {tri(
          lang,
          "Confirme que é você",
          "Confirm it's you",
          "Confirma que eres tú",
        )}
      </h1>
      <p>
        {tri(
          lang,
          "Digite o código temporário do seu aplicativo autenticador para concluir o acesso.",
          "Enter the temporary code from your authenticator app to complete sign-in.",
          "Escribe el código temporal de tu aplicación de autenticación para completar el acceso.",
        )}
      </p>
      {
        <RadioGroup
          className="mfa-factor-picker"
          value={selected}
          onValueChange={(value) => {
            setSelected(value);
            setCode("");
          }}
          aria-label={tri(
            lang,
            "Autenticador",
            "Authenticator",
            "Autenticador",
          )}
        >
          <RadioGroupItem value="totp">
            <KeyRound size={15} />
            {t.authenticatorApp}
          </RadioGroupItem>
          <RadioGroupItem value="backup">
            {tri(
              lang,
              "Código de recuperação",
              "Recovery code",
              "Código de recuperación",
            )}
          </RadioGroupItem>
        </RadioGroup>
      }
      <form onSubmit={verify}>
        <label>
          {selected === "backup"
            ? tri(
                lang,
                "Código de recuperação",
                "Recovery code",
                "Código de recuperación",
              )
            : tri(
                lang,
                "Código de seis dígitos",
                "Six-digit code",
                "Código de seis dígitos",
              )}
          <input
            value={code}
            onChange={(event) =>
              setCode(
                selected === "totp"
                  ? event.target.value.replace(/\D/g, "").slice(0, 6)
                  : event.target.value.slice(0, 64),
              )
            }
            inputMode={selected === "totp" ? "numeric" : "text"}
            autoComplete="one-time-code"
            pattern={selected === "totp" ? "[0-9]{6}" : undefined}
            placeholder={selected === "totp" ? "000000" : "xxxxx-xxxxx"}
            autoFocus
          />
        </label>
        <label className="mfa-trust-device">
          <Checkbox checked={trustDevice} onCheckedChange={setTrustDevice} />
          {tri(
            lang,
            "Confiar neste dispositivo",
            "Trust this device",
            "Confiar en este dispositivo",
          )}
        </label>
        {error && <p role="alert">{error}</p>}
        <button
          type="submit"
          disabled={
            pending || (selected === "totp" ? code.length !== 6 : !code.trim())
          }
        >
          {pending && <LoaderCircle className="spin" size={16} />}
          {tri(
            lang,
            "Verificar e continuar",
            "Verify and continue",
            "Verificar y continuar",
          )}
        </button>
      </form>
      <button
        className="mfa-challenge-signout"
        type="button"
        onClick={signOut}
        disabled={pending}
      >
        <LogOut size={14} />{" "}
        {tri(
          lang,
          "Entrar com outra conta",
          "Use another account",
          "Usar otra cuenta",
        )}
      </button>
    </section>
  );
}
