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

  it("renders each front matter key as its own block and offsets the lines after it", () => {
    const blocks = toBlocks(lines("---\ntitle: Example\ntags:\n  - a\n---\n\nBody"));
    expect(blocks.map(({ start, end }) => [start, end])).toEqual([
      [1, 2],
      [2, 4],
      [6, 7],
    ]);
    expect(blocks[0]!.html).toContain("<th>title</th><td>Example</td>");
    expect(blocks[1]!.html).toContain("<th>tags</th><td>  - a</td>");
  });

  it("renders front matter keys that are quoted or hold scoped package names", () => {
    const blocks = toBlocks(
      lines("---\n\"@scope/pkg\": patch\n'it''s': x\n@scope/other: minor\n---\n\nBody"),
    );
    expect(blocks.map(({ start, end }) => [start, end])).toEqual([
      [1, 2],
      [2, 3],
      [3, 4],
      [6, 7],
    ]);
    expect(blocks[0]!.html).toContain("<th>@scope/pkg</th><td>patch</td>");
    expect(blocks[1]!.html).toContain("<th>it's</th><td>x</td>");
    expect(blocks[2]!.html).toContain("<th>@scope/other</th><td>minor</td>");
  });

  it("keeps a front matter line it cannot read as a key", () => {
    const [first] = toBlocks(lines("---\n? complex\n---"));
    expect(first!.html).toContain("<td>? complex</td>");
  });

  it("recognizes the tail of front matter in a hunk that starts below the first line", () => {
    const blocks = toBlocks(lines("title: x\ntags: [docs]\n---\nBody"), false);
    expect(blocks.map(({ start, end }) => [start, end])).toEqual([
      [0, 1],
      [1, 2],
      [3, 4],
    ]);
    expect(blocks[1]!.html).toContain("<th>tags</th><td>[docs]</td>");
  });

  it("renders the rows of a table whose header is above the hunk", () => {
    const blocks = toBlocks(lines("| `a.md` | x |\n| `b.md` | y |\n\nAfter"), false);
    expect(blocks.map(({ start, end }) => [start, end])).toEqual([
      [0, 2],
      [3, 4],
    ]);
    expect(blocks[0]!.html).not.toContain("<thead>");
    expect(blocks[0]!.html).toContain('<tr data-mdr-line="1">\n<td><code>b.md</code>');
  });

  it("renders code cut off above the hunk as code and the lines after its closing fence as Markdown", () => {
    const blocks = toBlocks(lines("  );\n  ```\n  \n  Text with `code`.\n- next item"), false);
    expect(blocks.map(({ start, end }) => [start, end])).toEqual([
      [0, 2],
      [3, 4],
      [4, 5],
    ]);
    expect(blocks[0]!.html).toBe("<pre><code>);\n</code></pre>\n");
    expect(blocks[1]!.html).toContain("<p>Text with <code>code</code>.</p>");
  });

  it("takes a bare fence as closing when the next fence names a language", () => {
    const blocks = toBlocks(lines("a();\n```\n\n```ts\nb();\n```"), false);
    expect(blocks.map(({ start, end, fence }) => [start, end, fence])).toEqual([
      [0, 2, false],
      [3, 6, true],
    ]);
  });

  it("keeps a bare fence as opening when the fences pair up", () => {
    const blocks = toBlocks(lines("Text\n```\ncode\n```"), false);
    expect(blocks.map(({ start, end }) => [start, end])).toEqual([
      [0, 1],
      [1, 4],
    ]);
  });

  it("tags table rows with their line within the block", () => {
    const [table] = toBlocks(lines("| a | b |\n|---|---|\n| 1 | 2 |"));
    expect(table!.html).toContain('<tr data-mdr-line="0">');
    expect(table!.html).toContain('<tr data-mdr-line="2">');
  });

  it("keeps setext headings and thematic breaks below the first line as markdown", () => {
    expect(toBlocks(lines("Plain text\n---"), false)[0]!.html).toContain("<h2");
    expect(toBlocks(lines("---\ntitle: x\n---"), false)[0]!.html).toContain("<hr");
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
