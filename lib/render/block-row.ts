import {
  hasHighlight,
  highlightedNodes,
  isAddition,
  lineNumber,
  lineText,
  openCommentForm,
} from "../github/diff-table";
import type { Block } from "../markdown/blocks";
import { hoveredLines, label } from "./selection";
import { resolveUrls, type UrlContext } from "./urls";

const PLUS_ICON =
  '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M7.75 2a.75.75 0 0 1 .75.75V7h4.25a.75.75 0 0 1 0 1.5H8.5v4.25a.75.75 0 0 1-1.5 0V8.5H2.75a.75.75 0 0 1 0-1.5H7V2.75A.75.75 0 0 1 7.75 2Z"></path></svg>';

const CLOSING_FENCE = /^\s*(`{3,}|~{3,})\s*$/;

/** Reuses the colors GitHub already computed for the source lines of a fenced block. */
function highlight(body: Element, rows: HTMLTableRowElement[]): void {
  const code = body.querySelector("pre > code");
  const inner = rows.slice(1);
  const last = inner.at(-1);
  if (last && CLOSING_FENCE.test(lineText(last) ?? "")) inner.pop();
  if (!code || !inner.some(hasHighlight)) return;
  code.replaceChildren();
  for (const row of inner) code.append(...highlightedNodes(row), "\n");
}

export interface BlockRowOptions {
  block: Block;
  /** Rows of the block's source lines that the diff shows; a block may be partly in view. */
  rows: HTMLTableRowElement[];
  /** One-based file line of the block's first source line. */
  line: number;
  changed: boolean;
  urls: UrlContext | null;
}

export function createBlockRow({
  block,
  rows,
  line,
  changed,
  urls,
}: BlockRowOptions): HTMLTableRowElement {
  const first = rows[0]!;
  const last = rows.at(-1)!;

  const row = document.createElement("tr");
  row.setAttribute("data-mdr-block", "");
  row.setAttribute("data-mdr-kind", block.kind);
  row.dataset.mdrLine = String(line);
  row.dataset.mdrEnd = String(line + block.end - block.start - 1);
  if (changed) row.setAttribute("data-mdr-changed", "");

  const cell = document.createElement("td");
  cell.colSpan = first.cells.length;

  const number = document.createElement("span");
  number.className = "mdr-num";
  const [from, to] = [lineNumber(first), lineNumber(last)];
  number.textContent = from === to ? from : `${from}–${to}`;

  const add = document.createElement("button");
  add.type = "button";
  add.className = "mdr-add";
  add.setAttribute("aria-label", "Add comment");
  add.innerHTML = PLUS_ICON;
  let target = { first, last };
  add.addEventListener("click", () => void openCommentForm(target.first, target.last));

  const body = document.createElement("div");
  body.className = "markdown-body";
  body.innerHTML = block.html;
  if (urls) resolveUrls(body, urls);
  // GitHub's colors can stand in for the code only when every line of it is in view.
  if (block.fence && rows.length === block.end - block.start) highlight(body, rows);
  if (changed) {
    const rowAt = new Map(rows.map((source) => [Number(lineNumber(source)), source]));
    for (const tr of body.querySelectorAll<HTMLElement>("tr[data-mdr-line]")) {
      const source = rowAt.get(line + Number(tr.dataset.mdrLine));
      if (source && isAddition(source)) tr.setAttribute("data-mdr-changed", "");
    }
  }

  cell.append(number, add, body);
  row.append(cell);
  // The button follows the source line under the pointer, so one line of a
  // block can be commented on without selecting it.
  row.addEventListener("mousemove", (event) => {
    if (add.contains(event.target as Node)) return;
    const hovered = hoveredLines(event.clientX, event.clientY);
    if (!hovered || hovered.block !== row) return;
    const own = rows.filter((source) => {
      const number = Number(lineNumber(source));
      return number >= hovered.from && number <= hovered.to;
    });
    add.style.visibility = own.length > 0 ? "" : "hidden";
    if (own.length === 0) return;
    target = { first: own[0]!, last: own.at(-1)! };
    add.setAttribute("aria-label", label(target));
    const size = add.offsetHeight || 22;
    const top = hovered.rect.top - cell.getBoundingClientRect().top;
    add.style.top = `${top + Math.max(0, (hovered.rect.height - size) / 2)}px`;
  });
  return row;
}
