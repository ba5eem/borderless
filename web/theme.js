// Sets the saved theme on <html> before the page paints, so there is no flash of the default.
// A plain script, loaded in <head> ahead of the stylesheets' first paint; themes.js has the picker.
(function () {
  try {
    var t = localStorage.getItem('borderless.theme');
    if (t && /^[a-z]{1,20}$/.test(t)) document.documentElement.setAttribute('data-theme', t);
  } catch (e) { /* storage blocked: the default theme */ }
})();
