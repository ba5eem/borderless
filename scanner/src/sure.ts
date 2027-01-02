// What the code knows to be there and the types cannot. Each of these looks, and fails with words where it is not,
// so a wrong index or an empty answer stops here instead of going on as "undefined" (#546).

/** The item at a place the list is known to have: an index that came from the list, or a part of a pattern that always matches something. */
export function itemAt<T>(list: ArrayLike<T>, i: number): T {
  const item = list[i];
  if (item === undefined) throw new RangeError(`There is no item ${i} in a list of ${list.length}`);
  return item;
}

/** The only row of a query that always answers with one: a count, or an INSERT ... RETURNING. */
export function one<T>({ rows }: { rows: T[] }): T {
  const [row] = rows;
  if (row === undefined) throw new Error('The database answered without the row that was asked for');
  return row;
}
