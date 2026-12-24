import {
  TABLE,
  collectSegments,
  comparedCommits,
  isAddition,
  lineNumber,
  removedLine,
  repository,
  textCell,
  type Segment,
  type Side,
} from "../github/diff-table";
import { toBlocks, type Block } from "../markdown/blocks";
import { createBlockRow } from "./block-row";
import { matchBlocks, type Placement } from "./changes";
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

/** Whether a file holds every removed line the diff shows. */
function holdsRemoved(source: string[], rows: HTMLTableRowElement[]): boolean {
  return rows.every((row) => {
    const removed = removedLine(row);
    return !removed || source[removed.line - 1] === removed.text;
  });
}

/** Hides removed rows that rendered blocks show, and the blank ones next to them. */
function hideRemoved(deletedRows: HTMLTableRowElement[], blocks: Block[]): void {
  const pending = new Map(deletedRows.map((row) => [removedLine(row)?.line ?? 0, row]));
  const hide = (line: number) => {
    pending.get(line)?.setAttribute("data-mdr-src", "");
    return pending.has(line);
  };
  const isBlank = (line: number) => {
    const row = pending.get(line);
    return row !== undefined && removedLine(row)?.text.trim() === "";
  };
  for (const { start, end } of blocks) {
    for (let line = start + 1; line <= end; line++) hide(line);
    for (let line = start; isBlank(line); line--) hide(line);
    for (let line = end + 1; isBlank(line); line++) hide(line);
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
  const allRows = [...(table.tBodies[0]?.rows ?? [])];
  const oldBlocks =
    oldSource && !isNewFile && holdsRemoved(oldSource, allRows) ? toBlocks(oldSource) : null;
  for (const { rows } of segments) for (const row of rows) row.setAttribute("data-mdr-src", "");
  for (const row of hunkRows) row.setAttribute("data-mdr-src", "");

  const changes = oldBlocks ? matchBlocks(allRows, placements, oldBlocks) : [];
  const oldOf = new Map(changes.map(([old, now]) => [now, old]));
  const blockRows = new Map<Placement, HTMLTableRowElement>();
  for (const placement of placements) {
    const { block, rows, line } = placement;
    const old = oldOf.get(placement);
    const previous = old && { html: old.block.html, urls: oldUrls };
    const changed = old ? "modified" : !isNewFile && rows.some(isAddition) && "added";
    const row = createBlockRow({ block, rows, line, changed, previous, urls });
    rows[0]!.before(row);
    blockRows.set(placement, row);
  }
  let next: HTMLTableRowElement | undefined;
  for (const [old, now] of changes.toReversed()) {
    if (now) next = blockRows.get(now);
    if (!old || now) continue;
    const { block, rows } = old;
    const row = createBlockRow({
      block,
      rows,
      line: block.start + 1,
      changed: "removed",
      urls: oldUrls,
    });
    // On its own rows, unless those only start below the block that follows it.
    const first = rows[0]!;
    const isBelow = next && next.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING;
    (isBelow ? next! : first).before(row);
    next = row;
  }
  hideRemoved(
    deletedRows,
    changes.flatMap(([old]) => (old ? [old.block] : [])),
  );
  // What no rendered block shows stays in view as source.
  for (const row of deletedRows) {
    if (!row.hasAttribute("data-mdr-src")) row.setAttribute("data-mdr-deleted", "");
  }
  if (placements.length === 0 && changes.length === 0) return false;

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
