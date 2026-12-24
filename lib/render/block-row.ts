import {
  hasHighlight,
  highlightedNodes,
  isAddition,
  lineNumber,
  lineText,
  openCommentForm,
  type Side,
} from "../github/diff-table";
import type { Block } from "../markdown/blocks";
import { hiddenChangeList, hiddenChanges } from "./hidden-changes";
import { markChanges } from "./inline-changes";
import { hoveredLines, label, type SelectedLines } from "./selection";
import { resolveUrls, type UrlContext } from "./urls";

const PLUS_ICON =
  '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M7.75 2a.75.75 0 0 1 .75.75V7h4.25a.75.75 0 0 1 0 1.5H8.5v4.25a.75.75 0 0 1-1.5 0V8.5H2.75a.75.75 0 0 1 0-1.5H7V2.75A.75.75 0 0 1 7.75 2Z"></path></svg>';

const CLOSING_FENCE = /^\s*(`{3,}|~{3,})\s*$/;

/** Reuses the colors GitHub already computed for the source lines of a fenced block. */
function highlight(body: Element, rows: HTMLTableRowElement[], side: Side): void {
  const code = body.querySelector("pre > code");
  const inner = rows.slice(1);
  const last = inner.at(-1);
  if (last && CLOSING_FENCE.test(lineText(last, side) ?? "")) inner.pop();
  if (!code || !inner.some((row) => hasHighlight(row, side))) return;
  code.replaceChildren();
  for (const row of inner) code.append(...highlightedNodes(row, side), "\n");
}

export interface Previous {
  /** The old version of the block, rendered from the old file. */
  html: string;
  /** Where its relative links and images resolve: the old commit. */
  urls: UrlContext | null;
}

/**
 * A panel with the old version of a changed block, shown on demand above the
 * new one. It drops the attributes that tie rendered elements to new source
 * lines and headings, so comments and heading links keep to the new version.
 */
function previousPanel(previous: Previous, body: HTMLElement): HTMLButtonElement {
  const panel = document.createElement("div");
  panel.className = "mdr-previous";
  panel.hidden = true;
  const old = document.createElement("div");
  old.className = "markdown-body";
  old.innerHTML = previous.html;
  for (const element of old.querySelectorAll("[data-mdr-line], [data-mdr-slug]")) {
    element.removeAttribute("data-mdr-line");
    element.removeAttribute("data-mdr-slug");
  }
  markChanges(old, body, { mark: "mdr-removed", showOther: false });
  if (previous.urls) resolveUrls(old, previous.urls);
  panel.append(old);
  body.before(panel);

  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "mdr-prev";
  toggle.textContent = "Before";
  toggle.setAttribute("aria-expanded", "false");
  toggle.addEventListener("click", () => {
    panel.hidden = !panel.hidden;
    toggle.setAttribute("aria-expanded", String(!panel.hidden));
    toggle.textContent = panel.hidden ? "Before" : "Hide before";
  });
  return toggle;
}

export interface BlockRowOptions {
  block: Block;
  /** Rows of the block's source lines that the diff shows; a block may be partly in view. */
  rows: HTMLTableRowElement[];
  /** One-based file line of the block's first source line, in the old file for a removed block. */
  line: number;
  /**
   * Whether the diff adds the block, replaces lines of the old version with it,
   * or removes it, in which case its rows and lines are those of the old version.
   */
  changed: false | "added" | "modified" | "removed";
  /** The old version of a changed block, when the old file holds it. */
  previous?: Previous | null;
  urls: UrlContext | null;
}

export function createBlockRow({
  block,
  rows,
  line,
  changed,
  previous,
  urls,
}: BlockRowOptions): HTMLTableRowElement {
  const first = rows[0]!;
  const last = rows.at(-1)!;
  const side = changed === "removed" ? "left" : "right";

  const row = document.createElement("tr");
  row.setAttribute("data-mdr-block", "");
  row.setAttribute("data-mdr-kind", block.kind);
  row.dataset.mdrLine = String(line);
  row.dataset.mdrEnd = String(line + block.end - block.start - 1);
  if (changed) row.setAttribute("data-mdr-changed", changed);

  const cell = document.createElement("td");
  cell.colSpan = first.cells.length;

  const number = document.createElement("span");
  number.className = "mdr-num";
  const [from, to] = [lineNumber(first, side), lineNumber(last, side)];
  number.textContent = from === to ? from : `${from}–${to}`;

  const add = document.createElement("button");
  add.type = "button";
  add.className = "mdr-add";
  add.setAttribute("aria-label", "Add comment");
  add.innerHTML = PLUS_ICON;
  let target: SelectedLines = { first, last, side };
  add.addEventListener("click", () => void openCommentForm(target.first, target.last, side));

  const body = document.createElement("div");
  body.className = "markdown-body";
  body.innerHTML = block.html;
  if (urls) resolveUrls(body, urls);
  // GitHub's colors can stand in for the code only when every line of it is in view.
  if (block.fence && rows.length === block.end - block.start) highlight(body, rows, side);
  if (side === "left") {
    // Heading links lead to the new version.
    for (const heading of body.querySelectorAll("[data-mdr-slug]"))
      heading.removeAttribute("data-mdr-slug");
  } else if (changed === "added" && !rows.every(isAddition)) {
    // Without an old version to compare with, the diff's own rows tell what a table gained.
    const added = new Set(rows.filter(isAddition).map((source) => Number(lineNumber(source))));
    for (const tr of body.querySelectorAll<HTMLElement>("tr[data-mdr-line]"))
      if (added.has(line + Number(tr.dataset.mdrLine))) tr.dataset.mdrChanged = "added";
  }

  cell.append(number, add, body);
  if (previous) {
    cell.append(previousPanel(previous, body));
    const old = document.createElement("div");
    old.innerHTML = previous.html;
    markChanges(body, old, { mark: "mdr-added", showOther: true });
    // Rendering hides some edits, such as an image's alt text; list them under the block.
    const hidden = hiddenChanges(previous.html, block.html);
    if (hidden.length > 0) body.after(hiddenChangeList(hidden));
  }
  row.append(cell);
  // The button follows the source line under the pointer, so one line of a
  // block can be commented on without selecting it.
  row.addEventListener("mousemove", (event) => {
    if (add.contains(event.target as Node)) return;
    const hovered = hoveredLines(event.clientX, event.clientY);
    if (!hovered || hovered.block !== row) return;
    const own = rows.filter((source) => {
      const number = Number(lineNumber(source, side));
      return number >= hovered.from && number <= hovered.to;
    });
    add.style.visibility = own.length > 0 ? "" : "hidden";
    if (own.length === 0) return;
    target = { first: own[0]!, last: own.at(-1)!, side };
    add.setAttribute("aria-label", label(target));
    const size = add.offsetHeight || 22;
    const top = hovered.rect.top - cell.getBoundingClientRect().top;
    add.style.top = `${top + Math.max(0, (hovered.rect.height - size) / 2)}px`;
  });
  return row;
}
