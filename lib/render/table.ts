import {
  TABLE,
  collectSegments,
  headCommit,
  isAddition,
  lineNumber,
  repository,
  textCell,
} from "../github/diff-table";
import { toBlocks } from "../markdown/blocks";
import { createBlockRow } from "./block-row";
import { drawDiagrams } from "./diagrams";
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
  const toggles = everyone ? ".mdr-toggle" : `.mdr-toggle[data-mdr-owner="${INSTANCE}"]`;
  document.querySelectorAll(toggles).forEach((toggle) => toggle.remove());
}

/** Native threads sit in the line's own cell; these offsets move them under the rendered text. */
function alignThreads(table: HTMLTableElement): void {
  const probe = [...(table.tBodies[0]?.rows ?? [])].map(textCell).find((cell) => cell !== null);
  if (!probe) return;
  table.style.setProperty("--mdr-shift", `${TEXT_INSET - probe.offsetLeft}px`);
  table.style.setProperty("--mdr-width", `${table.clientWidth - TEXT_INSET - 32}px`);
}

export interface RenderOptions {
  renderMermaid: boolean;
}

/** Replaces the visible source lines of a Markdown diff with rendered blocks. Returns false when there was nothing to render. */
export function renderTable(
  table: HTMLTableElement,
  path: string,
  options: RenderOptions,
): boolean {
  resetTable(table);
  table.setAttribute("data-mdr-owner", INSTANCE);
  alignThreads(table);

  const repo = repository();
  const commit = headCommit();
  const urls: UrlContext | null = repo && commit ? { ...repo, commit, path } : null;

  const { segments, hunkRows, deletedRows, isNewFile } = collectSegments(table);
  for (const { rows, lines } of segments) {
    for (const block of toBlocks(lines, lineNumber(rows[0]!) === "1")) {
      const own = rows.slice(block.start, block.end);
      if (own.length === 0) continue;
      own[0]!.before(
        createBlockRow({ block, rows: own, changed: !isNewFile && own.some(isAddition), urls }),
      );
    }
    for (const row of rows) row.setAttribute("data-mdr-src", "");
  }
  for (const row of hunkRows) row.setAttribute("data-mdr-src", "");
  for (const row of deletedRows) row.setAttribute("data-mdr-deleted", "");
  if (segments.length === 0) return false;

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
