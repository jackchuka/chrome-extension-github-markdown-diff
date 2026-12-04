import { escapeHtml } from "./escape";

export interface FrontMatterEntry {
  /** Zero-based line of the key within the given lines. */
  start: number;
  end: number;
  html: string;
}

const KEY_LINE = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[\w@./-]+)\s*:(?:\s+(.*))?$/;
const VALUE_LINE = /^(\s|- )/;

function unquote(key: string): string {
  if (key.startsWith('"')) return key.slice(1, -1).replace(/\\(.)/g, "$1");
  if (key.startsWith("'")) return key.slice(1, -1).replaceAll("''", "'");
  return key;
}

/**
 * Finds front matter in a run of lines and returns one entry per key, so a
 * changed key is marked on its own. At the start of the file the run must open
 * with `---`. A diff hunk that starts further down may hold only the tail of the
 * front matter: that is accepted when the run starts with a key and every line
 * up to the closing `---` reads as YAML.
 */
export function splitFrontMatter(
  lines: string[],
  atFileStart: boolean,
): { end: number; entries: FrontMatterEntry[] } | null {
  const from = atFileStart ? 1 : 0;
  if (atFileStart && lines[0]?.trim() !== "---") return null;
  const close = lines.findIndex((line, i) => i >= from && line.trim() === "---");
  if (close < 0) return null;
  const body = lines.slice(from, close);
  if (
    !atFileStart &&
    (!KEY_LINE.test(body[0] ?? "") ||
      !body.every((line) => KEY_LINE.test(line) || VALUE_LINE.test(line)))
  )
    return null;

  const items: { start: number; end: number; key: string; value: string }[] = [];
  body.forEach((line, i) => {
    const match = KEY_LINE.exec(line);
    const last = items.at(-1);
    if (match)
      items.push({
        start: from + i,
        end: from + i + 1,
        key: unquote(match[1]!),
        value: match[2] ?? "",
      });
    else if (!last) items.push({ start: from + i, end: from + i + 1, key: "", value: line });
    else {
      last.value = last.value ? `${last.value}\n${line}` : line;
      last.end = from + i + 1;
    }
  });
  return {
    end: close + 1,
    entries: items.map(({ start, end, key, value }) => ({
      start,
      end,
      html: `<table class="mdr-front-matter"><tbody><tr><th>${escapeHtml(key)}</th><td>${escapeHtml(value)}</td></tr></tbody></table>`,
    })),
  };
}
