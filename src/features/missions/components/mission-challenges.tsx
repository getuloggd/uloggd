"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { CalendarRange, Gem, Trophy, Users } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { eyebrowClass } from "@/components/ui/eyebrow";
import { statusPillClass } from "@/components/ui/status-pill";
import { sectionTitleClass } from "@/components/shared/page-sections";
import { api, ApiError } from "@/shared/api/api-client";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { calendarDate, localDate } from "@/shared/utils/dates";
import { cn } from "@/shared/utils/utils";
import { MineralArt } from "@/features/wallet/components/mineral-art";
import { mineralName } from "@/features/wallet/minerals";
import type { Tri } from "@/features/missions/mission-catalogue";
import {
  challengeText,
  rewardSourceText,
} from "@/features/missions/challenge-catalogue";
import type {
  ClaimedReward,
  MissionChallenge,
  MissionRewards,
} from "@/features/missions/mission-types";
import { missionsCardClass } from "./missions-header";

const say = (lang: UiLang, text: Tri) => tri(lang, text[0], text[1], text[2]);

function drawsText(lang: UiLang, n: number) {
  return n === 1
    ? tri(lang, "1 minério", "1 mineral", "1 mineral")
    : tri(lang, `${n} minérios`, `${n} minerals`, `${n} minerales`);
}

function failureText(lang: UiLang, error: unknown) {
  if (error instanceof ApiError && error.code === "rate_limited")
    return tri(
      lang,
      "Muitas tentativas seguidas. Espere um pouco e tente de novo.",
      "Too many tries in a row. Wait a moment and try again.",
      "Demasiados intentos seguidos. Espera un poco e inténtalo de nuevo.",
    );
  return tri(
    lang,
    "Não deu certo agora. Tente de novo.",
    "That did not work just now. Try again.",
    "No funcionó ahora. Inténtalo de nuevo.",
  );
}

/**
 * The weekly and monthly challenges, and the rewards waiting to be paid.
 *
 * Joining, leaving and claiming go through the API and then read the page
 * again, so what is drawn is always what the database counted. Draws a
 * claim paid are said here, beside the button that paid them: the shell's
 * mineral notice tells the level draws, keyed by level, and these are not
 * level draws.
 */
export function MissionChallenges({
  lang,
  challenges,
  rewards,
}: {
  lang: UiLang;
  challenges: MissionChallenge[];
  rewards: MissionRewards | null;
}) {
  const [paid, setPaid] = useState<ClaimedReward[]>([]);
  const known = challenges.flatMap((challenge) => {
    const text = challengeText(
      challenge.kind,
      challenge.goal,
      challenge.period,
      challenge.genre ?? null,
    );
    return text ? [{ ...challenge, text }] : [];
  });
  const owed = rewards?.owed.length ?? 0;
  if (!known.length && !owed && !paid.length) return null;
  return (
    <section
      aria-labelledby="missions-challenges"
      className="grid min-w-0 gap-3"
    >
      <h2 id="missions-challenges" className={sectionTitleClass}>
        {tri(lang, "Desafios", "Challenges", "Desafíos")}
      </h2>
      <p className="m-0 text-13 leading-5 text-dim">
        {tri(
          lang,
          "Um por semana e um por mês. Tudo o que você fez no período conta; participe para receber minérios quando completar.",
          "One a week and one a month. Everything you did in the period counts; join to earn minerals when you complete it.",
          "Uno por semana y uno por mes. Todo lo que hiciste en el período cuenta; participa para recibir minerales al completarlo.",
        )}
      </p>
      {rewards && (owed > 0 || paid.length > 0) && (
        <RewardsCard
          lang={lang}
          rewards={rewards}
          paid={paid}
          onPaid={setPaid}
        />
      )}
      <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2">
        {known.map((challenge) => (
          <ChallengeCard
            key={challenge.slug}
            lang={lang}
            challenge={challenge}
          />
        ))}
      </ul>
    </section>
  );
}

