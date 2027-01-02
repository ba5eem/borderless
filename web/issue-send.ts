// Sends an issue to the server: the one of the New issue form (issue.ts), and the one for an employer you leave out (avoid.ts).

/** What the server said about an issue it filed. */
interface Filed { issue: { url: string; number: number }; already?: boolean }

/** Sends an issue to the server, which files it. An error says with `lost` when no answer tells what became of it, so it may have arrived (#492). */
export async function sendIssue(issue: object): Promise<Filed> {
  let lost = true;
  try {
    const r = await fetch('/api/issues', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(issue) });
    const data = await r.json().catch(() => ({}));
    lost = r.status === 502 || r.status === 504;
    if (!r.ok) throw new Error(data.error || `The server answered ${r.status}`);
    return data;
  } catch (err) { throw Object.assign(err as Error, { lost }); }
}
