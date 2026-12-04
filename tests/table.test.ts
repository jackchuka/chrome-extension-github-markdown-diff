import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lineNumber } from "@/lib/github/diff-table";
import { selectedLines } from "@/lib/render/selection";
import { renderTable } from "@/lib/render/table";

const COMMIT = "a".repeat(40);
const options = { renderMermaid: false };

type Row = [line: number, text: string, added?: boolean];

function mount(path: string, hunks: Row[][]): HTMLTableElement {
  const body = hunks
    .map((rows) => {
      const header = `<tr><td colspan="3" data-diff-cell="hunk">@@ -${rows[0]![0]} +${rows[0]![0]} @@</td></tr>`;
      return (
        header +
        rows
          .map(
            ([line, text, added]) => `<tr>
              <td data-diff-cell="line-number" data-diff-side="left">${line}</td>
              <td data-diff-cell="line-number" data-diff-side="right">${line}</td>
              <td data-diff-cell="text" data-diff-side="right" data-line-number="${line}"><code data-diff-type="${added ? "addition" : "context"}"><div data-diff-text-inner="true">${text}</div></code></td>
            </tr>`,
          )
          .join("")
      );
    })
    .join("");
  document.body.innerHTML = `<script type="application/json">{"headOid":"${COMMIT}"}</script>
    <div id="diff-abc"><table aria-label="Diff for: ${path}"><tbody>${body}</tbody></table></div>`;
  return document.querySelector("table")!;
}

const hunkOf = (source: string, from: number, to: number, added: number[] = []): Row[] =>
  source
    .split("\n")
    .slice(from - 1, to)
    .map((text, index) => [from + index, text, added.includes(from + index)]);

