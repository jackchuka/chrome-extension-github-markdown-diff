import { describe, expect, it } from "vitest";
import { markChanges } from "@/lib/render/inline-changes";

const element = (html: string) => {
  const body = document.createElement("div");
  body.innerHTML = html;
  return body;
};

function marked(before: string, after: string) {
  const body = element(after);
  const text = body.textContent;
  markChanges(body, element(before), { mark: "mdr-added", showOther: true });
  const all = (selector: string) => [...body.querySelectorAll<HTMLElement>(selector)];
  return {
    body,
    text,
    added: all(".mdr-added").map((mark) => mark.textContent),
    removed: all(".mdr-other").map((mark) => mark.dataset.mdrText),
  };
}

describe("markChanges", () => {
  it("marks words across inline elements without changing the text", () => {
    const { body, text, added, removed } = marked(
      "<p>Set <code>old_name</code> to one\nvalue.</p>",
      "<p>Set <code>newName</code> to <em>another</em>\nvalue.</p>",
    );
    expect(added).toEqual(["newName", "another"]);
    expect(removed).toEqual(["old_name", "one"]);
    expect(body.textContent).toBe(text);
    expect(body.querySelector("code .mdr-other + .mdr-added")).not.toBeNull();
  });

  it("shows words removed from the end of a text", () => {
    const { body, removed } = marked("<p>Kept. Gone now.</p>\n", "<p>Kept.</p>\n");
    expect(removed.map((text) => text!.trim())).toEqual(["Gone now."]);
    expect(body.querySelector("p > .mdr-other")).not.toBeNull();
  });

  it("compares code line by line", () => {
    const { body, text, added, removed } = marked(
      "<pre><code>one();\ntwo();\nthree(a, b);\n</code></pre>",
      "<pre><code>one();\nthree(a, c);\n</code></pre>",
    );
    expect(removed).toEqual(["two();\n", "b"]);
    expect(added).toEqual(["c"]);
    expect(body.textContent).toBe(text);
  });

  it("compares tables by row and cell", () => {
    const table = (rows: string[][]) =>
      `<table><thead><tr><th>Name</th><th>About</th></tr></thead><tbody>${rows
        .map((cells) => `<tr data-mdr-line="1">${cells.map((c) => `<td>${c}</td>`).join("")}</tr>`)
        .join("")}</tbody></table>`;
    const { body, added, removed } = marked(
      table([
        ["kind", "the kind of thing"],
        ["gone", "nothing alike here"],
      ]),
      table([
        ["kind", "the sort of thing"],
        ["fresh", "a brand new row"],
      ]),
    );
    expect([added, removed]).toEqual([["sort"], ["kind"]]);
    const rows = [...body.querySelectorAll<HTMLTableRowElement>("tbody tr")];
    expect(rows.map((row) => [row.cells[0]?.textContent, row.dataset.mdrChanged])).toEqual([
      ["kind", undefined],
      ["gone", "removed"],
      ["fresh", "added"],
    ]);
    expect(rows[1]!.dataset.mdrLine).toBeUndefined();
  });
});
