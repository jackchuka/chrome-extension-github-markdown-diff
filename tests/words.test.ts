import { describe, expect, it } from "vitest";
import { align } from "@/lib/diff/align";
import { similarity, wordDiff } from "@/lib/diff/words";

const show = (before: string, after: string) =>
  wordDiff(before, after)
    .map(({ text, kind }) =>
      kind === "same" ? text : kind === "added" ? `{+${text}+}` : `[-${text}-]`,
    )
    .join("");

describe("wordDiff", () => {
  it("marks only the words that differ", () => {
    expect(show("set use_name to true", "set useName to true")).toBe(
      "set [-use_name-]{+useName+} to true",
    );
  });

  it("reads a rewritten phrase as one change", () => {
    expect(show("the old short text", "the new long text")).toBe(
      "the [-old short-]{+new long+} text",
    );
  });

  it("does not take a line wrapped elsewhere for a change", () => {
    expect(show("one two\nthree", "one\ntwo three")).toBe("one\ntwo three");
  });

  it("splits text without spaces into words", () => {
    expect(show("設定を変更します", "設定を削除します")).toBe("設定を[-変更-]{+削除+}します");
  });
});

describe("similarity", () => {
  it("compares the words two texts share", () => {
    expect(similarity("a b c d", "a b c x")).toBe(0.75);
    expect(similarity("one two", "three four")).toBe(0);
    expect(similarity("", "")).toBe(1);
  });
});

describe("align", () => {
  it("pairs in order and leaves items without a match alone", () => {
    const score = (a: string, b: string) => (a[0] === b[0] ? 1 : 0);
    expect(align(["a1", "x", "b1"], ["a2", "b2", "c"], score)).toEqual([
      ["a1", "a2"],
      ["x", null],
      ["b1", "b2"],
      [null, "c"],
    ]);
  });
});
