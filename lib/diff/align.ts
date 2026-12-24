export type Pair<A, B> =
  | [before: A, after: B]
  | [before: A, after: null]
  | [before: null, after: B];

/** Below this share of common words, two texts read better apart than merged. */
export const ALIKE = 0.5;

/**
 * Pairs the items of two lists in order, for the highest total score. Items
 * that score 0 are never paired; what stays alone comes out with null, the old
 * ones before the new ones.
 */
export function align<A, B>(
  before: A[],
  after: B[],
  score: (before: A, after: B) => number,
): Pair<A, B>[] {
  const scores = before.map((a) => after.map((b) => score(a, b)));
  const best = Array.from({ length: before.length + 1 }, () =>
    Array.from<number>({ length: after.length + 1 }).fill(0),
  );
  for (let i = before.length - 1; i >= 0; i--)
    for (let j = after.length - 1; j >= 0; j--) {
      const paired = scores[i]![j]! > 0 ? scores[i]![j]! + best[i + 1]![j + 1]! : 0;
      best[i]![j] = Math.max(paired, best[i + 1]![j]!, best[i]![j + 1]!);
    }
  const pairs: Pair<A, B>[] = [];
  let i = 0;
  let j = 0;
  while (i < before.length || j < after.length) {
    const here = best[i]![j]!;
    if (i < before.length && best[i + 1]![j] === here) pairs.push([before[i++]!, null]);
    else if (j < after.length && best[i]![j + 1] === here) pairs.push([null, after[j++]!]);
    else pairs.push([before[i++]!, after[j++]!]);
  }
  return pairs;
}
