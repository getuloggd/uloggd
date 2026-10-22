import { Sparkles } from "lucide-react";
import { IconTile } from "@/components/shared/page-sections";
import {
  levelPosition,
  type ProfileLevel,
} from "@/features/profile/profile-level";
import { MineralArt } from "@/features/wallet/components/mineral-art";
import {
  mineralName,
  mineralOdds,
  totalWeight,
  type MineralHolding,
} from "@/features/wallet/minerals";
import {
  oddsListClass,
  oddsRowClass,
  walletRailCardClass,
  walletRailTitleClass,
} from "@/features/wallet/wallet-classes";
import {
  drawPercent,
  formatOdds,
  oddsBarPercent,
} from "@/features/wallet/wallet-history";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/**
 * The next mineral: how near it is, and what it can be.
 *
 * How near is a percentage and a bar, read from the points the database
 * still keeps behind the scenes (`levelPosition`, the exact total, in whole
 * tenths), with one sentence on what counts. No points and no level: the
 * site stopped showing them (2026-10-21) and a draw is all they buy. It
 * said "7,9 XP para o nível 3" until then. The sentence speaks to the
 * wallet's owner and about them to a visitor, for whom "deixam o próximo
 * mais perto" read as advice about a wallet that is not theirs.
 *
 * What is the chance of each mineral, from the weights the database draws
 * with (`mineralOdds`), as the list statistics draw a breakdown: one accent
 * bar per mineral from one baseline, against the likeliest, the figure at
 * its end. They were a chip on each card, at 11px, "8.0%" in Portuguese.
 * Without a standing only the chances show, under their own title.
 */
export function NextDraw({
  lang,
  standing,
  holdings,
  own = false,
  className,
}: {
  lang: UiLang;
  /** Only for how near the next draw is; nothing of it is shown. */
  standing: ProfileLevel | null;
  /** The reader's own wallet, which the sentence on what counts speaks to. */
  own?: boolean;
  /** The wallet's six slots, for the chances; left out, only the progress. */
  holdings?: MineralHolding[];
  className?: string;
}) {
  const percent = standing ? drawPercent(levelPosition(standing)) : null;
  return (
    <section
      className={cn(walletRailCardClass, className)}
      aria-labelledby={percent === null ? "wallet-odds" : "wallet-next-draw"}
    >
      {percent !== null && (
        <>
          <div className="flex min-w-0 items-center gap-3">
            <IconTile icon={Sparkles} />
            <div className="grid min-w-0 gap-0.5">
              <h2 id="wallet-next-draw" className={walletRailTitleClass}>
                {tri(
                  lang,
                  "Próximo minério",
                  "Next mineral",
                  "Próximo mineral",
                )}
              </h2>
              <p className="m-0 text-12 leading-normal text-muted tabular-nums">
                {tri(
                  lang,
                  `${percent}% do caminho`,
                  `${percent}% of the way`,
                  `${percent}% del camino`,
                )}
              </p>
            </div>
          </div>
          <DrawBar lang={lang} percent={percent} />
          <p className="m-0 mt-2.5 text-12 leading-normal text-pretty text-muted">
            {own
              ? tri(
                  lang,
                  "Jogos na biblioteca, sessões, avaliações, listas, jornadas, publicações na galeria e comentários deixam o próximo mais perto.",
                  "Games in the library, sessions, reviews, lists, journeys, gallery posts and comments bring the next one closer.",
                  "Los juegos de la biblioteca, las sesiones, reseñas, listas, recorridos, publicaciones en la galería y comentarios acercan el próximo.",
                )
              : tri(
                  lang,
                  "Os jogos, sessões, avaliações, listas, jornadas, publicações na galeria e comentários desta pessoa deixam o próximo mais perto.",
                  "Their games, sessions, reviews, lists, journeys, gallery posts and comments bring the next one closer.",
                  "Los juegos, sesiones, reseñas, listas, recorridos, publicaciones en la galería y comentarios de esta persona acercan el próximo.",
                )}
          </p>
        </>
      )}
      {holdings && holdings.length > 0 && (
        <DrawOdds lang={lang} holdings={holdings} titled={percent === null} />
      )}
    </section>
  );
}

/**
 * The bar: its track `--shell-line-strong`, its fill the bright accent; the
 * inset well the wallet's bar used all but disappeared on onyx's panel.
 * Drawn at its value: nothing fills as the card around it opens. Read out
 * as the percentage, the only figure the card shows.
 */
function DrawBar({ lang, percent }: { lang: UiLang; percent: number }) {
  return (
    <div
      className="mt-3.5 h-2 overflow-hidden rounded-full bg-line-strong"
      role="progressbar"
      aria-label={tri(
        lang,
        "Progresso até o próximo minério",
        "Progress to the next mineral",
        "Progreso hasta el próximo mineral",
      )}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-valuetext={`${percent}%`}
    >
      <div
        className="h-full rounded-full bg-brand-bright"
        style={{ width: `${percent}%` }}
      />
    </div>
  );
}

function DrawOdds({
  lang,
  holdings,
  titled,
}: {
  lang: UiLang;
  holdings: MineralHolding[];
  /** The card's only part, so its title is the card's. */
  titled: boolean;
}) {
  const total = totalWeight(holdings);
  const rows = [...holdings]
    .sort((a, b) => a.rank - b.rank)
    .map((holding) => ({
      holding,
      odds: mineralOdds(holding.weight, total),
    }));
  const peak = Math.max(0, ...rows.map((row) => row.odds));
  const title = tri(
    lang,
    "Chance em cada sorteio",
    "Odds in each draw",
    "Probabilidad en cada sorteo",
  );
  return (
    <div className={titled ? undefined : "mt-4 border-t border-line pt-3.5"}>
      {titled ? (
        <h2 id="wallet-odds" className={walletRailTitleClass}>
          {title}
        </h2>
      ) : (
        <h3 className="m-0 text-12 leading-normal font-semibold text-dim">
          {title}
        </h3>
      )}
      <ol className={cn(oddsListClass, "mt-2.5")}>
        {rows.map(({ holding, odds }) => (
          <li key={holding.mineral} className={oddsRowClass}>
            <MineralArt
              mineral={holding.mineral}
              className="size-5"
              halo={false}
              pixels={20}
            />
            <span className="text-12 leading-normal whitespace-nowrap text-fg">
              {mineralName(holding.mineral, lang)}
            </span>
            <span aria-hidden className="block min-w-0">
              <span
                className="block h-2 rounded-r-4 bg-brand-bright"
                style={{ width: `${oddsBarPercent(odds, peak)}%` }}
              />
            </span>
            <b className="text-right text-12 leading-normal font-[620] text-fg tabular-nums">
              {formatOdds(odds, lang)}
            </b>
          </li>
        ))}
      </ol>
    </div>
  );
}
