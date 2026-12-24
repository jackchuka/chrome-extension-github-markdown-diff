import { ALIKE, align, type Pair } from "../diff/align";
import { similarity } from "../diff/words";
import { isAddition, lineText, removedLine, unchangedLine } from "../github/diff-table";
import type { Block } from "../markdown/blocks";

/** A block of the new version and the rows of its lines that the diff shows. */
export interface Placement {
  block: Block;
  rows: HTMLTableRowElement[];
  /** One-based file line of the block's first source line. */
  line: number;
}

interface Described {
  index: number;
  tag: string;
  text: string;
}

interface OldBlock extends Described {
  block: Block;
  rows: HTMLTableRowElement[];
}

interface NewBlock extends Described {
  placement: Placement;
  /** Old lines that the diff keeps in the block. */
  kept: number[];
}

export type Change = Pair<{ block: Block; rows: HTMLTableRowElement[] }, Placement>;

const holds = ({ start, end }: Block, line: number) => line > start && line <= end;

function describe(html: string): { tag: string; text: string } {
  const template = document.createElement("template");
  template.innerHTML = html;
  const tag = template.content.firstElementChild?.tagName ?? "";
  return {
    tag: /^H\d$/.test(tag) ? "H" : tag === "OL" ? "UL" : tag,
    text: template.content.textContent ?? "",
  };
}

/** Two versions of one block share a line the diff keeps, or are of one kind and alike. */
function score(old: OldBlock, now: NewBlock): number {
  if (old.tag !== now.tag) return 0;
  if (now.kept.some((line) => holds(old.block, line))) return 2;
  const alike = similarity(old.text, now.text);
  return alike >= ALIKE ? alike : 0;
}

/**
 * Tells which block of the old version became which of the new one. The rows
 * of a diff do not: they put lines side by side, or one after the other, that
 * have nothing in common. Only blocks between the same untouched ones can be
 * versions of each other. Untouched blocks are left out.
 */
export function matchBlocks(
  allRows: HTMLTableRowElement[],
  placements: Placement[],
  oldBlocks: Block[],
): Change[] {
  const indexOf = new Map(allRows.map((row, index) => [row, index]));
  const removedAt = new Map<number, HTMLTableRowElement>();
  for (const row of allRows) {
    const removed = removedLine(row);
    if (removed) removedAt.set(removed.line, row);
  }

  const olds: OldBlock[] = [];
  for (const block of oldBlocks) {
    const rows: HTMLTableRowElement[] = [];
    for (let line = block.start + 1; line <= block.end; line++) {
      const row = removedAt.get(line);
      if (row) rows.push(row);
    }
    if (rows.length > 0)
      olds.push({ block, rows, index: indexOf.get(rows[0]!)!, ...describe(block.html) });
  }

  const news: NewBlock[] = [];
  const untouched: number[] = [];
  for (const placement of placements) {
    const { rows, block } = placement;
    // A lone closing fence or a blank line that two blocks share says nothing.
    const kept = rows
      .filter((row) => /[\p{L}\p{N}]/u.test(lineText(row) ?? ""))
      .map(unchangedLine)
      .filter((line) => line !== null);
    const index = indexOf.get(rows[0]!)!;
    if (rows.some(isAddition) || olds.some((old) => kept.some((line) => holds(old.block, line))))
      news.push({ placement, kept, index, ...describe(block.html) });
    else untouched.push(index);
  }

  const region = ({ index }: Described) => untouched.filter((other) => other < index).length;
  const [oldRegions, newRegions] = [Map.groupBy(olds, region), Map.groupBy(news, region)];
  return [...Array(untouched.length + 1).keys()].flatMap((key) =>
    align(oldRegions.get(key) ?? [], newRegions.get(key) ?? [], score).map(
      ([old, now]) => [old, now?.placement ?? null] as Change,
    ),
  );
}
