import { Sparkles } from "lucide-react";
import { IconTile } from "@/components/shared/page-sections";
import {
  LevelBar,
  levelRemainingText,
} from "@/features/profile/components/level-progress";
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
import { formatOdds, oddsBarPercent } from "@/features/wallet/wallet-history";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/**
 * The next draw: when it comes, and what it can bring.
 *
 * When is the level dialogs' bar and sentence (`level-progress.tsx`), read
 * from the same exact total. It said "0 / 8 XP" here, from the floored
 * total, while the dialog that opened on reaching the level said "0,1 / 8".
 * The title does not name the level: the sentence under it does ("7,9 XP
 * para o nível 3"), and saying it twice read as a stutter.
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
  className,
}: {
  lang: UiLang;
  standing: ProfileLevel | null;
  /** The wallet's six slots, for the chances; left out, only the level. */
  holdings?: MineralHolding[];
  className?: string;
}) {
  const position = standing ? levelPosition(standing) : null;
  return (
    <section
      className={cn(walletRailCardClass, className)}
      aria-labelledby={position ? "wallet-next-draw" : "wallet-odds"}
    >
      {position && (
        <>
          <div className="flex min-w-0 items-center gap-3">
            <IconTile icon={Sparkles} />
            <div className="grid min-w-0 gap-0.5">
              <h2 id="wallet-next-draw" className={walletRailTitleClass}>
                {tri(lang, "Próximo sorteio", "Next draw", "Próximo sorteo")}
              </h2>
              <p className="m-0 text-12 leading-normal text-muted tabular-nums">
                {levelRemainingText(lang, position)}
              </p>
            </div>
          </div>
          <div className="mt-3.5">
            <LevelBar lang={lang} position={position} />
          </div>
        </>
      )}
      {holdings && holdings.length > 0 && (
        <DrawOdds lang={lang} holdings={holdings} titled={!position} />
      )}
    </section>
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
