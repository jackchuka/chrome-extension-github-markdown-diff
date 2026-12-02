import { beforeEach, describe, expect, it } from "vitest";
import {
  collectSegments,
  headCommit,
  isAddition,
  lineNumber,
  markdownTables,
  textCell,
} from "@/lib/github/diff-table";

type Line = {
  left?: number;
  right?: number;
  text: string;
  type?: "addition" | "deletion" | "context";
};

const code = (text: string, type: string) =>
  `<code data-diff-type="${type}"><div data-diff-text-inner="true">${text}</div></code>`;

function unifiedRow({ left, right, text, type = "addition" }: Line): string {
  const side = right === undefined ? "left" : "right";
  return `<tr>
    <td data-diff-cell="${left === undefined ? "empty" : "line-number"}" data-diff-side="left">${left ?? ""}</td>
    <td data-diff-cell="${right === undefined ? "empty" : "line-number"}" data-diff-side="right">${right ?? ""}</td>
    <td data-diff-cell="text" data-diff-side="${side}" data-line-number="${right ?? left}">${code(text, type)}</td>
  </tr>`;
}

function splitRow(left: Line | null, right: Line | null): string {
  const half = (line: Line | null, side: string) =>
    line
      ? `<td data-diff-cell="line-number" data-diff-side="${side}">${line.left ?? line.right}</td>
         <td data-diff-cell="text" data-diff-side="${side}" data-line-number="${line.left ?? line.right}">${code(line.text, line.type ?? "context")}</td>`
      : `<td data-diff-cell="empty" data-diff-side="${side}"></td><td data-diff-cell="empty" data-diff-side="${side}"></td>`;
  return `<tr>${half(left, "left")}${half(right, "right")}</tr>`;
}

const hunk = (header: string) => `<tr><td colspan="4" data-diff-cell="hunk">${header}</td></tr>`;

function mount(path: string, rows: string[]): HTMLTableElement {
  document.body.innerHTML = `<div id="diff-abc"><table aria-label="Diff for: ${path}"><tbody>${rows.join("")}</tbody></table></div>`;
  return document.querySelector("table")!;
}

beforeEach(() => {
  document.body.innerHTML = "";
});

describe("markdownTables", () => {
  it("picks up Markdown diffs only", () => {
    mount("docs/guide.md", []);
    expect(markdownTables().map(({ path }) => path)).toEqual(["docs/guide.md"]);
    mount("src/index.ts", []);
    expect(markdownTables()).toEqual([]);
  });
});

describe("collectSegments", () => {
  it("reads a newly added file in the unified layout", () => {
    const table = mount("docs/guide.md", [
      hunk("@@ -0,0 +1,2 @@"),
      unifiedRow({ right: 1, text: "# Guide" }),
      unifiedRow({ right: 2, text: "Body" }),
    ]);
    const { segments, hunkRows, isNewFile } = collectSegments(table);
    expect(isNewFile).toBe(true);
    expect(hunkRows).toHaveLength(1);
    expect(segments.map((segment) => segment.lines)).toEqual([["# Guide", "Body"]]);
    expect(lineNumber(segments[0]!.rows[1]!)).toBe("2");
  });

  it("skips deleted lines and splits on hunk headers in the unified layout", () => {
    const table = mount("README.md", [
      hunk("@@ -1,2 +1,2 @@"),
      unifiedRow({ left: 1, right: 1, text: "kept", type: "context" }),
      unifiedRow({ left: 2, text: "old", type: "deletion" }),
      unifiedRow({ right: 2, text: "new" }),
      hunk("@@ -10,1 +10,1 @@"),
      unifiedRow({ left: 10, right: 10, text: "later", type: "context" }),
    ]);
    const { segments, deletedRows, isNewFile } = collectSegments(table);
    expect(isNewFile).toBe(false);
    expect(deletedRows).toHaveLength(1);
    expect(deletedRows[0]!.textContent).toContain("old");
    expect(segments.map((segment) => segment.lines)).toEqual([["kept", "new"], ["later"]]);
    expect(segments[0]!.rows.map(isAddition)).toEqual([false, true]);
  });

  it("takes the right-hand side in the split layout", () => {
    const table = mount("README.md", [
      hunk("@@ -1,2 +1,2 @@"),
      splitRow({ left: 1, text: "kept" }, { right: 1, text: "kept" }),
      splitRow(
        { left: 2, text: "old", type: "deletion" },
        { right: 2, text: "new", type: "addition" },
      ),
      splitRow({ left: 3, text: "removed", type: "deletion" }, null),
      splitRow(null, { right: 3, text: "added", type: "addition" }),
    ]);
    const { segments, deletedRows } = collectSegments(table);
    expect(deletedRows).toHaveLength(1);
    expect(deletedRows[0]!.textContent).toContain("removed");
    expect(segments.map((segment) => segment.lines)).toEqual([["kept", "new", "added"]]);
    expect(textCell(segments[0]!.rows[1]!)?.dataset.diffSide).toBe("right");
  });

  it("ignores rows this extension inserted", () => {
    const table = mount("README.md", [unifiedRow({ right: 1, text: "a" })]);
    table.tBodies[0]!.insertAdjacentHTML(
      "afterbegin",
      '<tr data-mdr-block><td data-diff-cell="text" data-diff-side="right">x</td></tr>',
    );
    expect(collectSegments(table).segments[0]!.lines).toEqual(["a"]);
  });
});

describe("headCommit", () => {
  it("reads the head commit from embedded page data", () => {
    const oid = "0123456789abcdef0123456789abcdef01234567";
    document.body.innerHTML = `<script type="application/json">{"baseOid":"${"f".repeat(40)}","headOid":"${oid}"}</script>`;
    expect(headCommit()).toBe(oid);
  });

  it("returns null when the page has no such data", () => {
    expect(headCommit()).toBeNull();
  });
});
