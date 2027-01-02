// The last answer, kept while what it was worked out from stays the same (#529). For what every drawing of the page
// asks and only a few things change: the Watchlist's number, the applications that are due, the roles a word finds.

/** Returns (from, make): what make() gave last time when everything in `from` is the same as then, else a new one. */
export function createLast<T>() {
  let last: { from: readonly unknown[]; value: T } | null = null;
  return (from: readonly unknown[], make: () => T): T => {
    const was = last;
    if (was && was.from.length === from.length && from.every((x, i) => Object.is(x, was.from[i]))) return was.value;
    const value = make();
    last = { from, value };
    return value;
  };
}
