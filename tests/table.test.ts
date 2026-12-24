import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lineNumber } from "@/lib/github/diff-table";
import { label, selectedLines } from "@/lib/render/selection";
import { renderTable } from "@/lib/render/table";

const COMMIT = "a".repeat(40);
const BASE = "b".repeat(40);
const options = { renderMermaid: false };

/** A line of the new version, or with `removed`, a line of the old version the diff deletes. */
type Row = [line: number, text: string, added?: boolean] | { removed: number; text: string };

const code = (text: string, type: string) =>
  `<code data-diff-type="${type}"><div data-diff-text-inner="true">${text}</div></code>`;

function rowHtml(row: Row, oldLine: number): string {
  if (!Array.isArray(row))
    return `<tr>
      <td data-diff-cell="line-number" data-diff-side="left">${row.removed}</td>
      <td data-diff-cell="empty" data-diff-side="right"></td>
      <td data-diff-cell="text" data-diff-side="left" data-line-number="${row.removed}">${code(row.text, "deletion")}</td>
    </tr>`;
  const [line, text, added] = row;
  return `<tr>
    <td data-diff-cell="${added ? "empty" : "line-number"}" data-diff-side="left">${added ? "" : oldLine}</td>
    <td data-diff-cell="line-number" data-diff-side="right">${line}</td>
    <td data-diff-cell="text" data-diff-side="right" data-line-number="${line}">${code(text, added ? "addition" : "context")}</td>
  </tr>`;
}

function mount(path: string, hunks: Row[][], base?: string): HTMLTableElement {
  const body = hunks
    .map((rows) => {
      const header = `<tr><td colspan="3" data-diff-cell="hunk">@@ hunk @@</td></tr>`;
      let shift = 0;
      const html = rows.map((row) => {
        if (!Array.isArray(row)) shift++;
        else if (row[2]) shift--;
        return rowHtml(row, Array.isArray(row) ? row[0] + shift : row.removed);
      });
      return header + html.join("");
    })
    .join("");
  const data = base ? `"baseOid":"${base}","headOid":"${COMMIT}"` : `"headOid":"${COMMIT}"`;
  document.body.innerHTML = `<script type="application/json">{${data}}</script>
    <div id="diff-abc"><table aria-label="Diff for: ${path}"><tbody>${body}</tbody></table></div>`;
  return document.querySelector("table")!;
}

const hunkOf = (source: string, from: number, to: number, added: number[] = []): Row[] =>
  source
    .split("\n")
    .slice(from - 1, to)
    .map((text, index) => [from + index, text, added.includes(from + index)]);

