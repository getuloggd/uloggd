import { Suspense } from "react";
import { Ban } from "lucide-react";
import { ServerReadError } from "@/components/ui/server-read-error";
import { blockedLayout } from "@/features/profile/layout/blocked-layout";
import {
  BLOCKS,
  type BlockType,
  type ProfileBlock,
  type ProfileLayout,
} from "@/features/profile/layout/layout-blocks";
import { resolveSectionGrid } from "@/features/profile/layout/profile-layout";
import { readBlock } from "@/features/profile/server/profile-layout-data";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import {
  blockRequests,
  shapeBlockData,
  type BlockDataMap,
  type ProfileBundle,
} from "@/features/profile/layout/block-data";
import { BlockSkeleton } from "./block-skeletons";
import type { BlockPlacement, BlockSlots } from "./block-types";
import { BlockView } from "./block-views";
import { LayoutLoadingStatus } from "./layout-loading-status";
import {
  LayoutBlockFrame,
  LayoutColumn,
  LayoutPage,
  LayoutSection,
  drawnBlockPlacement,
} from "./layout-grid";

/**
 * The public profile, drawn from its layout document.
 *
 * Server only: it reads each block's data through the server's API client,
 * one Suspense boundary per block so a slow read holds back its own block
 * and nothing else. Blocks that read nothing (the header, the shortcuts, a
 * heading) draw in the first pass. A block whose data turns out to be empty
 * is left out entirely, frame included, so it leaves no gap behind.
 *
 * A waiting block's frame is marked busy and its placeholder says nothing;
 * the layout announces once that it is loading (`LayoutLoadingStatus`), not
 * once per block.
 */

type Shared = {
  bundle: ProfileBundle;
  lang: UiLang;
  slots?: BlockSlots;
};

function BlockedNotice({ bundle, lang }: Pick<Shared, "bundle" | "lang">) {
  return (
    <section className="profile-blocked-notice">
      <Ban size={22} />
      <div>
        <h2>
          {tri(
            lang,
            "Interação indisponível",
            "Interaction unavailable",
            "Interacción no disponible",
          )}
        </h2>
        <p>
          {bundle.viewerBlocked
            ? tri(
                lang,
                "Você bloqueou esta conta. Desbloqueie para voltar a ver e interagir com o conteúdo.",
                "You blocked this account. Unblock it to see and interact with its content again.",
                "Bloqueaste esta cuenta. Desbloquéala para volver a ver su contenido e interactuar.",
              )
            : tri(
                lang,
                "Não é possível visualizar ou interagir com o conteúdo desta conta.",
                "You cannot view or interact with this account's content.",
                "No puedes ver ni interactuar con el contenido de esta cuenta.",
              )}
        </p>
      </div>
    </section>
  );
}

function Framed<T extends BlockType>({
  block,
  data,
  placement,
  ...shared
}: Shared & {
  block: Extract<ProfileBlock, { type: T }>;
  data: BlockDataMap[T];
  placement: BlockPlacement;
}) {
  return (
    <LayoutBlockFrame block={block}>
      <BlockView block={block} data={data} placement={placement} {...shared} />
    </LayoutBlockFrame>
  );
}

async function LoadedBlock({
  block,
  placement,
  ...shared
}: Shared & { block: ProfileBlock; placement: BlockPlacement }) {
  let data: BlockDataMap[BlockType] | null;
  try {
    data = await readBlock(block, shared.bundle);
  } catch (error) {
    console.error(`[profile-layout] the ${block.type} block failed`, error);
    const index = shared.lang === "pt-BR" ? 0 : shared.lang === "es" ? 2 : 1;
    return (
      <LayoutBlockFrame block={block}>
        <ServerReadError
          lang={shared.lang}
          what={BLOCKS[block.type].name[index].toLowerCase()}
        />
      </LayoutBlockFrame>
    );
  }
  if (data === null) return null;
  return <Framed block={block} data={data} placement={placement} {...shared} />;
}

function LayoutBlock({
  block,
  placement,
  ...shared
}: Shared & { block: ProfileBlock; placement: BlockPlacement }) {
  if (!Object.keys(blockRequests(block, shared.bundle)).length) {
    const data = shapeBlockData(block, {}, shared.bundle);
    return data === null ? null : (
      <Framed block={block} data={data} placement={placement} {...shared} />
    );
  }
  const skeleton = <BlockSkeleton block={block} lang={shared.lang} />;
  return (
    <Suspense
      fallback={
        <LayoutBlockFrame block={block} aria-busy="true">
          {skeleton}
        </LayoutBlockFrame>
      }
    >
      <LoadedBlock block={block} placement={placement} {...shared} />
    </Suspense>
  );
}

export function ProfileLayoutRenderer({
  layout,
  ...shared
}: Shared & { layout: ProfileLayout }) {
  const blocked = shared.bundle.interactionBlocked;
  const shown = blocked ? blockedLayout(layout) : layout;
  return (
    <LayoutPage page={layout.page}>
      <LayoutLoadingStatus lang={shared.lang} />
      {shown.sections.map((section) => {
        const placements = resolveSectionGrid(section);
        return (
          <LayoutSection key={section.id} section={section}>
            {section.columns.map((column, index) => (
              <LayoutColumn
                key={column.id}
                section={section}
                placement={placements[index]}
              >
                {column.blocks.map((block) => (
                  <LayoutBlock
                    key={block.id}
                    block={block}
                    // The banner's place is decided on the whole layout,
                    // as the page decided whether it owns the top.
                    placement={drawnBlockPlacement(shown, layout, block.id)}
                    {...shared}
                  />
                ))}
              </LayoutColumn>
            ))}
          </LayoutSection>
        );
      })}
      {blocked && <BlockedNotice bundle={shared.bundle} lang={shared.lang} />}
    </LayoutPage>
  );
}
