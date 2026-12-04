import { describe, expect, it } from "vitest";
import { hiddenChanges, wordDiff } from "@/lib/render/hidden-changes";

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

describe("wordDiff", () => {
  it("marks only the words that differ", () => {
    const { before, after } = wordDiff(
      "a diff, while the code",
      "a diff, and a button, while the code",
    );
    expect(before).toEqual([{ text: "a diff, while the code", changed: false }]);
    expect(after).toEqual([
      { text: "a diff, ", changed: false },
      { text: "and a button, ", changed: true },
      { text: "while the code", changed: false },
    ]);
  });
});
