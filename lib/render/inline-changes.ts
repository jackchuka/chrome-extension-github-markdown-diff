import { ALIKE, align } from "../diff/align";
import { similarity, wordDiff, type Part } from "../diff/words";

/** Elements whose own text nodes only hold the whitespace between their children. */
const CONTAINERS = new Set(["TABLE", "THEAD", "TBODY", "TR", "UL", "OL"]);

export interface MarkOptions {
  /** The class for words that only this version has. */
  mark: "mdr-added" | "mdr-removed";
  /** Also show what only the other version has, in place. */
  showOther: boolean;
}

function textNodes(root: Element): { node: Text; start: number }[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: { node: Text; start: number }[] = [];
  let start = 0;
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    nodes.push({ node, start });
    start += node.data.length;
  }
  return nodes.filter(({ node }) => !CONTAINERS.has(node.parentElement!.tagName));
}

/**
 * The text of the other version, drawn by CSS from an attribute: the rendered
 * text stays that of this version, which comments and selections are mapped by.
 */
function otherText(text: string): HTMLElement {
  const element = document.createElement("span");
  element.className = "mdr-other";
  element.dataset.mdrText = text;
  return element;
}

/** Marks the parts in the element, whose text is that of the same and added parts. */
function applyParts(root: Element, parts: Part[], { mark, showOther }: MarkOptions): void {
  const nodes = textNodes(root);
  let position = 0;
  const placed = parts.map((part) => {
    const start = position;
    if (part.kind !== "removed") position += part.text.length;
    return { ...part, start, end: position };
  });
  let lastMark: { element: HTMLElement; start: number } | null = null;
  // From the end, so that splitting a node leaves the offsets before it valid.
  for (const { kind, text, start, end } of placed.reverse()) {
    if (kind === "same" || text.trim() === "") continue;
    if (kind === "removed") {
      if (!showOther) continue;
      const element = otherText(text);
      if (lastMark?.start === start) lastMark.element.before(element);
      else {
        const at =
          nodes.findLast(({ node, start: from }) => from < start && node.data.trim() !== "") ??
          nodes[0];
        if (!at) root.append(element);
        else if (at.start >= start) at.node.before(element);
        else if (at.start + at.node.data.length <= start) at.node.after(element);
        else at.node.splitText(start - at.start).before(element);
      }
      continue;
    }
    for (const { node, start: from } of nodes.toReversed()) {
      const [first, last] = [Math.max(start, from), Math.min(end, from + node.data.length)];
      if (first >= last || node.data.slice(first - from, last - from).trim() === "") continue;
      if (last < from + node.data.length) node.splitText(last - from);
      const target = first > from ? node.splitText(first - from) : node;
      const element = document.createElement("span");
      element.className = mark;
      target.replaceWith(element);
      element.append(target);
      lastMark = { element, start: first };
    }
  }
}

const textOf = (element: Element | null) => element?.textContent ?? "";

/** The words that changed, line by line, so that code keeps its layout. */
function lineParts(before: string, after: string): Part[] {
  const lines = (text: string) => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const score = (a: string, b: string) => {
    if (a === b) return a.trim() ? 1 : 0.1;
    const alike = similarity(a, b);
    return alike >= ALIKE ? alike : 0;
  };
  return align(lines(before), lines(after), score).flatMap(([was, now]): Part[] => {
    if (was === null) return [{ text: now!, kind: "added" }];
    if (now === null) return [{ text: was, kind: "removed" }];
    return was === now ? [{ text: now, kind: "same" }] : wordDiff(was, now);
  });
}

function markTable(table: HTMLTableElement, other: HTMLTableElement, options: MarkOptions): void {
  const [otherHead, ...otherRows] = other.rows;
  const [head, ...rows] = table.rows;
  if (!head || !otherHead) return;
  const score = (a: Element, b: Element) => {
    const alike = similarity(textOf(a), textOf(b));
    return alike >= ALIKE ? alike : 0;
  };
  let previous = head;
  for (const [was, now] of [
    [otherHead, head] as [HTMLTableRowElement, HTMLTableRowElement],
    ...align(otherRows, rows, score),
  ]) {
    if (now === null) {
      if (!options.showOther) continue;
      const row = was.cloneNode(true) as HTMLTableRowElement;
      for (const element of [row, ...row.querySelectorAll("[data-mdr-line]")])
        element.removeAttribute("data-mdr-line");
      row.dataset.mdrChanged = "removed";
      if (previous === head) {
        const body = table.tBodies[0] ?? table.createTBody();
        body.prepend(row);
      } else previous.after(row);
      previous = row;
      continue;
    }
    previous = now;
    if (was === null) now.dataset.mdrChanged = options.mark === "mdr-added" ? "added" : "removed";
    else if (was.cells.length !== now.cells.length) now.dataset.mdrChanged = "modified";
    else
      [...now.cells].forEach((cell, index) => {
        const [before, after] = [textOf(was.cells[index]!), textOf(cell)];
        if (before !== after) applyParts(cell, wordDiff(before, after), options);
      });
  }
}

/** Marks in a rendered block what differs from its other version. */
export function markChanges(body: Element, other: Element, options: MarkOptions): void {
  if (body.querySelector("[data-mdr-mermaid]")) return;
  const [table, otherTable] = [body, other].map((root) =>
    root.querySelector<HTMLTableElement>(":scope > table"),
  );
  if (table && otherTable) {
    markTable(table, otherTable, options);
    return;
  }
  const code = body.querySelector(":scope > pre > code");
  const [before, after] = [textOf(other), textOf(body)];
  applyParts(body, code ? lineParts(before, after) : wordDiff(before, after), options);
}
