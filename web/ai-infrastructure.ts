// /ai-infrastructure: a link to a part (#evals) also opens its "How it works". Without this the page
// still works: the sections are plain <details>.

function open() {
  const at = document.getElementById(location.hash.slice(1));
  const how = at?.querySelector('details') ?? at?.closest('details');
  if (!at || !how) return;
  how.open = true;
  at.scrollIntoView();
}
addEventListener('hashchange', open);
// The link to where you already are changes no address, so it is heard as a click.
document.querySelector('.jump')?.addEventListener('click', (e) => { if (e.target instanceof HTMLAnchorElement && e.target.hash === location.hash) open(); });
open();
