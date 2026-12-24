import {
  TABLE,
  collectSegments,
  comparedCommits,
  isAddition,
  lineNumber,
  lineText,
  removedLine,
  repository,
  textCell,
  unchangedLine,
  type Segment,
  type Side,
} from "../github/diff-table";
import { toBlocks, type Block } from "../markdown/blocks";
import { createBlockRow, type Previous } from "./block-row";
import { drawDiagrams } from "./diagrams";
import { loadSource } from "./source";
import type { UrlContext } from "./urls";

/** Left edge of the rendered text inside a block row, which native comment threads are aligned to. */
const TEXT_INSET = 104;

/**
 * Identifies this content script instance. After the extension updates, a new
 * instance is injected next to the old one; ownership lets each of them undo
 * only its own changes.
 */
export const INSTANCE = Math.random().toString(36).slice(2);

/** Restores a diff table to the way GitHub rendered it. */
export function resetTable(table: HTMLTableElement): void {
  table.querySelectorAll(":scope > tbody > tr[data-mdr-block]").forEach((row) => row.remove());
  table
    .querySelectorAll(":scope > tbody > tr[data-mdr-src], :scope > tbody > tr[data-mdr-deleted]")
    .forEach((row) => {
      row.removeAttribute("data-mdr-src");
      row.removeAttribute("data-mdr-deleted");
    });
  table.removeAttribute("data-mdr");
  table.removeAttribute("data-mdr-owner");
  table.style.removeProperty("--mdr-shift");
  table.style.removeProperty("--mdr-shift-left");
  table.style.removeProperty("--mdr-width");
}

/**
 * Undoes this instance's changes to the page, or with `everyone`, the changes
 * left behind by any earlier instance, including versions without ownership.
 */
export function resetPage(everyone = false): void {
  const tables = everyone
    ? `${TABLE}[data-mdr], ${TABLE}[data-mdr-owner], ${TABLE}:has(> tbody > tr[data-mdr-block])`
    : `${TABLE}[data-mdr-owner="${INSTANCE}"]`;
  document.querySelectorAll<HTMLTableElement>(tables).forEach(resetTable);
  const toggles = everyone
    ? ".mdr-toggle, .mdr-comment-selection"
    : `:is(.mdr-toggle, .mdr-comment-selection)[data-mdr-owner="${INSTANCE}"]`;
  document.querySelectorAll(toggles).forEach((toggle) => toggle.remove());
}

/** Native threads sit in the line's own cell; these offsets move them under the rendered text. */
function alignThreads(table: HTMLTableElement): void {
  const rows = [...(table.tBodies[0]?.rows ?? [])];
  const align = (side: Side, property: string) => {
    const probe = rows.map((row) => textCell(row, side)).find((cell) => cell !== null);
    if (probe) table.style.setProperty(property, `${TEXT_INSET - probe.offsetLeft}px`);
  };
  align("right", "--mdr-shift");
  align("left", "--mdr-shift-left");
  table.style.setProperty("--mdr-width", `${table.clientWidth - TEXT_INSET - 32}px`);
}

export interface RenderOptions {
  renderMermaid: boolean;
}

interface Placement {
  block: Block;
  rows: HTMLTableRowElement[];
  /** One-based file line of the block's first source line. */
  line: number;
}

/**
 * Parses the whole file and places each block on the rows of its lines that
 * the diff shows. A block that is only partly in view is still rendered whole.
 * Returns null when the file does not match the diff, as when the diff covers
 * only some of the pull request's commits.
 */
function placeInFile(source: string[], segments: Segment[]): Placement[] | null {
  const rowAt = new Map<number, HTMLTableRowElement>();
  for (const { rows, lines } of segments) {
    for (const [index, row] of rows.entries()) {
      const line = Number(lineNumber(row));
      if (source[line - 1] !== lines[index]) return null;
      rowAt.set(line, row);
    }
  }
  return toBlocks(source).flatMap((block) => {
    const rows: HTMLTableRowElement[] = [];
    for (let line = block.start + 1; line <= block.end; line++) {
      const row = rowAt.get(line);
      if (row) rows.push(row);
    }
    return rows.length > 0 ? [{ block, rows, line: block.start + 1 }] : [];
  });
}

/** Parses each run of lines on its own, for when the whole file is not available. */
function placeInSegments(segments: Segment[]): Placement[] {
  return segments.flatMap(({ rows, lines }) => {
    const first = Number(lineNumber(rows[0]!));
    return toBlocks(lines, first === 1).flatMap((block) => {
      const own = rows.slice(block.start, block.end);
      return own.length > 0 ? [{ block, rows: own, line: first + block.start }] : [];
    });
  });
}

/**
 * The lines of the old version that a changed block replaced: those removed
 * on its own rows (the left half of a split row) and in the removed-only rows
 * just above or between them (the unified layout).
 */
function replacedLines(rows: HTMLTableRowElement[]): number[] {
  const removed: number[] = [];
  const isRemovedOnly = (row: Element) => lineText(row) === null && removedLine(row) !== null;
  let above = rows[0]!.previousElementSibling;
  while (above && (above.hasAttribute("data-mdr-block") || isRemovedOnly(above))) {
    const line = removedLine(above);
    if (line) removed.unshift(line.line);
    above = above.previousElementSibling;
  }
  for (let row: Element | null = rows[0]!; row; row = row.nextElementSibling) {
    const line = removedLine(row);
    if (line) removed.push(line.line);
    if (row === rows.at(-1)) break;
  }
  return removed;
}

/** The old version of the file, with the rows that show only a line removed from it. */
class OldFile {
  private readonly blocks: Block[];
  /** Removed-only rows by line, for the lines no rendered block shows yet. */
  private readonly pending = new Map<number, HTMLTableRowElement>();

