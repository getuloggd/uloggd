import type {
  CanvasSection,
  FlowSection,
  LayoutSection,
  ProfileLayout,
} from "@/features/profile/layout/layout-blocks";

/**
 * The next document, reusing the previous one's objects wherever nothing
 * changed.
 *
 * The operations copy the whole document on every edit, which keeps them
 * simple and their inputs untouched, but leaves every block a new object.
 * The canvas memoises each block and each element by identity, so without
 * this a keystroke in one block's title would redraw every block on the
 * page. Blocks, elements, columns and sections that are equal to their
 * namesake in the previous document are swapped back for it; the result is
 * equal to `next` in every value.
 */
export function shareUnchanged(
  previous: ProfileLayout,
  next: ProfileLayout,
): ProfileLayout {
  if (previous === next) return next;
  const leaves = new Map<string, { value: unknown; json: string }>();
  const columns = new Map<string, FlowSection["columns"][number]>();
  const sections = new Map<string, LayoutSection>();
  for (const section of previous.sections) {
    sections.set(section.id, section);
    if (section.kind === "canvas") {
      for (const element of section.elements)
        leaves.set(element.id, {
          value: element,
          json: JSON.stringify(element),
        });
      continue;
    }
    for (const column of section.columns) {
      columns.set(column.id, column);
      for (const block of column.blocks)
        leaves.set(block.id, { value: block, json: JSON.stringify(block) });
    }
  }
  /** The previous object for a leaf that is equal in every value, else the new one. */
  const shareLeaf = <T extends { id: string }>(leaf: T): T => {
    const known = leaves.get(leaf.id);
    return known && known.json === JSON.stringify(leaf)
      ? (known.value as T)
      : leaf;
  };
  const sameJson = (a: unknown, b: unknown) =>
    JSON.stringify(a) === JSON.stringify(b);

  let sectionsChanged = previous.sections.length !== next.sections.length;
  const nextSections = next.sections.map((section, s) => {
    const before = sections.get(section.id);
    let shared: LayoutSection;
    if (section.kind === "canvas") {
      const was = before?.kind === "canvas" ? before : undefined;
      let elementsChanged =
        !was || was.elements.length !== section.elements.length;
      const nextElements = section.elements.map((element, e) => {
        const kept = shareLeaf(element);
        if (kept !== was?.elements[e]) elementsChanged = true;
        return kept;
      });
      const settingsSame =
        was !== undefined &&
        was.aspect === section.aspect &&
        was.phone === section.phone &&
        sameJson(was.background, section.background);
      shared =
        settingsSame && !elementsChanged && was
          ? was
          : ({ ...section, elements: nextElements } as CanvasSection);
    } else {
      const was = before?.kind === "flow" ? before : undefined;
      let columnsChanged = was?.columns.length !== section.columns.length;
      const nextColumns = section.columns.map((column, c) => {
        const beforeColumn = columns.get(column.id);
        let blocksChanged =
          !beforeColumn ||
          beforeColumn.span !== column.span ||
          beforeColumn.blocks.length !== column.blocks.length;
        const nextBlocks = column.blocks.map((block, b) => {
          const kept = shareLeaf(block);
          if (kept !== beforeColumn?.blocks[b]) blocksChanged = true;
          return kept;
        });
        const keptColumn =
          blocksChanged || !beforeColumn
            ? { ...column, blocks: nextBlocks }
            : beforeColumn;
        if (keptColumn !== was?.columns[c]) columnsChanged = true;
        return keptColumn;
      });
      const settingsSame =
        was !== undefined &&
        was.gap === section.gap &&
        was.tablet === section.tablet &&
        was.stackOrder === section.stackOrder &&
        was.surface === section.surface &&
        was.valign === section.valign &&
        sameJson(was.background, section.background);
      shared =
        settingsSame && !columnsChanged && was
          ? was
          : ({ ...section, columns: nextColumns } as FlowSection);
    }
    if (shared !== previous.sections[s]) sectionsChanged = true;
    return shared;
  });
  const pageSame =
    previous.page.width === next.page.width &&
    previous.page.density === next.page.density &&
    sameJson(previous.page.background, next.page.background);
  if (!sectionsChanged && pageSame && previous.schema === next.schema)
    return previous;
  return {
    ...next,
    page: pageSame ? previous.page : next.page,
    sections: nextSections,
  };
}
