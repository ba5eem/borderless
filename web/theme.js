// Sets the saved theme on <html> before the page paints, so there is no flash of the default.
// A plain script, loaded in <head> ahead of the stylesheets' first paint; themes.js has the picker. It also
// gives the app a second try when its script did not load (below).
(function () {
  try {
    var t = localStorage.getItem('borderless.theme');
    if (t && /^[a-z]{1,20}$/.test(t)) document.documentElement.setAttribute('data-theme', t);
  } catch (e) { /* storage blocked: the default theme */ }
  // Back in a tab that has shown the app: its data is here already, so the outline waits a moment (boot.css, #405).
  try { if (sessionStorage.getItem('borderless.drawn')) document.documentElement.setAttribute('data-back', ''); } catch (e) { /* storage blocked */ }
})();

// A page that arrives just as a new version goes live can name a script that is already gone (#346). The app
// would never start, so the page is asked for once more, and no more than once: that it was is kept with this entry of the tab's history.
addEventListener('error', function (e) {
  var s = e.target;
  if (!s || s.localName !== 'script' || s.type !== 'module') return;
  if (history.state && history.state.again) return;
  history.replaceState(Object.assign({}, history.state, { again: true }), '');
  location.reload();
}, true);