function ChallengeCard({
  lang,
  challenge,
}: {
  lang: UiLang;
  challenge: MissionChallenge & { text: { name: Tri; rule: Tri } };
}) {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  const [failure, setFailure] = useState<string | null>(null);
  const shown = Math.min(challenge.progress, challenge.goal);
  const reached = challenge.progress >= challenge.goal;
  const path = `/missions/challenges/${encodeURIComponent(challenge.slug)}`;

  function act(join: boolean) {
    setFailure(null);
    startTransition(async () => {
      try {
        if (join) await api.post(path);
        else await api.delete(path);
        router.refresh();
      } catch (error) {
        setFailure(failureText(lang, error));
      }
    });
  }

  const titleId = `challenge-${challenge.slug}`;
  return (
    <li
      data-challenge={challenge.slug}
      data-joined={challenge.joined || undefined}
      data-completed={challenge.completed || undefined}
      aria-labelledby={titleId}
      className={cn(
        missionsCardClass,
        "flex flex-col gap-3",
        challenge.completed && "border-success/30",
      )}
    >
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="grid min-w-0 gap-1">
          <p className={cn(eyebrowClass, "m-0")}>
            {challenge.period === "MONTH"
              ? tri(
                  lang,
                  "Desafio do mês",
                  "Monthly challenge",
                  "Desafío del mes",
                )
              : tri(
                  lang,
                  "Desafio da semana",
                  "Weekly challenge",
                  "Desafío de la semana",
                )}
          </p>
          <h3
            id={titleId}
            className="m-0 text-15 leading-5 font-semibold text-pretty text-fg"
          >
            {say(lang, challenge.text.name)}
          </h3>
        </div>
        {challenge.completed ? (
          <span className={statusPillClass({ tone: "success" })}>
            {tri(lang, "Completo", "Complete", "Completo")}
          </span>
        ) : challenge.joined ? (
          <span className={statusPillClass({ tone: "brand" })}>
            {tri(lang, "Participando", "Joined", "Participando")}
          </span>
        ) : null}
      </div>
      <p className="m-0 text-13 leading-5 text-pretty text-dim">
        {say(lang, challenge.text.rule)}
      </p>
      <div className="grid gap-1.5">
        <div className="flex items-baseline justify-between gap-3 text-12">
          <span className="font-semibold text-fg tabular-nums">
            {tri(
              lang,
              `${shown} de ${challenge.goal}`,
              `${shown} of ${challenge.goal}`,
              `${shown} de ${challenge.goal}`,
            )}
          </span>
          <span className="flex items-center gap-1 text-muted">
            <CalendarRange size={13} aria-hidden />
            {tri(
              lang,
              `até ${calendarDate(challenge.ends_on, lang, "dayMonth")}`,
              `until ${calendarDate(challenge.ends_on, lang, "dayMonth")}`,
              `hasta ${calendarDate(challenge.ends_on, lang, "dayMonth")}`,
            )}
          </span>
        </div>
        <div
          role="progressbar"
          aria-labelledby={titleId}
          aria-valuemin={0}
          aria-valuemax={challenge.goal}
          aria-valuenow={shown}
          className="h-1.5 overflow-hidden rounded-full bg-hover"
        >
          <span
            className={cn(
              "block h-full rounded-full",
              reached ? "bg-success" : "bg-brand",
            )}
            style={{ width: `${(shown / challenge.goal) * 100}%` }}
          />
        </div>
      </div>
      <div className="mt-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-line pt-3">
        <dl className="m-0 flex flex-wrap items-center gap-x-3 gap-y-1 text-12 text-muted">
          <div className="flex items-center gap-1">
            <dt>
              <Gem size={13} aria-hidden />
              <span className="sr-only">
                {tri(lang, "Prêmio", "Reward", "Premio")}
              </span>
            </dt>
            <dd className="m-0">{drawsText(lang, challenge.reward_draws)}</dd>
          </div>
          <div className="flex items-center gap-1">
            <dt>
              <Users size={13} aria-hidden />
              <span className="sr-only">{uiText(lang).people}</span>
            </dt>
            <dd className="m-0">
              {tri(
                lang,
                `${challenge.people.joined} participando, ${challenge.people.completed} ${challenge.people.completed === 1 ? "completou" : "completaram"}`,
                `${challenge.people.joined} joined, ${challenge.people.completed} completed`,
                `${challenge.people.joined} participando, ${challenge.people.completed} ${challenge.people.completed === 1 ? "completó" : "completaron"}`,
              )}
            </dd>
          </div>
        </dl>
        {!challenge.completed && (
          <button
            type="button"
            disabled={busy}
            onClick={() => act(!challenge.joined)}
            className={buttonClass({
              tone: challenge.joined ? "quiet" : "primary",
              size: "sm",
              className: "ml-auto",
            })}
            data-ui
          >
            {challenge.joined
              ? tri(lang, "Sair", "Leave", "Salir")
              : tri(lang, "Participar", "Join", "Participar")}
          </button>
        )}
      </div>
      {failure && (
        <p role="alert" className="m-0 text-12 text-danger">
          {failure}
        </p>
      )}
    </li>
  );
}

