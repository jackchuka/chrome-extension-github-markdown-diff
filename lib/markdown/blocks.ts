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

const LINE_TAGGED = new Set([
  "paragraph_open",
  "heading_open",
  "list_item_open",
  "tr_open",
  "code_block",
]);

/**
 * Tags rendered elements with their first source line relative to the block,
 * so a changed table row can be marked and a text selection mapped back to the
 * lines it covers. The content of a fence starts on the line after it.
 */
function markLines(tokens: Token[], base: number): void {
  for (const token of tokens) {
    if (!token.map) continue;
    const line = token.map[0] - base;
    if (LINE_TAGGED.has(token.type)) token.attrSet("data-mdr-line", String(line));
    else if (token.type === "fence") token.attrSet("data-mdr-line", String(line + 1));
  }
}

/**
 * `atFileStart` tells whether the lines begin at the first line of the file:
 * only then can they open with front matter.
 */
export function toBlocks(lines: string[], atFileStart = true): Block[] {
  const blocks: Block[] = [];
  let offset = 0;
  const frontMatter = atFileStart ? splitFrontMatter(lines) : null;
  if (frontMatter) {
    for (const entry of frontMatter.entries) blocks.push({ ...entry, kind: "item", fence: false });
    offset = frontMatter.end;
  }

  const env = {};
  const tokens = md.parse(lines.slice(offset).join("\n"), env);
  const render = (slice: Token[]) => sanitize(md.renderer.render(slice, md.options, env));
  const slug = createSlugger();

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    if (token.type === "heading_open")
      token.attrSet("data-mdr-slug", slug(headingText(tokens[i + 1])));

    const last = token.nesting === 1 ? closeIndex(tokens, i) : i;
    const slice = tokens.slice(i, last + 1);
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
          markLines(slice.slice(k, itemEnd + 1), item.map[0]);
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
      markLines(slice, token.map[0]);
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