/** Serves one text for every commit, or a text per commit. */
function serve(text: string | null | Record<string, string>) {
  const fetch = vi.fn(async (url: string) => {
    const body =
      text === null || typeof text === "string"
        ? text
        : (Object.entries(text).find(([commit]) => url.includes(commit))?.[1] ?? null);
    return body === null ? new Response("", { status: 404 }) : new Response(body);
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

/** Renders once the files have loaded, the way the content script retries on `onLoad`. */
async function render(table: HTMLTableElement, path: string) {
  for (let attempt = 0; attempt < 5; attempt++) {
    let done!: () => void;
    const loaded = new Promise<void>((resolve) => (done = resolve));
    if (renderTable(table, path, options, done)) break;
    await loaded;
  }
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
    expect(blocks[1]!.dataset.mdrChanged).toBe("added");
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

describe("previous version", () => {
  const before = "# Title\n\nOld text ![shot](shot.png)\n\nKept";
  const after = "# Title\n\nNew text ![shot](shot.png)\n\nKept";
  const rows: Row[] = [
    [1, "# Title"],
    [2, ""],
    { removed: 3, text: "Old text ![shot](shot.png)" },
    [3, "New text ![shot](shot.png)", true],
    [4, ""],
    [5, "Kept"],
  ];

  it("offers the old version of a changed block, resolved against the old commit", async () => {
    serve({ [BASE]: before, [COMMIT]: after });
    const path = uniquePath();
    const blocks = await render(mount(path, [rows], BASE), path);
    const changed = blocks.find((row) => row.textContent?.includes("New text"))!;
    const panel = changed.querySelector<HTMLElement>(".mdr-previous")!;
    expect(panel.hidden).toBe(true);
    expect(panel.textContent).toContain("Old text");
    expect(panel.querySelector("img")?.getAttribute("src")).toBe(
      `/acme/docs/raw/${BASE}/docs/shot.png`,
    );
    expect(
      changed.querySelector(".markdown-body:not(.mdr-previous *) img")?.getAttribute("src"),
    ).toBe(`/acme/docs/raw/${COMMIT}/docs/shot.png`);
    expect(changed.dataset.mdrChanged).toBe("modified");
    changed.querySelector<HTMLButtonElement>(".mdr-prev")!.click();
    expect(panel.hidden).toBe(false);
  });

  it("lists alt text changes the rendering hides", async () => {
    const was = '# Title\n\n<img src="a.png" alt="old shot">';
    const now = '# Title\n\n<img src="a.png" alt="new shot">';
    serve({ [BASE]: was, [COMMIT]: now });
    const path = uniquePath();
    const hunk: Row[] = [
      [1, "# Title"],
      [2, ""],
      { removed: 3, text: '&lt;img src="a.png" alt="old shot"&gt;' },
      [3, '&lt;img src="a.png" alt="new shot"&gt;', true],
    ];
    const blocks = await render(mount(path, [hunk], BASE), path);
    const list = blocks.at(-1)!.querySelector(".mdr-hidden")!;
    expect(list.querySelector("dt")?.textContent).toBe("Image alt text");
    expect(list.querySelector("del")?.textContent).toBe("old");
    expect(list.querySelector("ins")?.textContent).toBe("new");
  });

  it("offers nothing for unchanged blocks", async () => {
    serve({ [BASE]: before, [COMMIT]: after });
    const path = uniquePath();
    const blocks = await render(mount(path, [rows], BASE), path);
    const kept = blocks.filter((row) => !row.textContent?.includes("New text"));
    expect(kept.some((row) => row.querySelector(".mdr-prev"))).toBe(false);
  });

  it("offers nothing when the old file does not match the removed lines", async () => {
    serve({ [BASE]: "something else", [COMMIT]: after });
    const path = uniquePath();
    const blocks = await render(mount(path, [rows], BASE), path);
    expect(blocks.some((row) => row.querySelector(".mdr-prev"))).toBe(false);
  });

  const removedRow = (table: HTMLTableElement, text: string) =>
    [...table.querySelectorAll("tr")].find(
      (row) => row.querySelector('code[data-diff-type="deletion"]')?.textContent === text,
    )!;

  it("hides a line removed inside a rewritten block, which its old version shows", async () => {
    const was = "```sh\nif a; then\n  b\nfi\nold\n\nfind .\n```";
    const now = "```sh\nif a; then\n  b\n  c\nfi\n\nfind .\n```";
    serve({ [BASE]: was, [COMMIT]: now });
    const path = uniquePath();
    const hunk: Row[] = [
      [1, "```sh"],
      [2, "if a; then"],
      [3, "  b"],
      [4, "  c", true],
      [5, "fi"],
      { removed: 5, text: "old" },
      [6, ""],
      [7, "find ."],
      [8, "```"],
    ];
    const table = mount(path, [hunk], BASE);
    const [block] = await render(table, path);
    expect(block!.querySelector(".mdr-previous")?.textContent).toContain("old");
    const row = removedRow(table, "old");
    expect(row.hasAttribute("data-mdr-src")).toBe(true);
    expect(row.hasAttribute("data-mdr-deleted")).toBe(false);
  });

  it("keeps a removed line visible when no old version shows it", async () => {
    serve({ [BASE]: "something else", [COMMIT]: after });
    const path = uniquePath();
    const table = mount(path, [rows], BASE);
    await render(table, path);
    expect(removedRow(table, "Old text ![shot](shot.png)").hasAttribute("data-mdr-deleted")).toBe(
      true,
    );
  });
});

describe("removed blocks", () => {
  const before = "Kept\n\n## Gone\n\n| a |\n|---|\n| [x](x.md) |\n\nLast";
  const after = "Kept\n\nLast";
  const gone = before.split("\n").slice(2, 8);
  const rows: Row[] = [
    [1, "Kept"],
    [2, ""],
    ...gone.map((text, index) => ({ removed: index + 3, text })),
    [3, "Last"],
  ];
  const visible = (table: HTMLTableElement) => table.querySelectorAll("tr[data-mdr-deleted]");

  it("renders them in place from the old file and hides their source", async () => {
    serve({ [BASE]: before, [COMMIT]: after });
    const path = uniquePath();
    const table = mount(path, [rows], BASE);
    const blocks = await render(table, path);
    expect(
      blocks.map((block) => [
        block.dataset.mdrChanged,
        block.querySelector(".mdr-num")?.textContent,
      ]),
    ).toEqual([
      [undefined, "1"],
      ["removed", "3"],
      ["removed", "5–7"],
      [undefined, "3"],
    ]);
    expect(visible(table)).toHaveLength(0);
    expect(blocks[1]!.querySelector("[data-mdr-slug]")).toBeNull();
    expect(blocks[2]!.querySelector("a")?.getAttribute("href")).toContain(BASE);
  });

  it("marks a block that loses only some of its lines as modified", async () => {
    const old = "Intro\n\n- a\n  more\n\nLast";
    serve({ [BASE]: old, [COMMIT]: "Intro\n\n- a\n\nLast" });
    const path = uniquePath();
    const hunk: Row[] = [
      [1, "Intro"],
      [2, ""],
      [3, "- a"],
      { removed: 4, text: "  more" },
      [4, ""],
      [5, "Last"],
    ];
    const table = mount(path, [hunk], BASE);
    const blocks = await render(table, path);
    expect(blocks.map((block) => block.dataset.mdrChanged)).toEqual([
      undefined,
      "modified",
      undefined,
    ]);
    expect(blocks[1]!.querySelector(".mdr-previous")?.textContent).toContain("more");
    expect(visible(table)).toHaveLength(0);
  });

  it("keeps blocks apart that the split layout puts side by side but have nothing in common", async () => {
    serve({ [BASE]: "Kept\n\n```\none\ntwo\n```\n\nLast", [COMMIT]: "Kept\n\nNew\n\nLast" });
    const path = uniquePath();
    const hunk: Row[] = [
      [1, "Kept"],
      [2, ""],
      [3, "New", true],
      { removed: 4, text: "one" },
      { removed: 5, text: "two" },
      { removed: 6, text: "```" },
      [4, ""],
      [5, "Last"],
    ];
    const table = mount(path, [hunk], BASE);
    const paired = table.querySelector('td[data-line-number="3"]')!.parentElement!;
    paired.firstElementChild!.insertAdjacentHTML(
      "afterend",
      `<td data-diff-cell="text" data-diff-side="left" data-line-number="3">${code("```", "deletion")}</td>`,
    );
    const blocks = await render(table, path);
    expect(blocks.map((block) => block.dataset.mdrChanged)).toEqual([
      undefined,
      "removed",
      "added",
      undefined,
    ]);
    expect(blocks[1]!.querySelector("pre")?.textContent).toBe("one\ntwo\n");
    expect(blocks[2]!.querySelector(".mdr-prev")).toBeNull();
    expect(visible(table)).toHaveLength(0);
  });

  it("keeps the source when the old file does not match", async () => {
    serve({ [BASE]: `moved\n${before}`, [COMMIT]: after });
    const path = uniquePath();
    const table = mount(path, [rows], BASE);
    await render(table, path);
    expect(visible(table)).toHaveLength(gone.length);
  });

  it("renders a file the diff deletes", async () => {
    serve({ [BASE]: "# Old\n\nText" });
    const path = uniquePath();
    const hunk = ["# Old", "", "Text"].map((text, index) => ({ removed: index + 1, text }));
    const table = mount(path, [hunk], BASE);
    const blocks = await render(table, path);
    expect(blocks.map((block) => block.dataset.mdrChanged)).toEqual(["removed", "removed"]);
    expect(table.dataset.mdr).toBe("on");
  });

  it("opens the comment form on the removed lines", async () => {
    serve({ [BASE]: before, [COMMIT]: after });
    const path = uniquePath();
    const table = mount(path, [rows], BASE);
    const blocks = await render(table, path);
    const opened = vi.fn();
    const clicked: string[] = [];
    for (const cell of table.querySelectorAll<HTMLElement>('td[data-diff-side="left"]')) {
      if (cell.dataset.diffCell === "line-number")
        cell.addEventListener("click", () => clicked.push(cell.textContent!));
      else
        cell.addEventListener(
          "mouseover",
          () => {
            const button = document.createElement("button");
            button.setAttribute("aria-label", "Add comment");
            button.addEventListener("click", () => opened(cell.dataset.lineNumber));
            cell.append(button);
          },
          { once: true },
        );
    }
    blocks[2]!.querySelector<HTMLElement>(".mdr-add")!.click();
    await vi.waitFor(() => expect(opened).toHaveBeenCalledWith("7"));
    expect(clicked).toEqual(["5", "7"]);
  });

  it("maps a selection to removed lines, but not across versions", async () => {
    serve({ [BASE]: before, [COMMIT]: after });
    const path = uniquePath();
    const table = mount(path, [rows], BASE);
    const blocks = await render(table, path);
    const select = (from: Element, to: Element) => {
      const range = document.createRange();
      range.setStart(from.firstChild!, 0);
      range.setEnd(to.firstChild!, 1);
      const selection = document.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
      return selectedLines(selection);
    };
    const [heading, link] = [blocks[1]!.querySelector("h2")!, blocks[2]!.querySelector("a")!];
    const lines = select(heading, link)!;
    expect(label(lines)).toBe("Comment on removed lines 3–7");
    expect(select(heading, blocks[3]!.querySelector("p")!)).toBeNull();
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
