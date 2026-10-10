import type { ProfileLayout } from "@/features/profile/layout/layout-blocks";

/**
 * The next document, reusing the previous one's objects wherever nothing
 * changed.
 *
 * The operations copy the whole document on every edit, which keeps them
 * simple and their inputs untouched, but leaves every block a new object.
 * The canvas memoises each block by identity, so without this a keystroke in
 * one block's title would redraw every block on the page. Blocks, columns and
 * sections that are equal to their namesake in the previous document are
 * swapped back for it; the result is equal to `next` in every value.
 */
export function shareUnchanged(
  previous: ProfileLayout,
  next: ProfileLayout,
): ProfileLayout {
  if (previous === next) return next;
  const blocks = new Map<string, { value: unknown; json: string }>();
  const columns = new Map<string, unknown>();
  const sections = new Map<string, unknown>();
  for (const section of previous.sections) {
    sections.set(section.id, section);
    for (const column of section.columns) {
      columns.set(column.id, column);
      for (const block of column.blocks)
        blocks.set(block.id, { value: block, json: JSON.stringify(block) });
    }
  }
  let sectionsChanged = previous.sections.length !== next.sections.length;
  const nextSections = next.sections.map((section, s) => {
    let columnsChanged =
      (sections.get(section.id) as typeof section | undefined)?.columns
        .length !== section.columns.length;
    const nextColumns = section.columns.map((column, c) => {
      const before = columns.get(column.id) as typeof column | undefined;
      let blocksChanged =
        !before ||
        before.span !== column.span ||
        before.blocks.length !== column.blocks.length;
      const nextBlocks = column.blocks.map((block, b) => {
        const known = blocks.get(block.id);
        const shared =
          known && known.json === JSON.stringify(block)
            ? (known.value as typeof block)
            : block;
        if (shared !== before?.blocks[b]) blocksChanged = true;
        return shared;
      });
      const shared =
        blocksChanged || !before ? { ...column, blocks: nextBlocks } : before;
      if (
        shared !==
        (sections.get(section.id) as typeof section | undefined)?.columns[c]
      )
        columnsChanged = true;
      return shared;
    });
    const before = sections.get(section.id) as typeof section | undefined;
    const settingsSame =
      before !== undefined &&
      before.gap === section.gap &&
      before.tablet === section.tablet &&
      before.stackOrder === section.stackOrder &&
      before.surface === section.surface &&
      before.valign === section.valign;
    const shared =
      settingsSame && !columnsChanged && before
        ? before
        : { ...section, columns: nextColumns };
    if (shared !== previous.sections[s]) sectionsChanged = true;
    return shared;
  });
  const pageSame =
    previous.page.width === next.page.width &&
    previous.page.density === next.page.density;
  if (!sectionsChanged && pageSame && previous.schema === next.schema)
    return previous;
  return {
    ...next,
    page: pageSame ? previous.page : next.page,
    sections: nextSections,
  };
}
