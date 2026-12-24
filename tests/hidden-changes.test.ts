import { describe, expect, it } from "vitest";
import { hiddenChanges } from "@/lib/render/hidden-changes";

describe("hiddenChanges", () => {
  it("finds changed alt text and link URLs", () => {
    const changes = hiddenChanges(
      '<p><img src="a.png" alt="old words"> <a href="/one">Docs</a></p>',
      '<p><img src="a.png" alt="new words"> <a href="/two">Docs</a></p>',
    );
    expect(changes).toEqual([
      { label: "Image alt text", before: "old words", after: "new words" },
      { label: "Link URL “Docs”", before: "/one", after: "/two" },
    ]);
  });

  it("ignores elements added or removed, which the rendering shows", () => {
    expect(hiddenChanges('<img alt="a">', '<img alt="b"><img alt="c">')).toEqual([]);
  });
});
