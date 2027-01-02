// Work that takes turns, so that many visitors at once are neither many questions to the database (#340) nor many
// requests to one employer's hiring system (#549).

/** There is no room to wait either: the visitor is told to come back (HTTP 503). */
export class TooBusy extends Error {
  constructor() { super('Too busy right now. Try again in a moment.'); }
}

/** At most `n` of the jobs given to it run at once, and `waiting` more wait their turn; one above that fails at once with `full`. */
export function turns(n: number, waiting: number, full: () => Error = () => new TooBusy()) {
  let busy = 0;
  const line: (() => void)[] = [];
  return async <T>(job: () => Promise<T>): Promise<T> => {
    if (busy < n) busy++;
    else if (line.length < waiting) await new Promise<void>((ok) => { line.push(ok); });
    else throw full();
    // The place goes straight to the next in line, so nobody who comes in between can take it too.
    try { return await job(); } finally { const next = line.shift(); if (next) next(); else busy--; }
  };
}
