import { diffArrays } from "diff";

export interface Part {
  text: string;
  kind: "same" | "added" | "removed";
}

const segmenter = new Intl.Segmenter(undefined, { granularity: "word" });
const HAS_WORD = /[\p{L}\p{N}]/u;

const words = (text: string) => [...segmenter.segment(text)].map(({ segment }) => segment);
const isSpace = (text: string) => text.trim() === "";

/**
 * Compares two texts word by word. What is left between two changes without a
 * word of its own, such as a space or a comma, is folded into them, so that a
 * rewritten phrase reads as one change. A removal comes before the addition
 * that replaces it. Lines wrapped elsewhere are not a change.
 */
export function wordDiff(before: string, after: string): Part[] {
  const runs = diffArrays(words(before), words(after), {
    comparator: (a, b) => a === b || (isSpace(a) && isSpace(b)),
  });
  const parts: Part[] = [];
  let removed = "";
  let added = "";
  const flush = () => {
    if (removed) parts.push({ text: removed, kind: "removed" });
    if (added) parts.push({ text: added, kind: "added" });
    removed = added = "";
  };
  runs.forEach((run, index) => {
    const text = run.value.join("");
    if (run.removed) removed += text;
    else if (run.added) added += text;
    else if ((removed || added) && index < runs.length - 1 && !HAS_WORD.test(text)) {
      removed += text;
      added += text;
    } else {
      flush();
      parts.push({ text, kind: "same" });
    }
  });
  flush();
  return parts;
}

/** The share of words two texts have in common, from 0 to 1, wherever they stand. */
export function similarity(before: string, after: string): number {
  const [a, b] = [before, after].map((text) => words(text).filter((word) => HAS_WORD.test(word)));
  if (a!.length + b!.length === 0) return before.trim() === after.trim() ? 1 : 0;
  const counts = new Map<string, number>();
  for (const word of a!) counts.set(word, (counts.get(word) ?? 0) + 1);
  let common = 0;
  for (const word of b!) {
    const left = counts.get(word) ?? 0;
    if (left === 0) continue;
    counts.set(word, left - 1);
    common++;
  }
  return (2 * common) / (a!.length + b!.length);
}
