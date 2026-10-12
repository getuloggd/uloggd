import { Suspense } from "react";
import { Ban } from "lucide-react";
import { ServerReadError } from "@/components/ui/server-read-error";
import { blockedLayout } from "@/features/profile/layout/blocked-layout";
import {
  BLOCKS,
  type BlockType,
  type CanvasElement,
  type CanvasSection,
  type ElementOf,
  type ProfileBlock,
  type ProfileLayout,
} from "@/features/profile/layout/layout-blocks";
import { stackOrder } from "@/features/profile/layout/layout-canvas";
import { resolveSectionGrid } from "@/features/profile/layout/profile-layout";
import {
  readBlock,
  readBlockRequest,
  readElement,
} from "@/features/profile/server/profile-layout-data";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import {
  blockRequests,
  elementIsEmpty,
  elementRequests,
  naturalSize,
  resolveLayoutBackgrounds,
  shapeBlockData,
  shapeElementData,
  type BlockDataMap,
  type LayoutMediaMap,
  type ProfileBundle,
  type ResolvedImage,
} from "@/features/profile/layout/block-data";
import { BlockSkeleton, ElementSkeleton } from "./block-skeletons";
import type { BlockPlacement, BlockSlots } from "./block-types";
import { BlockView } from "./block-views";
import { ImageElement, ShapeElement, TextElement } from "./canvas-elements";
import { LayoutLoadingStatus } from "./layout-loading-status";
import {
  CanvasElementFrame,
  EMBEDDED_PLACEMENT,
  LayoutBlockFrame,
  LayoutCanvas,
  LayoutColumn,
  LayoutPage,
  EMBEDDED_FRAME_CLASS,
  LayoutSection,
  canvasBlockClass,
  drawnBlockPlacement,
  type ResolvedImages,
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
 * A canvas is drawn the same way, element by element: a text and a shape at
 * once, an image behind its own boundary while its source is read, a block
 * element exactly as the same block in a column, clipped to its box. An
 * image without a source (a template's placeholder the owner has not filled)
 * is not drawn at all. Backgrounds are resolved before the first pass, in
 * one read for the whole document, because a frame cannot wait on a read of
 * its own without holding back what it frames.
 *
 * A waiting block's frame is marked busy and its placeholder says nothing;
 * the layout announces once that it is loading (`LayoutLoadingStatus`), not
 * once per block.
 */

type Shared = {
  bundle: ProfileBundle;
  lang: UiLang;
  slots?: BlockSlots;
  images?: ResolvedImages;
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
  frameClassName,
  ...shared
}: Shared & {
  block: Extract<ProfileBlock, { type: T }>;
  data: BlockDataMap[T];
  placement: BlockPlacement;
  frameClassName?: string;
}) {
  return (
    <LayoutBlockFrame
      block={block}
      images={shared.images}
      className={frameClassName}
    >
      <BlockView block={block} data={data} placement={placement} {...shared} />
    </LayoutBlockFrame>
  );
}

async function LoadedBlock({
  block,
  placement,
  frameClassName,
  ...shared
}: Shared & {
  block: ProfileBlock;
  placement: BlockPlacement;
  frameClassName?: string;
}) {
  let data: BlockDataMap[BlockType] | null;
  try {
    data = await readBlock(block, shared.bundle);
  } catch (error) {
    console.error(`[profile-layout] the ${block.type} block failed`, error);
    const index = shared.lang === "pt-BR" ? 0 : shared.lang === "es" ? 2 : 1;
    return (
      <LayoutBlockFrame
        block={block}
        images={shared.images}
        className={frameClassName}
      >
        <ServerReadError
          lang={shared.lang}
          what={BLOCKS[block.type].name[index].toLowerCase()}
        />
      </LayoutBlockFrame>
    );
  }
  if (data === null) return null;
  return (
    <Framed
      block={block}
      data={data}
      placement={placement}
      frameClassName={frameClassName}
      {...shared}
    />
  );
}

function LayoutBlock({
  block,
  placement,
  frameClassName,
  ...shared
}: Shared & {
  block: ProfileBlock;
  placement: BlockPlacement;
  /** For a block embedded in a canvas: its frame fills the element's box. */
  frameClassName?: string;
}) {
  if (!Object.keys(blockRequests(block, shared.bundle)).length) {
    const data = shapeBlockData(block, {}, shared.bundle);
    return data === null ? null : (
      <Framed
        block={block}
        data={data}
        placement={placement}
        frameClassName={frameClassName}
        {...shared}
      />
    );
  }
  const skeleton = <BlockSkeleton block={block} lang={shared.lang} />;
  return (
    <Suspense
      fallback={
        <LayoutBlockFrame
          block={block}
          images={shared.images}
          className={frameClassName}
          aria-busy="true"
        >
          {skeleton}
        </LayoutBlockFrame>
      }
    >
      <LoadedBlock
        block={block}
        placement={placement}
        frameClassName={frameClassName}
        {...shared}
      />
    </Suspense>
  );
}

async function LoadedImageElement({
  element,
  section,
  order,
  ...shared
}: Shared & {
  element: ElementOf<"image">;
  section: CanvasSection;
  order?: number;
}) {
  // Image reads are optional: a capture that is gone is an element with
  // nothing to show, never a canvas that fails.
  const data = (await readElement(
    element,
    shared.bundle,
  )) as ResolvedImage | null;
  if (data === null) return null;
  return (
    <CanvasElementFrame
      element={element}
      aspect={section.aspect}
      phone={section.phone}
      natural={naturalSize(data)}
      order={order}
    >
      <ImageElement element={element} data={data} lang={shared.lang} />
    </CanvasElementFrame>
  );
}

function LayoutElement({
  element,
  section,
  order,
  ...shared
}: Shared & {
  element: CanvasElement;
  section: CanvasSection;
  /** Its place in the phone's stacked column (`stackOrder`). */
  order?: number;
}) {
  if (elementIsEmpty(element)) return null;
  const frame = {
    element,
    aspect: section.aspect,
    phone: section.phone,
    order,
  };
  switch (element.type) {
    case "shape":
      return (
        <CanvasElementFrame {...frame} aria-hidden>
          <ShapeElement element={element} />
        </CanvasElementFrame>
      );
    case "text": {
      const data = shapeElementData(element, {}, shared.bundle);
      return data === null ? null : (
        <CanvasElementFrame {...frame}>
          <TextElement element={element} data={data} phone={section.phone} />
        </CanvasElementFrame>
      );
    }
    case "block":
      // Laid out at the reference width and scaled with the canvas, like
      // a text, so it fills its box the same way at every width; its frame
      // fills the box, its content from the top, clipped, as it always did.
      return (
        <CanvasElementFrame {...frame}>
          <div className={canvasBlockClass(section.phone)}>
            <LayoutBlock
              block={element.config.block}
              placement={EMBEDDED_PLACEMENT}
              frameClassName={EMBEDDED_FRAME_CLASS}
              {...shared}
            />
          </div>
        </CanvasElementFrame>
      );
    case "image": {
      if (!Object.keys(elementRequests(element, shared.bundle)).length) {
        const data = shapeElementData(element, {}, shared.bundle);
        return data === null ? null : (
          <CanvasElementFrame {...frame} natural={naturalSize(data)}>
            <ImageElement element={element} data={data} lang={shared.lang} />
          </CanvasElementFrame>
        );
      }
      return (
        <Suspense
          fallback={
            <CanvasElementFrame {...frame} aria-busy="true">
              <ElementSkeleton />
            </CanvasElementFrame>
          }
        >
          <LoadedImageElement
            element={element}
            section={section}
            order={order}
            {...shared}
          />
        </Suspense>
      );
    }
  }
}

export async function ProfileLayoutRenderer({
  layout,
  media,
  ...given
}: Omit<Shared, "images"> & {
  layout: ProfileLayout;
  /** The layout media the read resolved, from `readProfileLayout`. */
  media?: LayoutMediaMap;
}) {
  const bundle = media ? { ...given.bundle, layoutMedia: media } : given.bundle;
  const images = await resolveLayoutBackgrounds(
    layout,
    bundle,
    readBlockRequest,
  );
  const shared: Shared = { ...given, bundle, images };
  const blocked = bundle.interactionBlocked;
  const shown = blocked ? blockedLayout(layout) : layout;
  return (
    <LayoutPage images={images} page={layout.page}>
      <LayoutLoadingStatus lang={shared.lang} />
      {shown.sections.map((section) => {
        if (section.kind === "canvas") {
          const order =
            section.phone === "stack" ? stackOrder(section.elements) : null;
          return (
            <LayoutCanvas key={section.id} section={section} images={images}>
              {section.elements.map((element) => (
                <LayoutElement
                  key={element.id}
                  element={element}
                  section={section}
                  order={order?.get(element.id)}
                  {...shared}
                />
              ))}
            </LayoutCanvas>
          );
        }
        const placements = resolveSectionGrid(section);
        return (
          <LayoutSection key={section.id} section={section} images={images}>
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