  constructor(
    private readonly source: string[],
    deletedRows: HTMLTableRowElement[],
  ) {
    this.blocks = toBlocks(source);
    for (const row of deletedRows) {
      const line = removedLine(row)?.line;
      if (line) this.pending.set(line, row);
    }
  }

  /** Whether the file holds every removed line the diff shows. */
  static matches(source: string[], table: HTMLTableElement): boolean {
    return [...(table.tBodies[0]?.rows ?? [])].every((row) => {
      const removed = removedLine(row);
      return !removed || source[removed.line - 1] === removed.text;
    });
  }

  /** Hides the removed rows of a block that is now rendered, and the blank ones around it. */
  private cover({ start, end }: Block): void {
    const hide = (line: number) => {
      this.pending.get(line)?.setAttribute("data-mdr-src", "");
      return this.pending.delete(line);
    };
    const isBlank = (line: number) => this.source[line - 1]?.trim() === "";
    for (let line = start + 1; line <= end; line++) hide(line);
    for (let line = start; isBlank(line) && hide(line); line--);
    for (let line = end + 1; isBlank(line) && hide(line); line++);
  }

  /**
   * The old version of a changed block: the old blocks that hold the lines it
   * replaced, and those that lost lines but kept others in it. Null when there
   * are none.
   */
  previousOf(
    replaced: number[],
    rows: HTMLTableRowElement[],
    urls: UrlContext | null,
  ): Previous | null {
    const kept = rows.map(unchangedLine);
    const holds = ({ start, end }: Block, line: number | null) =>
      line !== null && line > start && line <= end;
    const lost = [...this.pending.keys()];
    const blocks = this.blocks.filter(
      (block) =>
        replaced.some((line) => holds(block, line)) ||
        (kept.some((line) => holds(block, line)) && lost.some((line) => holds(block, line))),
    );
    if (blocks.length === 0) return null;
    for (const block of blocks) this.cover(block);
    return { html: blocks.map((block) => block.html).join(""), urls };
  }

  /** Places the blocks that are removed whole, and that no other block shows, on their rows. */
  placeRemoved(): Placement[] {
    return this.blocks.flatMap((block) => {
      const rows: HTMLTableRowElement[] = [];
      for (let line = block.start + 1; line <= block.end; line++) {
        const row = this.pending.get(line);
        if (!row) return [];
        rows.push(row);
      }
      this.cover(block);
      return [{ block, rows, line: block.start + 1 }];
    });
  }
}

/**
 * Replaces the visible source lines of a Markdown diff with rendered blocks.
 * Returns false when there was nothing to render, or when a file is still
 * loading; `onLoad` is called once it is in.
 */
export function renderTable(
  table: HTMLTableElement,
  path: string,
  options: RenderOptions,
  onLoad: () => void,
): boolean {
  const repo = repository();
  const { base, head } = comparedCommits();
  const urls: UrlContext | null = repo && head ? { ...repo, commit: head, path } : null;
  const oldUrls: UrlContext | null = repo && base ? { ...repo, commit: base, path } : null;
  const source = urls ? loadSource(urls, onLoad) : null;
  const oldSource = oldUrls ? loadSource(oldUrls, onLoad) : null;
  if (source === undefined || oldSource === undefined) return false;

  resetTable(table);
  table.setAttribute("data-mdr-owner", INSTANCE);
  alignThreads(table);

  const { segments, hunkRows, deletedRows, isNewFile } = collectSegments(table);
  const placements = (source && placeInFile(source, segments)) ?? placeInSegments(segments);
  const old =
    oldSource && !isNewFile && OldFile.matches(oldSource, table)
      ? new OldFile(oldSource, deletedRows)
      : null;
  for (const { rows } of segments) for (const row of rows) row.setAttribute("data-mdr-src", "");
  for (const row of hunkRows) row.setAttribute("data-mdr-src", "");
  for (const { block, rows, line } of placements) {
    const added = !isNewFile && rows.some(isAddition);
    const replaced = added ? replacedLines(rows) : [];
    const previous = old?.previousOf(replaced, rows, oldUrls) ?? null;
    const changed = replaced.length > 0 || previous ? "modified" : added && "added";
    rows[0]!.before(createBlockRow({ block, rows, line, changed, previous, urls }));
  }
  const removedBlocks = old?.placeRemoved() ?? [];
  for (const { block, rows, line } of removedBlocks) {
    rows[0]!.before(createBlockRow({ block, rows, line, changed: "removed", urls: oldUrls }));
  }
  // What no rendered block shows stays in view as source.
  for (const row of deletedRows) {
    if (!row.hasAttribute("data-mdr-src")) row.setAttribute("data-mdr-deleted", "");
  }
  if (placements.length === 0 && removedBlocks.length === 0) return false;

  table.setAttribute("data-mdr", "on");
  if (options.renderMermaid) void drawDiagrams(table);
  return true;
}

export function showSource(table: HTMLTableElement): void {
  table.removeAttribute("data-mdr");
}

/** True when GitHub re-rendered the diff and the rendered blocks no longer cover it. */
export function isStale(table: HTMLTableElement): boolean {
  if (table.dataset.mdr !== "on" || table.dataset.mdrOwner !== INSTANCE) return true;
  if (!table.querySelector(":scope > tbody > tr[data-mdr-block]")) return true;
  const untouched = table.querySelectorAll(
    ":scope > tbody > tr:not([data-mdr-block]):not([data-mdr-src])",
  );
  return [...untouched].some(
    (row) => textCell(row)?.querySelector("[data-diff-text-inner]") != null,
  );
}
