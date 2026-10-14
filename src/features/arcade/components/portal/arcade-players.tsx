"use client";

import Link from "next/link";
import { RelativeTime } from "@/components/shared/relative-time";
import type { ArcadeOwnerView } from "@/features/arcade/contracts";
import { portalCard } from "@/features/developers/components/portal/portal-ui";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { asciiUrl } from "../moderation/arcade-labels";

/**
 * Dados dos jogadores: the deliveries to the data events URL. When a player
 * revokes, forgets the game, changes the nickname or deletes the account,
 * uloggd tells the game's server so it can do the same (LGPD art. 18 §6).
 * Deliveries are retried for seven days; what is still waiting and what gave
 * up are counted here, and the owner gets one email a day while any fail.
 */
export function ArcadePlayers({
  lang,
  app,
}: {
  lang: UiLang;
  app: ArcadeOwnerView;
}) {
  const { pending, failed, oldest_pending_at: oldest } = app.data_events;
  const live = app.releases.find((one) => one.id === app.live_release_id);
  const url =
    live?.data_events_url ??
    app.releases.find((one) => one.status === "approved" && one.data_events_url)
      ?.data_events_url ??
    null;
  const t = (pt: string, en: string, es: string) => tri(lang, pt, en, es);

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <section
          className={cn(portalCard, "flex flex-col gap-2 p-5 sm:p-6")}
          data-data-events="pending"
        >
          <h2 className="text-13 font-semibold text-dim">
            {t("Na fila", "Pending", "En cola")}
          </h2>
          <p className="text-[clamp(1.75rem,4vw,2.25rem)] leading-none font-[740] tracking-[-0.03em] text-fg tabular-nums">
            {pending.toLocaleString(lang)}
          </p>
          <p className="text-13 leading-relaxed text-dim">
            {oldest ? (
              <>
                {t(
                  "O mais antigo chegou ",
                  "The oldest arrived ",
                  "El más antiguo llegó ",
                )}
                <RelativeTime value={oldest} lang={lang} />.
              </>
            ) : (
              t(
                "Nada esperando entrega.",
                "Nothing waiting to be delivered.",
                "Nada esperando entrega.",
              )
            )}
          </p>
        </section>
        <section
          className={cn(
            portalCard,
            "flex flex-col gap-2 p-5 sm:p-6",
            failed > 0 && "border-danger/40",
          )}
          data-data-events="failed"
        >
          <h2 className="text-13 font-semibold text-dim">
            {t("Com falha", "Failed", "Con fallo")}
          </h2>
          <p
            className={cn(
              "text-[clamp(1.75rem,4vw,2.25rem)] leading-none font-[740] tracking-[-0.03em] tabular-nums",
              failed > 0 ? "text-danger" : "text-fg",
            )}
          >
            {failed.toLocaleString(lang)}
          </p>
          <p className="text-13 leading-relaxed text-dim">
            {failed > 0
              ? t(
                  "Estes não foram entregues em sete dias de tentativas. Confira se a URL responde 2xx em até 5 segundos.",
                  "These were not delivered after seven days of retries. Check that the URL answers 2xx within 5 seconds.",
                  "Estos no se entregaron tras siete días de reintentos. Comprueba que la URL responde 2xx en menos de 5 segundos.",
                )
              : t(
                  "Nenhuma entrega desistida.",
                  "No delivery gave up.",
                  "Ninguna entrega abandonada.",
                )}
          </p>
        </section>
      </div>

      <section className={cn(portalCard, "flex flex-col gap-3 p-5 sm:p-6")}>
        <h2 className="text-17 font-semibold text-fg">
          {t("Para onde vão", "Where they go", "Adónde van")}
        </h2>
        {url ? (
          <code className="rounded-10 border border-line bg-inset px-3.5 py-2.5 font-mono text-12 break-all text-fg">
            {asciiUrl(url)}
          </code>
        ) : (
          <p className="text-13 leading-relaxed text-dim">
            {t(
              "Nenhum lançamento aprovado tem uma URL de eventos de dados. Ela é obrigatória quando o jogo pede para saber quem o jogador é.",
              "No approved release has a data events URL. It is required when the game asks to know who the player is.",
              "Ningún lanzamiento aprobado tiene una URL de eventos de datos. Es obligatoria cuando el juego pide saber quién es el jugador.",
            )}
          </p>
        )}
        <p className="text-13 leading-relaxed text-dim">
          {t(
            "Cada evento é um POST com um token assinado pelo uloggd: jogador revogou, esqueceu o jogo, mudou o apelido ou apagou a conta. Os termos pedem que você aja sobre cada um em até 15 dias.",
            "Each event is a POST carrying a token uloggd signed: a player revoked, forgot the game, changed the nickname or deleted the account. The terms ask you to act on each within 15 days.",
            "Cada evento es un POST con un token firmado por uloggd: un jugador revocó, olvidó el juego, cambió el apodo o borró la cuenta. Los términos piden que actúes sobre cada uno en 15 días.",
          )}{" "}
          <Link
            href={`/${lang}/developers/docs/arcade/data-events`}
            className="font-semibold text-brand-bright no-underline hover:underline"
            data-ui
          >
            {t("Como receber", "How to receive them", "Cómo recibirlos")}
          </Link>
        </p>
      </section>
    </div>
  );
}
