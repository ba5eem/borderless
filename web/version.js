// The app's version, shown in the bottom bar and on the plain pages. Bump it with each release
// (docs/RELEASE.md): MAJOR for a change that breaks saved data or links, MINOR for new features,
// PATCH for fixes.
export const VERSION = '1.0.0';
export const RELEASED = '2026-12-17';

/** Fills every [data-version] on a plain page (about, features, privacy, terms). */
export function stampVersion(root = document) {
  for (const el of root.querySelectorAll('[data-version]')) {
    el.textContent = 'v' + VERSION;
    el.title = 'Borderless v' + VERSION + ', released ' + RELEASED;
  }
}
if (typeof document !== 'undefined' && document.querySelector('[data-version]')) stampVersion();
