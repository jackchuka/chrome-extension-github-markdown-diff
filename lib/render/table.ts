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

interface RemovedLine {
  line: number;
  text: string;
  row: Element;
}

/**
 * The lines of the old version that a changed block replaced: those removed
 * on its own rows (the left half of a split row) and in the removed-only rows
 * just above or between them (the unified layout).
 */
function replacedLines(rows: HTMLTableRowElement[]): RemovedLine[] {
  const removed: RemovedLine[] = [];
  const isRemovedOnly = (row: Element) => lineText(row) === null && removedLine(row) !== null;
  let above = rows[0]!.previousElementSibling;
  while (above && (above.hasAttribute("data-mdr-block") || isRemovedOnly(above))) {
    const line = removedLine(above);
    if (line) removed.unshift({ ...line, row: above });
    above = above.previousElementSibling;
  }
  for (let row: Element | null = rows[0]!; row; row = row.nextElementSibling) {
    const line = removedLine(row);
    if (line) removed.push({ ...line, row });
    if (row === rows.at(-1)) break;
  }
  return removed;
}

/**
 * The old version of a changed block, rendered from the blocks of the old file
 * that hold the lines it replaced. Null when it replaced nothing, or when the
 * old file does not match the removed lines the diff shows.
 */
function previousOf(
  removed: RemovedLine[],
  oldSource: string[],
  oldBlocks: Block[],
  urls: UrlContext | null,
): Previous | null {
  if (removed.length === 0) return null;
  if (removed.some(({ line, text }) => oldSource[line - 1] !== text)) return null;
  const lines = new Set(removed.map(({ line }) => line));
  const blocks = oldBlocks.filter((block) => {
    for (let line = block.start + 1; line <= block.end; line++) if (lines.has(line)) return true;
    return false;
  });
  if (blocks.length === 0) return null;
  return { html: blocks.map((block) => block.html).join(""), urls };
}

/**
 * Places the blocks of the old file that the diff removes without a
 * replacement on their removed rows. A block that keeps some of its lines is
 * left out, since rendering it whole would show those as removed too. Blank
 * removed lines around a block go with it.
 */
function placeRemoved(
  deletedRows: HTMLTableRowElement[],
  shown: Set<Element>,
  oldSource: string[],
  oldBlocks: Block[],
): Placement[] {
  const rowAt = new Map<number, HTMLTableRowElement>();
  for (const row of deletedRows) {
    const removed = removedLine(row);
    if (!removed) continue;
    if (oldSource[removed.line - 1] !== removed.text) return [];
    if (!shown.has(row)) rowAt.set(removed.line, row);
  }
  const isBlank = (line: number) => rowAt.has(line) && oldSource[line - 1]!.trim() === "";
  return oldBlocks.flatMap((block) => {
    const rows: HTMLTableRowElement[] = [];
    for (let line = block.start + 1; line <= block.end; line++) {
      const row = rowAt.get(line);
      if (!row) return [];
      rows.push(row);
    }
    for (let line = block.start; isBlank(line); line--) shown.add(rowAt.get(line)!);
    for (let line = block.end + 1; isBlank(line); line++) shown.add(rowAt.get(line)!);
    return [{ block, rows, line: block.start + 1 }];
  });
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
  const oldBlocks = oldSource && !isNewFile ? toBlocks(oldSource) : [];
  /** Removed lines that a rendered block already shows. */
  const shown = new Set<Element>();
  for (const { block, rows, line } of placements) {
    const added = !isNewFile && rows.some(isAddition);
    const removed = added ? replacedLines(rows) : [];
    const changed = !added ? false : removed.length > 0 ? "modified" : "added";
    const previous = oldSource ? previousOf(removed, oldSource, oldBlocks, oldUrls) : null;
    if (previous) for (const { row } of removed) shown.add(row);
    rows[0]!.before(createBlockRow({ block, rows, line, changed, previous, urls }));
  }
  const removedBlocks = oldSource ? placeRemoved(deletedRows, shown, oldSource, oldBlocks) : [];
  for (const { block, rows, line } of removedBlocks) {
    for (const row of rows) shown.add(row);
    rows[0]!.before(createBlockRow({ block, rows, line, changed: "removed", urls: oldUrls }));
  }
  for (const { rows } of segments) for (const row of rows) row.setAttribute("data-mdr-src", "");
  for (const row of hunkRows) row.setAttribute("data-mdr-src", "");
  // A removed row left in view would sit apart from the line it was, below the
  // whole rendered block, so one that a rendered block shows is hidden too.
  for (const row of deletedRows) {
    row.setAttribute(shown.has(row) ? "data-mdr-src" : "data-mdr-deleted", "");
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
