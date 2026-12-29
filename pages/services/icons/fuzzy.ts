/**
 * Fuzzy match of "Filter by name" (icons.entry.tsx): letters of the query have to appear in the text in the same
 * order, not necessarily next to each other ("dwnfr" finds "download-four"). No DOM: ./fuzzy.test.ts
 */

export type FuzzyMatch = {
  /** indexes of the matched letters of the text, for highlighting */
  positions: number[];
  /** lower is better: whole piece before scattered letters, then fewer gaps, then earlier in the text */
  score: number;
};

/**
 * null: no match. Empty query matches everything. Case and spaces of the query are ignored.
 */
export function fuzzyMatch(text: string, query: string): FuzzyMatch | null {
  const where = text.toLowerCase();
  const letters = query.toLowerCase().replace(/\s+/g, "");

  if (letters === "") {
    return { positions: [], score: 0 };
  }

  const whole = where.indexOf(letters);

  if (whole !== -1) {
    return { positions: Array.from(letters, (_, i) => whole + i), score: whole };
  }

  // the tightest occurrence: the first letter found first is often not the best place to start from
  let best: FuzzyMatch | null = null;

  for (let start = where.indexOf(letters[0]); start !== -1; start = where.indexOf(letters[0], start + 1)) {
    const positions = [start];

    for (let i = 1; i < letters.length; i += 1) {
      const next = where.indexOf(letters[i], positions[i - 1] + 1);

      if (next === -1) {
        return best;
      }

      positions.push(next);
    }

    const gaps = positions[positions.length - 1] - start + 1 - letters.length;
    const score = 1000 + gaps * 100 + start;

    if (best === null || score < best.score) {
      best = { positions, score };
    }
  }

  return best;
}

/**
 * Ids matching the query, the best first. Equal ones (and all for an empty query) keep their order.
 */
export function fuzzyFilter(ids: string[], query: string): string[] {
  const found: { id: string; score: number }[] = [];

  for (const id of ids) {
    const match = fuzzyMatch(id, query);

    if (match) {
      found.push({ id, score: match.score });
    }
  }

  return found.sort((a, b) => a.score - b.score).map((item) => item.id);
}