function waitText(lang: UiLang, rewards: MissionRewards) {
  if (rewards.waiting === "account_too_new" && rewards.available_at) {
    const when = localDate(rewards.available_at, lang, "dayMonth");
    return tri(
      lang,
      `Contas novas recebem prêmios depois de uma semana. Os seus ficam guardados, e você pode recebê-los a partir de ${when}.`,
      `New accounts are paid rewards once they are a week old. Yours are kept, and you can claim them from ${when}.`,
      `Las cuentas nuevas reciben premios al cumplir una semana. Los tuyos quedan guardados, y puedes recibirlos a partir del ${when}.`,
    );
  }
  if (rewards.waiting === "email_unverified")
    return tri(
      lang,
      "Confirme seu e-mail para receber. Até lá, eles ficam guardados.",
      "Confirm your email to receive them. Until then, they are kept.",
      "Confirma tu correo para recibirlos. Hasta entonces, quedan guardados.",
    );
  return tri(
    lang,
    "Uma conta suspensa não recebe prêmios.",
    "A suspended account is not paid rewards.",
    "Una cuenta suspendida no recibe premios.",
  );
}

/**
 * What was reached and not paid, with the button that pays it. What the
 * last claim paid is held by the section, so it is still said after the
 * page is read again and nothing is owed any more.
 */
function RewardsCard({
  lang,
  rewards,
  paid,
  onPaid,
}: {
  lang: UiLang;
  rewards: MissionRewards;
  paid: ClaimedReward[];
  onPaid: (paid: ClaimedReward[]) => void;
}) {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  const [failure, setFailure] = useState<string | null>(null);

  function claim() {
    setFailure(null);
    startTransition(async () => {
      try {
        const answer = await api.post<{ data: { paid: ClaimedReward[] } }>(
          "/missions/rewards",
        );
        onPaid(answer.data.paid);
        router.refresh();
      } catch (error) {
        setFailure(failureText(lang, error));
      }
    });
  }

  return (
    <div
      data-mission-rewards
      className={cn(
        missionsCardClass,
        "flex flex-col gap-3 border-brand/30 bg-brand-wash",
      )}
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span
            aria-hidden
            className="grid size-10 flex-none place-items-center rounded-10 border border-brand/25 bg-panel text-brand-bright"
          >
            <Trophy size={19} strokeWidth={1.9} />
          </span>
          <div className="grid min-w-0 gap-0.5">
            <h3 className="m-0 text-15 font-semibold text-fg">
              {rewards.ready > 0
                ? tri(
                    lang,
                    `${drawsText(lang, rewards.ready)} para receber`,
                    `${drawsText(lang, rewards.ready)} to receive`,
                    `${drawsText(lang, rewards.ready)} por recibir`,
                  )
                : tri(
                    lang,
                    "Prêmios recebidos",
                    "Rewards received",
                    "Premios recibidos",
                  )}
            </h3>
            {rewards.owed.length > 0 && (
              <p className="m-0 text-12 text-dim">
                {rewards.owed
                  .map((owed) =>
                    say(
                      lang,
                      rewardSourceText(owed.source, owed.mark, owed.period),
                    ),
                  )
                  .join(", ")}
              </p>
            )}
          </div>
        </div>
        {!rewards.waiting && rewards.ready > 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={claim}
            className={buttonClass({ tone: "primary", size: "md" })}
            data-ui
          >
            {tri(lang, "Receber", "Claim", "Recibir")}
          </button>
        )}
      </div>
      {rewards.waiting && rewards.ready > 0 && (
        <p className="m-0 text-13 leading-5 text-dim">
          {waitText(lang, rewards)}
        </p>
      )}
      {failure && (
        <p role="alert" className="m-0 text-12 text-danger">
          {failure}
        </p>
      )}
      <PaidList lang={lang} paid={paid} />
    </div>
  );
}

/** What the last claim paid, said once beside the button. */
function PaidList({ lang, paid }: { lang: UiLang; paid: ClaimedReward[] }) {
  return (
    <div role="status" className="contents">
      {paid.length > 0 && (
        <div className="grid gap-2 border-t border-brand/20 pt-3">
          <p className="m-0 text-13 font-semibold text-fg">
            {tri(lang, "Você recebeu", "You received", "Recibiste")}
          </p>
          <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
            {paid.map((draw) => (
              <li
                key={`${draw.reward_key}:${draw.draw}`}
                className="flex items-center gap-1.5 rounded-8 border border-line bg-panel px-2 py-1 text-13 text-fg"
              >
                <MineralArt
                  mineral={draw.mineral}
                  halo={false}
                  pixels={20}
                  className="size-5"
                />
                {mineralName(draw.mineral, lang)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
