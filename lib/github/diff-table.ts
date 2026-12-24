/**
 * Everything that knows how GitHub lays out a pull request diff lives here.
 * When GitHub changes its markup, this is the file to fix.
 */

export const TABLE = 'table[aria-label^="Diff for:"]';
const MARKDOWN_FILE = /\.(md|mdx|markdown)$/i;

/** Which version of the file a line belongs to: the old one is on the left. */
export type Side = "left" | "right";

export interface Segment {
  rows: HTMLTableRowElement[];
  lines: string[];
}

export function markdownTables(
  root: ParentNode = document,
): { table: HTMLTableElement; path: string }[] {
  const found: { table: HTMLTableElement; path: string }[] = [];
  for (const table of root.querySelectorAll<HTMLTableElement>(TABLE)) {
    const path = (table.getAttribute("aria-label") ?? "").replace(/^Diff for:\s*/, "");
    if (MARKDOWN_FILE.test(path) && table.tBodies[0]) found.push({ table, path });
  }
  return found;
}

/** The cell holding one version of a line, in both unified and split layouts. */
export function textCell(row: Element, side: Side = "right"): HTMLTableCellElement | null {
  return row.querySelector<HTMLTableCellElement>(
    `:scope > td[data-diff-cell="text"][data-diff-side="${side}"]`,
  );
}

function lineContent(row: Element, side: Side = "right"): Element | null {
  return textCell(row, side)?.querySelector("[data-diff-text-inner]") ?? null;
}

export function lineText(row: Element, side: Side = "right"): string | null {
  return lineContent(row, side)?.textContent ?? null;
}

export function lineNumber(row: Element, side: Side = "right"): string {
  return textCell(row, side)?.dataset.lineNumber ?? "";
}

export function isAddition(row: Element): boolean {
  return textCell(row)?.querySelector('code[data-diff-type="addition"]') != null;
}

/** GitHub's own syntax-highlighted nodes for a line, cloned so they can be reused. */
export function highlightedNodes(row: Element, side: Side = "right"): Node[] {
  return [...(lineContent(row, side)?.childNodes ?? [])].map((node) => node.cloneNode(true));
}

export function hasHighlight(row: Element, side: Side = "right"): boolean {
  return lineContent(row, side)?.querySelector('[class^="pl-"]') != null;
}

/**
 * Groups the rows that carry the new version of the file into runs of
 * consecutive lines. Hunk headers split runs; deleted lines are skipped.
 */
export function collectSegments(table: HTMLTableElement): {
  segments: Segment[];
  hunkRows: HTMLTableRowElement[];
  /** Rows that only carry a removed line. */
  deletedRows: HTMLTableRowElement[];
  isNewFile: boolean;
} {
  const segments: Segment[] = [];
  const hunkRows: HTMLTableRowElement[] = [];
  const deletedRows: HTMLTableRowElement[] = [];
  let isNewFile = false;
  let current: Segment | null = null;
  for (const row of table.tBodies[0]?.rows ?? []) {
    if (row.hasAttribute("data-mdr-block")) continue;
    if (row.querySelector(':scope > td[data-diff-cell="hunk"]')) {
      current = null;
      if ((row.textContent ?? "").includes("@@ -0,0 ")) {
        isNewFile = true;
        hunkRows.push(row);
      }
      continue;
    }
    const text = lineText(row);
    if (text === null) {
      if (row.querySelector(':scope > td[data-diff-cell="text"]')) deletedRows.push(row);
      continue;
    }
    if (!current) segments.push((current = { rows: [], lines: [] }));
    current.rows.push(row);
    current.lines.push(text);
  }
  return { segments, hunkRows, deletedRows, isNewFile };
}

/** Source rows by line number: every line of the new version, or the removed lines of the old one. */
export function rowsByLine(
  table: HTMLTableElement,
  side: Side = "right",
): Map<number, HTMLTableRowElement> {
  const rows = new Map<number, HTMLTableRowElement>();
  for (const row of table.tBodies[0]?.rows ?? []) {
    if (row.hasAttribute("data-mdr-block")) continue;
    if (side === "left" ? removedLine(row) === null : lineText(row) === null) continue;
    rows.set(Number(lineNumber(row, side)), row);
  }
  return rows;
}

