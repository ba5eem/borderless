// For what cannot be missing (#546): checked, with an error that says what was. Where something may really be absent the
// code says what happens then, and does not use these.

/** `x`, which is there. `what` names it for whoever reads the error. */
export function sure<T>(x: T, what: string): NonNullable<T> {
  if (x === null || x === undefined) throw new Error(`Missing: ${what}`);
  return x;
}
/** The item at `i`, which the list has. */
export function itemAt<T>(list: ArrayLike<T>, i: number): T {
  if (!(i in list)) throw new Error(`No item ${i} in a list of ${list.length}`);
  return list[i] as T;
}
