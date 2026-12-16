// "Open in Éleve" (issues #60, #73): opens Éleve's paste screen (eleve.cyclebyte.dev/app/,
// "Paste a job. Get the packet.") with the job's title, company, link and description filled
// in, so you can build a résumé and cover letter for that exact posting.
//
// The description goes in the URL fragment (after #), which browsers never send to a server.
// The title and link also go in the query, which the paste screen has always read (its share
// target), so the job's name and link arrive even where the fragment is not read yet.

export const ELEVE = 'https://eleve.cyclebyte.dev/app/';
const MAX_JD = 20000;

export function eleveUrl({ title = '', company = '', url = '', jd = '' }) {
  const frag = new URLSearchParams();
  if (title) frag.set('title', title);
  if (company) frag.set('company', company);
  if (url) frag.set('url', url);
  if (jd) frag.set('jd', jd.length > MAX_JD ? jd.slice(0, MAX_JD) : jd);
  const q = new URLSearchParams();
  if (title) q.set('title', company ? `${title} at ${company}` : title);
  if (url) q.set('url', url);
  const query = q.toString();
  return `${ELEVE}${query ? '?' + query : ''}${frag.toString() ? '#' + frag.toString() : ''}`;
}

/**
 * Opens Éleve for a posting. With an id the description is fetched from this site first;
 * the window is opened at once (so pop-up blockers allow it) and pointed at Éleve after.
 */
export async function openInEleve({ id = null, title, company, url, jd: given = '' }) {
  const win = window.open('about:blank', '_blank');
  let jd = given ?? '';
  if (id !== null && !jd) {
    try {
      const r = await fetch(`/api/postings/${encodeURIComponent(id)}`);
      if (r.ok) {
        const post = await r.json();
        jd = post.description ?? '';
        url ||= post.url ?? '';
      }
    } catch { /* open it without the description */ }
  }
  const target = eleveUrl({ title, company, url, jd });
  if (win) { win.opener = null; win.location.href = target; } else window.location.href = target;
}
