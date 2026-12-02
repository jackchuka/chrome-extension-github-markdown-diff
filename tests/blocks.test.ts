import { describe, expect, it } from "vitest";
import { toBlocks } from "@/lib/markdown/blocks";

const lines = (text: string) => text.split("\n");

describe("toBlocks", () => {
  it("maps each top-level block to its source lines", () => {
    const blocks = toBlocks(lines("# Title\n\nFirst paragraph\nstill first\n\nSecond paragraph"));
    expect(blocks.map(({ start, end, kind }) => [start, end, kind])).toEqual([
      [0, 1, "heading"],
      [2, 4, "block"],
      [5, 6, "block"],
    ]);
  });

  it("splits lists into one block per item and keeps ordered numbering", () => {
    const blocks = toBlocks(lines("3. three\n4. four\n\n- a\n- b"));
    expect(blocks.map(({ start, end, kind }) => [start, end, kind])).toEqual([
      [0, 1, "item"],
      [1, 2, "item"],
      [3, 4, "item"],
      [4, 5, "item"],
    ]);
    expect(blocks[0]!.html).toContain('<ol start="3">');
    expect(blocks[1]!.html).toContain('<ol start="4">');
  });

  it("renders front matter as a table and offsets the lines after it", () => {
    const blocks = toBlocks(lines("---\ntitle: Example\nstatus: draft\n---\n\nBody"));
    expect(blocks[0]).toMatchObject({ start: 0, end: 4 });
    expect(blocks[0]!.html).toContain("<th>title</th><td>Example</td>");
    expect(blocks[1]).toMatchObject({ start: 5, end: 6 });
  });

  it("keeps mermaid fences as placeholders and flags fences that name a language", () => {
    const blocks = toBlocks(
      lines(
        "```mermaid\nflowchart TB\n  a --> b\n```\n\n```ts\nconst a = 1;\n```\n\n```\nplain\n```",
      ),
    );
    expect(blocks[0]!.html).toBe("<pre data-mdr-mermaid>flowchart TB\n  a --&gt; b\n</pre>");
    expect(blocks.map((block) => block.fence)).toEqual([false, true, false]);
    expect(blocks[1]).toMatchObject({ start: 5, end: 8 });
  });

  it("gives headings unique slugs", () => {
    const blocks = toBlocks(lines("## Open questions\n\n## Open questions\n\n## Q1: `run` input?"));
    expect(blocks.map((block) => /data-mdr-slug="([^"]*)"/.exec(block.html)?.[1])).toEqual([
      "open-questions",
      "open-questions-1",
      "q1-run-input",
    ]);
  });

  it("sanitizes raw HTML and drops blocks that render to nothing", () => {
    const blocks = toBlocks(
      lines(
        '<details><summary>More</summary>text</details>\n\n<!-- note -->\n\n<img src="a.png" width="80" onerror="x()" style="color:red">\n\n<script>alert(1)</script>',
      ),
    );
    const html = blocks.map((block) => block.html).join("");
    expect(html).toContain("<details><summary>More</summary>text</details>");
    expect(html).toContain('<img src="a.png" width="80">');
    expect(html).not.toMatch(/script|onerror|style|note/);
  });

  it("does not let a block end on a blank line", () => {
    const [first] = toBlocks(lines("- item\n\n\nparagraph"));
    expect(first).toMatchObject({ start: 0, end: 1 });
  });
});
