"use client";

import { api, settle } from "@/shared/api/api-client";

import { Checkbox } from "@/components/ui/checkbox";
import { IconTile } from "@/components/shared/page-sections";

import {
  CalendarDays,
  LoaderCircle,
  LockKeyhole,
  ShieldCheck,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { ageOnDate, birthDateLimits } from "@/features/age/age-access";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { OnboardingSteps } from "./auth-step-frame";
import {
  authAffixClass,
  authAffixedFieldClass,
  authCardClass,
  authErrorClass,
  authFormClass,
  authHeaderClass,
  authLabelClass,
  authLeadClass,
  authSubmitClass,
  authTitleClass,
} from "./auth-ui";

export function BirthDatePanel({ lang }: { lang: UiLang }) {
  const router = useRouter();
  const limits = useMemo(() => birthDateLimits(), []);
  const [value, setValue] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const age = value ? ageOnDate(value) : null;
  const valid = age !== null && age >= 12 && age <= 120;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid || !confirmed || pending) return;
    setPending(true);
    setError(null);
    const { error: actionError } = await settle(
      api.put<{ data: unknown }>("/account/birth-date", { birth_date: value }),
    );
    if (actionError) {
      setError(
        tri(
          lang,
          "Não foi possível salvar sua data de nascimento.",
          "Could not save your date of birth.",
          "No se pudo guardar tu fecha de nacimiento.",
        ),
      );
      setPending(false);
      return;
    }
    router.replace(`/${lang}`);
    router.refresh();
  }

  return (
    <section className={authCardClass} aria-labelledby="birth-date-title">
      <OnboardingSteps lang={lang} current={2} />
      <header className={authHeaderClass}>
        <IconTile
          icon={ShieldCheck}
          className="mb-2 border-success/25 bg-success/10 text-success"
        />
        <h1 id="birth-date-title" className={authTitleClass}>
          {tri(
            lang,
            "Proteja sua experiência",
            "Protect your experience",
            "Protege tu experiencia",
          )}
        </h1>
        <p className={authLeadClass}>
          {tri(
            lang,
            "Sua data de nascimento define quais jogos podem ser acessados conforme a Classificação Indicativa brasileira.",
            "Your birth date determines which games you can access under Brazil’s age-rating system.",
            "Tu fecha de nacimiento determina a qué juegos puedes acceder según la clasificación por edades brasileña.",
          )}
        </p>
      </header>
      <form className={authFormClass} onSubmit={submit}>
        <label className={authLabelClass}>
          {tri(lang, "Data de nascimento", "Birth date", "Fecha de nacimiento")}
          <span className="relative">
            <span className={authAffixClass} aria-hidden>
              <CalendarDays size={17} />
            </span>
            <input
              className={authAffixedFieldClass}
              type="date"
              value={value}
              min={limits.min}
              max={limits.max}
              required
              autoComplete="bday"
              onChange={(event) => {
                setValue(event.target.value);
                setConfirmed(false);
                setError(null);
              }}
            />
          </span>
        </label>
        <label className="flex cursor-pointer items-start gap-2.5 text-13 leading-relaxed text-dim">
          <Checkbox
            className="mt-0.5"
            checked={confirmed}
            onCheckedChange={setConfirmed}
          />
          <span>
            {tri(
              lang,
              "Confirmo que a data está correta. Depois de salva, ela não poderá ser alterada.",
              "I confirm this date is correct. Once saved, it cannot be changed.",
              "Confirmo que la fecha es correcta. Una vez guardada, no se podrá cambiar.",
            )}
          </span>
        </label>
        <div className="flex gap-2.5 rounded-10 border border-line bg-inset p-3 text-12 leading-relaxed text-pretty text-muted">
          <LockKeyhole
            size={15}
            aria-hidden
            className="mt-0.5 flex-none text-success"
          />
          <p className="min-w-0">
            {tri(
              lang,
              "A data não aparece no seu perfil. Ela é usada para proteção etária e segurança da conta. O cadastro exige pelo menos 12 anos.",
              "The date is never shown on your profile. It is used for age protection and account safety. You must be at least 12.",
              "La fecha no aparece en tu perfil. Se usa para la protección por edad y la seguridad de la cuenta. El registro exige al menos 12 años.",
            )}
          </p>
        </div>
        <button
          className={authSubmitClass}
          disabled={!valid || !confirmed || pending}
          data-ui
        >
          {pending ? (
            <LoaderCircle className="spin" size={18} />
          ) : (
            <ShieldCheck size={17} />
          )}
          {tri(
            lang,
            "Confirmar e entrar",
            "Confirm and enter",
            "Confirmar y entrar",
          )}
        </button>
      </form>
      {error && (
        <div className={authErrorClass} role="alert">
          {error}
        </div>
      )}
    </section>
  );
}