function serve(text: string | null) {
  const fetch = vi.fn(async () =>
    text === null ? new Response("", { status: 404 }) : new Response(text),
  );
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

/** Renders once the file has loaded, the way the content script retries on `onLoad`. */
async function render(table: HTMLTableElement, path: string) {
  const loaded = new Promise<void>((resolve) => {
    expect(renderTable(table, path, options, resolve)).toBe(false);
  });
  await loaded;
  renderTable(table, path, options, () => {});
  return [...table.querySelectorAll<HTMLElement>("tr[data-mdr-block]")];
}

let file = 0;
const uniquePath = () => `docs/page-${file++}.md`;

beforeEach(() => {
  history.replaceState(null, "", "/acme/docs/pull/1/changes");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("renderTable", () => {
  it("fetches the file at the head commit", async () => {
    const source = "# Title\n\nText";
    const fetch = serve(source);
    const path = uniquePath();
    await render(mount(path, [hunkOf(source, 1, 3)]), path);
    expect(fetch).toHaveBeenCalledWith(`/acme/docs/raw/${COMMIT}/${path}`);
  });

  it("reads front matter whose fences are both outside the hunk", async () => {
    const source = "---\na: 1\nb: 2\nc: 3\nd: 4\ne: 5\n---\n\nBody";
    serve(source);
    const path = uniquePath();
    const blocks = await render(mount(path, [hunkOf(source, 2, 5, [3])]), path);
    expect(blocks.map((row) => row.querySelector("th")?.textContent)).toEqual(["a", "b", "c", "d"]);
    expect(blocks[1]!.hasAttribute("data-mdr-changed")).toBe(true);
  });

  it("renders a table whose header is above the hunk and marks its changed rows", async () => {
    const source = "Intro\n\n| k | v |\n|---|---|\n| a | 1 |\n| b | 2 |\n| c | 3 |\n\nAfter";
    serve(source);
    const path = uniquePath();
    const [table] = await render(mount(path, [hunkOf(source, 6, 9, [6])]), path);
    expect(table!.querySelector("thead")?.textContent).toContain("k");
    const changed = [...table!.querySelectorAll("tr[data-mdr-changed]")].map((tr) =>
      tr.textContent?.replace(/\s/g, ""),
    );
    expect(changed).toEqual(["b2"]);
  });

  it("renders code whose opening fence is above the hunk as code", async () => {
    const source = "Intro\n\n```\nline1\nline2\nline3\n```\n\nText with `code`.";
    serve(source);
    const path = uniquePath();
    const blocks = await render(mount(path, [hunkOf(source, 5, 9)]), path);
    expect(blocks[0]!.querySelector("pre code")?.textContent).toBe("line1\nline2\nline3\n");
    expect(blocks[1]!.querySelector("p")?.innerHTML).toBe("Text with <code>code</code>.");
  });

  it("renders a block that spans two hunks once", async () => {
    const source = "```\n1\n2\n3\n4\n5\n6\n7\n8\n9\n```";
    serve(source);
    const path = uniquePath();
    const blocks = await render(mount(path, [hunkOf(source, 2, 3), hunkOf(source, 8, 9)]), path);
    expect(blocks).toHaveLength(1);
  });

  it("parses each hunk alone when the file does not match the diff", async () => {
    serve("something else");
    const path = uniquePath();
    const blocks = await render(mount(path, [hunkOf("# Title\n\nText", 1, 3)]), path);
    expect(blocks.map((row) => row.querySelector(".markdown-body")?.textContent?.trim())).toEqual([
      "Title",
      "Text",
    ]);
  });

  it("parses each hunk alone when the file cannot be loaded", async () => {
    serve(null);
    const path = uniquePath();
    const blocks = await render(mount(path, [hunkOf("# Title\n\nText", 1, 3)]), path);
    expect(blocks).toHaveLength(2);
  });
});

describe("selectedLines", () => {
  const source = [
    "# Title",
    "",
    "First line of a paragraph",
    "second line",
    "third line",
    "",
    "| k | v |",
    "|---|---|",
    "| a | 1 |",
    "| b | 2 |",
    "",
    "```ts",
    "one();",
    "two();",
    "```",
  ].join("\n");

  /** The point `shift` characters into the first occurrence of `text` in the rendered blocks. */
  function at(root: Element, text: string, shift = 0): [Node, number] {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const index = node.textContent?.indexOf(text) ?? -1;
      if (index >= 0 && node.parentElement?.closest(".markdown-body")) return [node, index + shift];
    }
    throw new Error(`no text ${text}`);
  }

  function select(start: [Node, number], end: [Node, number]) {
    const range = document.createRange();
    range.setStart(...start);
    range.setEnd(...end);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    const lines = selectedLines(selection);
    return lines && [lineNumber(lines.first), lineNumber(lines.last)];
  }

  async function rendered(hunks: Row[][]) {
    serve(source);
    const path = uniquePath();
    const table = mount(path, hunks);
    await render(table, path);
    return table;
  }

  it("maps a selection inside a paragraph to the source line it is on", async () => {
    const table = await rendered([hunkOf(source, 1, 15)]);
    expect(select(at(table, "second line", 3), at(table, "second line", 8))).toEqual(["4", "4"]);
  });

  it("maps a selection across blocks to the lines between its ends", async () => {
    const table = await rendered([hunkOf(source, 1, 15)]);
    expect(select(at(table, "third line"), at(table, "two();", 2))).toEqual(["5", "14"]);
  });

  it("maps a table row to its own line", async () => {
    const table = await rendered([hunkOf(source, 1, 15)]);
    expect(select(at(table, "b"), at(table, "b", 1))).toEqual(["10", "10"]);
  });

  it("leaves out the next block when the selection ends at its start", async () => {
    const table = await rendered([hunkOf(source, 1, 15)]);
    const next = table.querySelectorAll("tr[data-mdr-block]")[2]!;
    expect(select(at(table, "First line"), [next, 0])).toEqual(["3", "5"]);
  });

  it("keeps to the lines the diff shows", async () => {
    const table = await rendered([hunkOf(source, 4, 9)]);
    expect(select(at(table, "First line"), at(table, "1", 1))).toEqual(["4", "9"]);
  });

  it("maps a selection within one line when another hunk follows", async () => {
    const table = await rendered([hunkOf(source, 3, 5), hunkOf(source, 12, 15)]);
    expect(select(at(table, "second line", 3), at(table, "second line", 8))).toEqual(["4", "4"]);
  });

  it("refuses a selection that spans two hunks", async () => {
    const table = await rendered([hunkOf(source, 3, 5), hunkOf(source, 12, 15)]);
    expect(select(at(table, "First line"), at(table, "two();", 2))).toBeNull();
  });
});
