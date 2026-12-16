// "Open in Éleve" (issue #60): opens the résumé scanner at eleve.cyclebyte.dev with the job's
// title, company, link and description already filled in, so you can check your résumé
// against that exact posting. Everything goes in the URL fragment (after #), which browsers
// never send to a server, and Éleve reads your résumé in your browser too.

export const ELEVE = 'https://eleve.cyclebyte.dev/scan/';
const MAX_JD = 20000;

export function eleveUrl({ title = '', company = '', url = '', jd = '' }) {
  const p = new URLSearchParams();
  if (title) p.set('title', title);
  if (company) p.set('company', company);
  if (url) p.set('url', url);
  if (jd) p.set('jd', jd.length > MAX_JD ? jd.slice(0, MAX_JD) : jd);
  return `${ELEVE}#${p.toString()}`;
}

/**
 * Opens Éleve for a posting. With an id the description is fetched from this site first;
 * the window is opened at once (so pop-up blockers allow it) and pointed at Éleve after.
 */
export async function openInEleve({ id = null, title, company, url }) {
  const win = window.open('about:blank', '_blank');
  let jd = '';
  if (id !== null) {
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
