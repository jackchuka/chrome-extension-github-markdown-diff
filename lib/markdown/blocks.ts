import markdownit, { type Token } from "markdown-it";
import { escapeHtml } from "./escape";
import { splitFrontMatter } from "./front-matter";
import { sanitize } from "./sanitize";
import { createSlugger } from "./slug";

export type BlockKind = "block" | "heading" | "item";

export interface Block {
  /** First source line of the block, zero-based within the given lines. */
  start: number;
  /** Line after the last source line of the block. */
  end: number;
  html: string;
  kind: BlockKind;
  /** A fenced code block that names a language. */
  fence: boolean;
}

const md = markdownit({ html: true, linkify: true });

function closeIndex(tokens: Token[], open: number): number {
  let depth = 0;
  for (let i = open; i < tokens.length; i++) {
    depth += tokens[i]!.nesting;
    if (depth === 0) return i;
  }
  return tokens.length - 1;
}

function headingText(inline: Token | undefined): string {
  return (inline?.children ?? [])
    .filter((child) => child.type === "text" || child.type === "code_inline")
    .map((child) => child.content)
    .join("");
}

/** `atFileStart` tells whether the lines begin at the first line of the file. */
const TABLE_ROW = /^\s*\|/;
const DELIMITER_ROW = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

/** Tags each table row with its line relative to the block, so changed rows can be marked. */
function markRows(tokens: Token[], base: number): void {
  for (const token of tokens) {
    if (token.type === "tr_open" && token.map)
      token.attrSet("data-mdr-line", String(token.map[0] - base));
  }
}

/**
 * A hunk that starts inside a table lacks the header and delimiter rows, so
 * markdown-it would read the rows as a paragraph. They are rendered under an
 * empty header that is dropped again.
 */
function tableTail(lines: string[], env: Parameters<typeof md.parse>[1]): Block | null {
  let end = 0;
  while (end < lines.length && TABLE_ROW.test(lines[end]!)) end++;
  if (end === 0 || DELIMITER_ROW.test(lines[1] ?? "")) return null;
  const rows = lines.slice(0, end);
  const cells = rows
    .find((line) => !DELIMITER_ROW.test(line))
    ?.trim()
    .replace(/^\||\|$/g, "")
    .split(/(?<!\\)\|/).length;
  if (!cells) return null;
  const prefix = ["|".repeat(cells + 1)];
  if (!DELIMITER_ROW.test(rows[0]!)) prefix.push(`|${"-|".repeat(cells)}`);
  const tokens = md.parse([...prefix, ...rows].join("\n"), env);
  if (tokens[0]?.type !== "table_open") return null;
  markRows(tokens, prefix.length);
  const headOpen = tokens.findIndex((token) => token.type === "thead_open");
  const headClose = tokens.findIndex((token) => token.type === "thead_close");
  if (headOpen >= 0) tokens.splice(headOpen, headClose - headOpen + 1);
  const html = sanitize(md.renderer.render(tokens, md.options, env));
  return { start: 0, end, html, kind: "block", fence: false };
}

const FENCE = /^(\s*)(`{3,}|~{3,})(.*)$/;

/**
 * A hunk that starts inside a fenced code block shows the closing fence
 * first, which markdown-it would read as an opening one, turning the rest of
 * the hunk into code. A bare fence is taken as closing when the next fence
 * names a language (a closing fence cannot) or no fence closes it.
 */
function fenceTail(lines: string[], env: Parameters<typeof md.parse>[1]): Block | null {
  const fences = lines.flatMap((line, index) => {
    const match = FENCE.exec(line);
    if (!match) return [];
    const [, indent, marker, info] = match;
    if (marker![0] === "`" && info!.includes("`")) return [];
    return [{ index, indent: indent!.length, marker: marker!, info: info!.trim() }];
  });
  const [first, next] = fences;
  if (!first || first.info !== "") return null;
  if (next && next.info === "" && fences.length % 2 === 0) return null;
  const end = first.index + 1;
  const body = lines
    .slice(0, end)
    .map((line) => line.replace(new RegExp(`^ {0,${first.indent}}`), ""));
  const tokens = md.parse([first.marker, ...body].join("\n"), env);
  if (tokens.length !== 1 || tokens[0]!.type !== "fence") return null;
  const html = sanitize(md.renderer.render(tokens, md.options, env));
  return { start: 0, end, html, kind: "block", fence: false };
}

export function toBlocks(lines: string[], atFileStart = true): Block[] {
  const blocks: Block[] = [];
  let offset = 0;
  const frontMatter = splitFrontMatter(lines, atFileStart);
  if (frontMatter) {
    for (const entry of frontMatter.entries) blocks.push({ ...entry, kind: "item", fence: false });
    offset = frontMatter.end;
  }

  const env = {};
  const tail =
    !atFileStart && offset === 0 ? (tableTail(lines, env) ?? fenceTail(lines, env)) : null;
  if (tail) {
    blocks.push(tail);
    offset = tail.end;
  }

  const tokens = md.parse(lines.slice(offset).join("\n"), env);
  const render = (slice: Token[]) => sanitize(md.renderer.render(slice, md.options, env));
  const slug = createSlugger();

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    if (token.type === "heading_open")
      token.attrSet("data-mdr-slug", slug(headingText(tokens[i + 1])));

    const last = token.nesting === 1 ? closeIndex(tokens, i) : i;
    const slice = tokens.slice(i, last + 1);
    if (token.type === "table_open" && token.map) markRows(slice, token.map[0]);
    i = last;
    if (!token.map) continue;
    const [start, end] = [token.map[0] + offset, token.map[1] + offset];

    if (token.type === "fence" && token.info.trim() === "mermaid") {
      const html = `<pre data-mdr-mermaid>${escapeHtml(token.content)}</pre>`;
      blocks.push({ start, end, html, kind: "block", fence: false });
    } else if (token.type === "bullet_list_open" || token.type === "ordered_list_open") {
      const close = slice.at(-1)!;
      let number = Number(token.attrGet("start") ?? 1);
      for (let k = 1; k < slice.length - 1; k++) {
        const item = slice[k]!;
        const itemEnd = closeIndex(slice, k);
        const open = Object.assign(Object.create(Object.getPrototypeOf(token)), token) as Token;
        if (token.type === "ordered_list_open") open.attrs = [["start", String(number++)]];
        if (item.map) {
          blocks.push({
            start: item.map[0] + offset,
            end: item.map[1] + offset,
            html: render([open, ...slice.slice(k, itemEnd + 1), close]),
            kind: "item",
            fence: false,
          });
        }
        k = itemEnd;
      }
    } else {
      blocks.push({
        start,
        end,
        html: render(slice),
        kind: token.type === "heading_open" ? "heading" : "block",
        fence: token.type === "fence" && token.info.trim() !== "",
      });
    }
  }

  for (const block of blocks) {
    while (block.end - 1 > block.start && lines[block.end - 1]?.trim() === "") block.end--;
  }
  return blocks.filter((block) => block.html.trim() !== "");
}
