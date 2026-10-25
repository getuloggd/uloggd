"use client";

import { api, ApiError, settle } from "@/shared/api/api-client";

import * as Dialog from "@/components/ui/dialog";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogCloseClass,
  dialogDescriptionClass,
  dialogFooterClass,
  dialogHeaderClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import {
  AtSign,
  Check,
  Clock3,
  LoaderCircle,
  Pencil,
  RotateCcw,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { usernameSchema } from "@/features/auth/auth-validation";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { localDate } from "@/shared/utils/dates";
import { cn } from "@/shared/utils/utils";
import { settingsButtonClass, settingsLinkClass } from "./settings-card";
import {
  SettingsFactCard,
  factNoteClass,
  factValueClass,
} from "./settings-parts";

const reserved = new Set([
  "admin",
  "administrator",
  "api",
  "auth",
  "callback",
  "help",
  "legal",
  "login",
  "logout",
  "moderator",
  "onboarding",
  "privacy",
  "profile",
  "reset-password",
  "settings",
  "support",
  "terms",
  "uloggd",
  "www",
]);

/** What the availability check last said about the handle being typed. */
type Availability = "checking" | "available" | "taken" | "failed";

export function UsernameSettings({
  initialUsername,
  changedAt,
  lang,
}: {
  initialUsername: string;
  changedAt: string | null;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [username, setUsername] = useState(initialUsername);
  const [lastChangedAt, setLastChangedAt] = useState(changedAt);
  const [value, setValue] = useState("");
  const [availability, setAvailability] = useState<Availability>("checking");
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [renderedAt] = useState(() => Date.now());
  const normalized = value.trim().toLowerCase();
  const valid =
    usernameSchema.safeParse(normalized).success &&
    !reserved.has(normalized) &&
    normalized !== username;
  const nextChangeAt = lastChangedAt
    ? new Date(new Date(lastChangedAt).getTime() + 30 * 24 * 60 * 60 * 1000)
    : null;
  const coolingDown = Boolean(
    nextChangeAt && nextChangeAt.getTime() > renderedAt,
  );

  useEffect(() => {
    if (!open || !valid) return;
    let ignore = false;
    const timer = window.setTimeout(async () => {
      const { data, error: checkError } = await settle(
        api.get<{ data: { available: boolean } }>(
          `/account/username?q=${encodeURIComponent(normalized)}`,
        ),
      );
      if (ignore) return;
      // A failed check is said as a failure, with a way to ask again. It used
      // to leave "Verificando disponibilidade…" spinning for good.
      if (checkError || !data) setAvailability("failed");
      else setAvailability(data.available ? "available" : "taken");
    }, 350);
    return () => {
      ignore = true;
      window.clearTimeout(timer);
    };
  }, [normalized, open, valid, attempt]);

  const hint = useMemo(() => {
    if (!normalized)
      return tri(
        lang,
        "De 3 a 32 caracteres: letras minúsculas, números e _.",
        "3 to 32 characters: lowercase letters, numbers and _.",
        "De 3 a 32 caracteres: letras minúsculas, números y _.",
      );
    if (reserved.has(normalized))
      return tri(
        lang,
        "Esse nome é reservado.",
        "That name is reserved.",
        "Ese nombre está reservado.",
      );
    if (normalized === username)
      return tri(
        lang,
        "Esse já é o seu @ atual.",
        "That is already your handle.",
        "Ese ya es tu @ actual.",
      );
    if (!valid) return t.invalidFormat;
    if (availability === "checking")
      return tri(
        lang,
        "Verificando disponibilidade…",
        "Checking availability…",
        "Comprobando disponibilidad…",
      );
    if (availability === "failed")
      return tri(
        lang,
        "Não foi possível verificar agora.",
        "Could not check right now.",
        "No se pudo comprobar ahora.",
      );
    if (availability === "taken")
      return tri(
        lang,
        "Esse @ já está em uso.",
        "That handle is already taken.",
        "Ese @ ya está en uso.",
      );
    return tri(
      lang,
      "Esse @ está disponível.",
      "That handle is available.",
      "Ese @ está disponible.",
    );
  }, [availability, normalized, lang, username, valid, t.invalidFormat]);

  function resetDialog(nextOpen: boolean) {
    if (!nextOpen && pending) return;
    setOpen(nextOpen);
    if (!nextOpen) {
      setValue("");
      setAvailability("checking");
      setError(null);
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!valid || availability !== "available" || pending || coolingDown)
      return;
    setPending(true);
    setError(null);
    const { data, error: actionError } = await settle(
      api.patch<{ data: Record<string, unknown> }>("/account/username", {
        username: normalized,
      }),
    );
    if (actionError) {
      const message =
        actionError instanceof ApiError
          ? actionError.message.toLowerCase()
          : "";
      setError(
        message.includes("cooldown")
          ? tri(
              lang,
              "Você ainda está no período de espera para outra alteração.",
              "You are still in the waiting period for another change.",
              "Todavía estás en el periodo de espera para otro cambio.",
            )
          : message.includes("unavailable") ||
              (actionError instanceof ApiError &&
                actionError.code === "conflict")
            ? tri(
                lang,
                "Esse @ não está disponível.",
                "That handle is not available.",
                "Ese @ no está disponible.",
              )
            : message.includes("second factor")
              ? tri(
                  lang,
                  "Confirme seu segundo fator antes de alterar o @.",
                  "Complete your second factor before changing your handle.",
                  "Completa tu segundo factor antes de cambiar tu @.",
                )
              : tri(
                  lang,
                  "Não foi possível alterar seu @.",
                  "Could not change your handle.",
                  "No se pudo cambiar tu @.",
                ),
      );
      setPending(false);
      return;
    }
    const result = Array.isArray(data) ? data[0] : data;
    setUsername(result?.username ?? normalized);
    setLastChangedAt(result?.changed_at ?? new Date().toISOString());
    setPending(false);
    setOpen(false);
    setValue("");
    setAvailability("checking");
    router.refresh();
  }

  const checking = valid && availability === "checking";

  return (
    <SettingsFactCard
      id="general-username-title"
      icon={AtSign}
      label={tri(lang, "Nome de usuário", "Username", "Nombre de usuario")}
      // Its own height beside "Como você entra": stretched to that card's
      // list, it stood mostly empty.
      className="self-start"
      action={
        <Dialog.Root open={open} onOpenChange={resetDialog}>
          <Dialog.Trigger asChild>
            <button
              type="button"
              className={cn(settingsButtonClass, "w-full sm:w-auto")}
              disabled={coolingDown}
              data-ui
            >
              {coolingDown ? (
                <Clock3 size={14} aria-hidden />
              ) : (
                <Pencil size={14} aria-hidden />
              )}
              {coolingDown
                ? tri(lang, "Em espera", "Waiting", "En espera")
                : t.change}
            </button>
          </Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Overlay className={dialogBackdropClass()} />
            <Dialog.Content className={dialogPopupClass({ size: "md" })}>
              <header className={dialogHeaderClass}>
                <div className="min-w-0">
                  <Dialog.Title className={dialogTitleClass}>
                    {tri(
                      lang,
                      "Alterar nome de usuário",
                      "Change username",
                      "Cambiar nombre de usuario",
                    )}
                  </Dialog.Title>
                  <Dialog.Description className={dialogDescriptionClass}>
                    {tri(
                      lang,
                      "Seu perfil passa a usar o novo endereço. O @ anterior fica reservado e redireciona para você por 30 dias.",
                      "Your profile will use the new address. Your previous handle stays reserved and redirects to you for 30 days.",
                      "Tu perfil pasará a usar la nueva dirección. El @ anterior queda reservado y redirige a ti durante 30 días.",
                    )}
                  </Dialog.Description>
                </div>
                <Dialog.Close
                  className={dialogCloseClass}
                  aria-label={t.close}
                  disabled={pending}
                  data-ui
                >
                  <X size={18} />
                </Dialog.Close>
              </header>
              <form className="flex flex-col gap-4" onSubmit={submit}>
                <label className="flex flex-col gap-1.5 text-11 font-semibold text-dim">
                  {tri(lang, "Novo @", "New handle", "Nuevo @")}
                  <span className="flex min-h-11 min-w-0 items-center gap-2 rounded-8 border border-field bg-(--field-fill) px-3 text-muted transition-colors duration-(--motion-quick) focus-within:border-brand-bright has-[:focus-visible]:outline-solid has-[:focus-visible]:outline-1 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-brand-bright">
                    <AtSign size={15} aria-hidden className="flex-none" />
                    <input
                      autoFocus
                      value={value}
                      onChange={(event) => {
                        setValue(event.target.value);
                        setAvailability("checking");
                        setError(null);
                      }}
                      maxLength={32}
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      placeholder={tri(
                        lang,
                        "seu_usuario",
                        "your_username",
                        "tu_usuario",
                      )}
                      aria-describedby="username-change-hint"
                      aria-invalid={
                        (normalized !== "" && !valid) ||
                        availability === "taken" ||
                        undefined
                      }
                      className="h-full min-w-0 flex-1 bg-transparent text-13 font-medium text-fg outline-none placeholder:text-muted"
                    />
                    {checking ? (
                      <LoaderCircle
                        className="spin flex-none"
                        size={14}
                        aria-hidden
                      />
                    ) : availability === "available" && valid ? (
                      <Check
                        size={14}
                        aria-hidden
                        className="flex-none text-success"
                      />
                    ) : null}
                  </span>
                </label>
                {/* Live and tied to the field, so a screen reader hears
                    "available" or "taken" while typing, not only sighted
                    readers watching the line change colour. */}
                <p
                  id="username-change-hint"
                  aria-live="polite"
                  className={cn(
                    "-mt-2 mb-0 flex flex-wrap items-center gap-x-2 gap-y-1 text-11 text-muted",
                    availability === "available" && valid && "text-success",
                    availability === "failed" && valid && "text-danger",
                  )}
                >
                  {hint}
                  {availability === "failed" && valid && (
                    // A link in the hint's sentence in all but name, so the
                    // inline link's look rather than a button's edge.
                    <button
                      type="button"
                      onClick={() => {
                        setAvailability("checking");
                        setAttempt((count) => count + 1);
                      }}
                      className={cn(
                        settingsLinkClass,
                        "inline-flex min-h-10 items-center gap-1 pointer-coarse:min-h-11",
                      )}
                      data-ui
                    >
                      <RotateCcw size={12} aria-hidden />
                      {tri(
                        lang,
                        "Tentar de novo",
                        "Try again",
                        "Intentar de nuevo",
                      )}
                    </button>
                  )}
                </p>
                <div className="flex flex-col gap-2 rounded-9 border border-edge bg-inset p-3">
                  <p className="m-0 grid grid-cols-[18px_minmax(0,1fr)] items-start gap-2 text-11 leading-normal text-muted">
                    <Clock3 size={15} aria-hidden className="mt-px text-dim" />
                    <span>
                      <strong className="block font-semibold text-dim">
                        {tri(
                          lang,
                          "Intervalo de 30 dias",
                          "30-day interval",
                          "Intervalo de 30 días",
                        )}
                      </strong>
                      {tri(
                        lang,
                        "Depois da mudança, não será possível escolher outro @ antes do prazo.",
                        "After changing it, you cannot choose another handle before the deadline.",
                        "Tras el cambio, no podrás elegir otro @ antes del plazo.",
                      )}
                    </span>
                  </p>
                  <p className="m-0 grid grid-cols-[18px_minmax(0,1fr)] items-start gap-2 text-11 leading-normal text-muted">
                    <AtSign size={15} aria-hidden className="mt-px text-dim" />
                    <span>
                      <strong className="block font-semibold text-dim">
                        {tri(
                          lang,
                          "Proteção do @ anterior",
                          "Old handle protection",
                          "Protección del @ anterior",
                        )}
                      </strong>
                      {tri(
                        lang,
                        "Ele não poderá ser usado por outra pessoa durante o período.",
                        "Nobody else can claim it during that period.",
                        "Nadie más podrá usarlo durante ese periodo.",
                      )}
                    </span>
                  </p>
                </div>
                {error && (
                  <p className="m-0 text-11 text-danger" role="alert">
                    {error}
                  </p>
                )}
                <footer className={dialogFooterClass}>
                  <Dialog.Close
                    type="button"
                    disabled={pending}
                    className={dialogActionClass({ tone: "neutral" })}
                    data-ui
                  >
                    {t.cancel}
                  </Dialog.Close>
                  <button
                    type="submit"
                    disabled={
                      !valid ||
                      availability !== "available" ||
                      pending ||
                      coolingDown
                    }
                    className={dialogActionClass({ tone: "primary" })}
                    data-ui
                  >
                    {pending && (
                      <LoaderCircle className="spin" size={14} aria-hidden />
                    )}
                    {pending
                      ? tri(lang, "Alterando…", "Changing…", "Cambiando…")
                      : tri(
                          lang,
                          "Confirmar alteração",
                          "Confirm change",
                          "Confirmar cambio",
                        )}
                  </button>
                </footer>
              </form>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      }
    >
      <p className={factValueClass}>@{username}</p>
      <p className={factNoteClass}>
        {coolingDown && nextChangeAt ? (
          // A moment, in the reader's zone; the server draws it in its own,
          // and the two can fall on different days.
          <span suppressHydrationWarning>
            {tri(
              lang,
              `Você poderá alterar de novo em ${localDate(nextChangeAt, lang, "long")}.`,
              `You can change it again on ${localDate(nextChangeAt, lang, "long")}.`,
              `Podrás cambiarlo de nuevo el ${localDate(nextChangeAt, lang, "long")}.`,
            )}
          </span>
        ) : (
          tri(
            lang,
            "Seu identificador único. Pode ser alterado a cada 30 dias.",
            "Your unique identifier. It can be changed every 30 days.",
            "Tu identificador único. Se puede cambiar cada 30 días.",
          )
        )}
      </p>
    </SettingsFactCard>
  );
}
