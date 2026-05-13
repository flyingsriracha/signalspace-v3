/**
 * Fuzzy Search — Workspace Module
 *
 * Simple fuzzy matching for the Command Bar.
 * Matches characters in order (not necessarily contiguous).
 * Returns a score: lower is better, -1 means no match.
 *
 * Requirements: 21.8
 */

export interface FuzzyResult<T> {
  item: T;
  score: number;
}

/**
 * Score a single candidate string against a query.
 * Returns -1 if no match, otherwise a non-negative score (lower = better).
 *
 * Scoring:
 * - Consecutive character matches are rewarded (lower penalty).
 * - Matches at word boundaries (after space, hyphen, uppercase) are rewarded.
 * - Earlier matches in the string are rewarded.
 */
export function fuzzyScore(query: string, candidate: string): number {
  const q = query.toLowerCase();
  const c = candidate.toLowerCase();

  if (q.length === 0) return 0;
  if (q.length > c.length) return -1;

  let score = 0;
  let qi = 0;
  let prevMatchIndex = -2;

  for (let ci = 0; ci < c.length && qi < q.length; ci++) {
    if (c[ci] === q[qi]) {
      // Bonus for consecutive matches
      const consecutive = ci === prevMatchIndex + 1;
      // Bonus for word boundary match
      const boundary = ci === 0 || c[ci - 1] === ' ' || c[ci - 1] === '-';

      score += ci; // penalize later positions
      if (!consecutive) score += 5;
      if (boundary) score -= 3;

      prevMatchIndex = ci;
      qi++;
    }
  }

  // All query chars must be matched
  if (qi < q.length) return -1;

  return Math.max(0, score);
}

/**
 * Filter and rank an array of items by fuzzy matching a query against
 * a text extracted from each item via `getText`.
 *
 * Returns items sorted by score (best first), excluding non-matches.
 */
export function fuzzyFilter<T>(
  items: readonly T[],
  query: string,
  getText: (item: T) => string,
): FuzzyResult<T>[] {
  if (!query.trim()) {
    return items.map((item) => ({ item, score: 0 }));
  }

  const results: FuzzyResult<T>[] = [];

  for (const item of items) {
    const text = getText(item);
    const score = fuzzyScore(query, text);
    if (score >= 0) {
      results.push({ item, score });
    }
  }

  results.sort((a, b) => a.score - b.score);
  return results;
}
