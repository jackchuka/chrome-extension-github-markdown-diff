import {
  hasHighlight,
  highlightedNodes,
  isAddition,
  lineNumber,
  lineText,
  openCommentForm,
} from "../github/diff-table";
import type { Block } from "../markdown/blocks";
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
  /** Source rows the block was rendered from. */
  rows: HTMLTableRowElement[];
  changed: boolean;
  urls: UrlContext | null;
}

export function createBlockRow({
  block,
  rows,
  changed,
  urls,
}: BlockRowOptions): HTMLTableRowElement {
  const first = rows[0]!;
  const last = rows.at(-1)!;

  const row = document.createElement("tr");
  row.setAttribute("data-mdr-block", "");
  row.setAttribute("data-mdr-kind", block.kind);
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
  add.addEventListener("click", () => void openCommentForm(first, last));

  const body = document.createElement("div");
  body.className = "markdown-body";
  body.innerHTML = block.html;
  if (urls) resolveUrls(body, urls);
  if (block.fence) highlight(body, rows);
  if (changed) {
    for (const tr of body.querySelectorAll<HTMLElement>("tr[data-mdr-line]")) {
      const source = rows[Number(tr.dataset.mdrLine)];
      if (source && isAddition(source)) tr.setAttribute("data-mdr-changed", "");
    }
  }

  cell.append(number, add, body);
  row.append(cell);
  return row;
}