/**
 * GitHub's own line selection can span hunks, but such a comment would cover
 * lines the diff hides between them, so a comment from a selection keeps to one.
 */
export function inOneHunk(first: Element, last: Element): boolean {
  for (let row: Element | null = first; row && row !== last; row = row.nextElementSibling) {
    if (row.querySelector(':scope > td[data-diff-cell="hunk"]')) return false;
  }
  return true;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function numberCell(row: Element, side: Side): HTMLTableCellElement | null {
  return row.querySelector<HTMLTableCellElement>(
    `:scope > td[data-diff-cell="line-number"][data-diff-side="${side}"]`,
  );
}

function click(target: Element, init: MouseEventInit = {}): void {
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
    target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, ...init }));
  }
}

/**
 * Opens GitHub's own comment form by driving its hover button. The lines are
 * selected first the way a reader would (click the first line number,
 * shift-click the last) so the comment covers exactly them.
 */
export async function openCommentForm(
  first: Element,
  last: Element,
  side: Side = "right",
): Promise<boolean> {
  const cell = textCell(last, side);
  if (!cell) return false;
  const [from, to] = [numberCell(first, side), numberCell(last, side)];
  // Clicking the first line number even for one line replaces a range the page
  // still holds from an earlier comment, which the form would otherwise cover.
  if (from) {
    click(from);
    await sleep(50);
  }
  if (first !== last && to) {
    click(to, { shiftKey: true });
    await sleep(50);
  }
  for (let attempt = 0; attempt < 30; attempt++) {
    for (const type of ["pointerover", "mouseover", "mousemove"]) {
      cell.dispatchEvent(new MouseEvent(type, { bubbles: true }));
    }
    await sleep(30);
    const button = [...last.querySelectorAll("button")].find((candidate) =>
      ((candidate.getAttribute("aria-label") ?? "") + candidate.textContent).includes(
        "Add comment",
      ),
    );
    if (button) {
      button.click();
      return true;
    }
  }
  return false;
}

function embeddedOid(root: ParentNode, keys: string[]): string | null {
  const scripts = [...root.querySelectorAll('script[type="application/json"]')];
  for (const key of keys) {
    const pattern = new RegExp(`"${key}"\\s*:\\s*"([0-9a-f]{40})"`);
    for (const script of scripts) {
      const match = pattern.exec(script.textContent ?? "");
      if (match) return match[1]!;
    }
  }
  return null;
}

/**
 * Commits the diff compares, read from the page's embedded data: the ends of
 * the range on view, which differ from the pull request's base and head when
 * only some of its commits are shown.
 */
export function comparedCommits(root: ParentNode = document): {
  base: string | null;
  head: string | null;
} {
  return {
    base: embeddedOid(root, ["oldCommitOid", "baseOid"]),
    head: embeddedOid(root, ["newCommitOid", "headOid"]),
  };
}

/** The line of the old version that a row removes, in both layouts, with its text. */
export function removedLine(row: Element): { line: number; text: string } | null {
  const cell = row.querySelector<HTMLTableCellElement>(
    ':scope > td[data-diff-cell="text"][data-diff-side="left"]',
  );
  if (!cell?.querySelector('code[data-diff-type="deletion"]')) return null;
  const line = Number(cell.dataset.lineNumber);
  const text = cell.querySelector("[data-diff-text-inner]")?.textContent;
  return line > 0 && text != null ? { line, text } : null;
}

/** The old line number of a row whose line both versions hold. */
export function unchangedLine(row: Element): number | null {
  if (isAddition(row) || removedLine(row)) return null;
  return Number(numberCell(row, "left")?.textContent) || null;
}

export function repository(
  pathname: string = location.pathname,
): { owner: string; repo: string } | null {
  const [, owner, repo] = pathname.split("/");
  return owner && repo ? { owner, repo } : null;
}

/** GitHub's source/rich-diff switch in a file header, next to which our toggle goes. */
export function viewSwitch(table: HTMLTableElement): Element | null {
  return table.closest('[id^="diff-"]')?.querySelector('ul[aria-label="File view"]') ?? null;
}

export function fileContainer(table: HTMLTableElement): Element | null {
  return table.closest('[id^="diff-"]');
}
