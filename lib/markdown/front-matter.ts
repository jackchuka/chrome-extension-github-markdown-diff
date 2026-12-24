import { escapeHtml } from "./escape";

export interface FrontMatterEntry {
  /** Zero-based line of the key within the given lines. */
  start: number;
  end: number;
  html: string;
}

const KEY_LINE = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[\w@./-]+)\s*:(?:\s+(.*))?$/;

/** The header of a YAML block scalar: `|` or `>`, with optional indentation and chomping. */
const BLOCK_SCALAR = /^([|>])(?:[+-]?([1-9])?|([1-9])[+-])(?:\s+#.*)?\s*$/;

function unquote(key: string): string {
  if (key.startsWith('"')) return key.slice(1, -1).replace(/\\(.)/g, "$1");
  if (key.startsWith("'")) return key.slice(1, -1).replaceAll("''", "'");
  return key;
}

/**
 * Renders the value cell. A block scalar loses its header and indentation, so
 * its text starts one line below the key. Folded lines keep their newlines,
 * which map a selection back to source lines, and are joined by CSS.
 */
function valueCell(value: string): string {
  const [header = "", ...rest] = value.split("\n");
  const scalar = BLOCK_SCALAR.exec(header);
  if (!scalar) return `<td data-mdr-line="0">${escapeHtml(value)}</td>`;

  const firstText = rest.find((line) => line.trim() !== "") ?? "";
  const indent = Number(scalar[2] ?? scalar[3] ?? firstText.search(/\S|$/));
  const text = escapeHtml(
    rest.map((line) => line.replace(new RegExp(`^ {0,${indent}}`), "")).join("\n"),
  );
  const html =
    scalar[1] === ">"
      ? text.replace(/^\S.*(?:\n\S.*)*/gm, '<span class="mdr-folded">$&</span>')
      : text;
  return `<td data-mdr-line="1">${html}</td>`;
}

/**
 * Finds front matter at the top of a file and returns one entry per key, so a
 * changed key is marked on its own.
 */
export function splitFrontMatter(
  lines: string[],
): { end: number; entries: FrontMatterEntry[] } | null {
  if (lines[0]?.trim() !== "---") return null;
  const close = lines.findIndex((line, i) => i > 0 && line.trim() === "---");
  if (close < 0) return null;
  const body = lines.slice(1, close);

  const items: { start: number; end: number; key: string; value: string }[] = [];
  body.forEach((line, i) => {
    const match = KEY_LINE.exec(line);
    const last = items.at(-1);
    if (match)
      items.push({
        start: 1 + i,
        end: 2 + i,
        key: unquote(match[1]!),
        value: match[2] ?? "",
      });
    else if (!last) items.push({ start: 1 + i, end: 2 + i, key: "", value: line });
    else {
      last.value = last.value ? `${last.value}\n${line}` : line;
      last.end = 2 + i;
    }
  });
  return {
    end: close + 1,
    entries: items.map(({ start, end, key, value }) => ({
      start,
      end,
      html: `<table class="mdr-front-matter"><tbody><tr data-mdr-line="0"><th>${escapeHtml(key)}</th>${valueCell(value)}</tr></tbody></table>`,
    })),
  };
}
