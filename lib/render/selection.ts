import {
  inOneHunk,
  lineNumber,
  openCommentForm,
  rowsByLine,
  type Side,
} from "../github/diff-table";

export interface SelectedLines {
  first: HTMLTableRowElement;
  last: HTMLTableRowElement;
  side: Side;
}

/** The version of the file a rendered block shows. */
function sideOf(block: HTMLElement): Side {
  return block.dataset.mdrChanged === "removed" ? "left" : "right";
}

interface Point {
  block: HTMLElement;
  body: Element;
  line: number;
  /** The rendered element the point is in, when one carries its source line. */
  tagged?: HTMLElement;
}

/**
 * The file line under a point of a selection in a rendered block. Text that
 * wraps across source lines (paragraphs, list items, code) keeps a newline per
 * source line, so the newlines before the point say how far down it is. A point
 * outside any tagged element stands for the whole block: its first line, or
 * with `isEnd`, its last.
 */
function pointLine(node: Node, offset: number, isEnd: boolean): Point | null {
  const element = node instanceof Element ? node : node.parentElement;
  const block = element?.closest<HTMLElement>("tr[data-mdr-block]");
  // The block's own rendering, not the panel with its old version.
  const body = block?.querySelector(":scope > td > .markdown-body");
  if (!block || !body?.contains(node)) return null;
  const tagged = element!.closest<HTMLElement>("[data-mdr-line]");
  if (!tagged || !body.contains(tagged))
    return { block, body, line: Number(isEnd ? block.dataset.mdrEnd : block.dataset.mdrLine) };
  let line = Number(block.dataset.mdrLine) + Number(tagged.dataset.mdrLine);
  // Markdown tables put newlines between cells; each row is one line anyway.
  if (tagged.tagName !== "TR") line += textBefore(tagged, node, offset).split("\n").length - 1;
  return { block, body, line, tagged };
}

function textBefore(container: Node, node: Node, offset: number): string {
  const before = document.createRange();
  before.setStart(container, 0);
  before.setEnd(node, offset);
  return before.toString();
}

function blockBefore(row: Element): HTMLElement | null {
  let previous = row.previousElementSibling;
  while (previous && !previous.hasAttribute("data-mdr-block"))
    previous = previous.previousElementSibling;
  return previous instanceof HTMLElement ? previous : null;
}

/**
 * Selecting a whole block by dragging or triple-clicking ends the range at the
 * start of the next row, which the reader did not mean to include: the
 * selection then ends with the last line of the block before it.
 */
function endLine(range: Range): Point | null {
  const { endContainer: node, endOffset: offset } = range;
  const point = pointLine(node, offset, true);
  if (point && textBefore(point.body, node, offset).trim() !== "") return point;
  const at = node instanceof Element ? (node.childNodes[offset] ?? node) : node;
  const row = (at instanceof Element ? at : at.parentElement)?.closest("tr");
  const block = row && blockBefore(row);
  if (!block) return point;
  const body = block.querySelector(":scope > td > .markdown-body");
  return body ? { block, body, line: Number(block.dataset.mdrEnd) } : point;
}

/**
 * Maps a selection in the rendered view to the first and last source rows it
 * covers, or null when it covers no line the diff shows, spans two hunks, or runs
 * between a removed block and one of the new version.
 */
export function selectedLines(selection: Selection | null): SelectedLines | null {
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  const start = pointLine(range.startContainer, range.startOffset, false);
  const end = endLine(range);
  if (!start || !end) return null;
  const side = sideOf(start.block);
  if (sideOf(end.block) !== side || end.line < start.line) return null;
  const table = start.block.closest("table");
  if (!table || end.block.closest("table") !== table) return null;

  const rows = rowsByLine(table, side);
  const shown = [...rows.keys()].filter((line) => line >= start.line && line <= end.line);
  if (shown.length === 0) return null;
  const first = rows.get(Math.min(...shown))!;
  const last = rows.get(Math.max(...shown))!;
  return inOneHunk(first, last) ? { first, last, side } : null;
}

export function label({ first, last, side }: SelectedLines): string {
  const [from, to] = [lineNumber(first, side), lineNumber(last, side)];
  const removed = side === "left" ? "removed " : "";
  return from === to
    ? `Comment on ${removed}line ${from}`
    : `Comment on ${removed}lines ${from}–${to}`;
}

export interface HoveredLines {
  block: HTMLElement;
  from: number;
  to: number;
  /** Where the lines sit on screen, for lining a button up with them. */
  rect: DOMRect;
}

/**
 * The source lines under the pointer in a rendered block: the line of the
 * character under it, or the whole block where nothing rendered carries a line
 * (an image, a diagram).
 */
export function hoveredLines(x: number, y: number): HoveredLines | null {
  const caret = document.caretPositionFromPoint(x, y);
  if (!caret) return null;
  const { offsetNode: node, offset } = caret;
  const point = pointLine(node, offset, false);
  if (!point) return null;
  const { block, body, line, tagged } = point;
  if (!tagged) {
    const { x, y, width } = body.getBoundingClientRect();
    return {
      block,
      from: line,
      to: Number(block.dataset.mdrEnd),
      rect: new DOMRect(x, y, width, 24),
    };
  }
  const at = document.createRange();
  at.setStart(node, offset);
  const rect =
    tagged.tagName !== "TR" && node instanceof Text
      ? (at.getClientRects()[0] ?? tagged.getBoundingClientRect())
      : tagged.getBoundingClientRect();
  return { block, from: line, to: line, rect };
}

/**
 * Shows a button next to a selection in the rendered view that opens GitHub's
 * comment form on the lines it covers, and removes it when there is none.
 */
export function updateCommentButton(owner: string): void {
  const selection = document.getSelection();
  const lines = selectedLines(selection);
  let button = document.querySelector<HTMLButtonElement>(
    `.mdr-comment-selection[data-mdr-owner="${owner}"]`,
  );
  if (!lines || !selection) {
    button?.remove();
    return;
  }
  if (!button) {
    button = document.createElement("button");
    button.type = "button";
    button.className = "mdr-comment-selection";
    button.dataset.mdrOwner = owner;
    // Keeps the selection, which a click would otherwise clear before it lands.
    button.addEventListener("mousedown", (event) => event.preventDefault());
    document.body.append(button);
  }
  button.textContent = label(lines);
  button.onclick = () => {
    button.remove();
    selection.removeAllRanges();
    void openCommentForm(lines.first, lines.last, lines.side);
  };
  const range = selection.getRangeAt(0);
  const rect = [...range.getClientRects()].at(-1) ?? range.getBoundingClientRect();
  const left = Math.min(rect.right, document.documentElement.clientWidth - button.offsetWidth - 16);
  button.style.top = `${rect.bottom + window.scrollY + 6}px`;
  button.style.left = `${Math.max(left, 16) + window.scrollX}px`;
}
