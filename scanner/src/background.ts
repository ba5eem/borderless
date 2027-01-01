// Work that goes on after its request was answered: a scan the owner started, a check, an email. Told to
// stop, the server waits for it before it closes the database (#379).

/** Keeps count of work under way. `idle` resolves when there is none left, what it started meanwhile included. */
export function background() {
  const on = new Set<Promise<unknown>>();
  return {
    track<T>(work: Promise<T>): Promise<T> {
      const gone = () => { on.delete(work); };
      on.add(work);
      work.then(gone, gone);
      return work;
    },
    async idle(): Promise<void> { while (on.size) await Promise.allSettled(on); },
    get size() { return on.size; },
  };
}
export type Background = ReturnType<typeof background>;
