// The app's version, shown in the bottom bar and on the plain pages. Bump it with each release
// (docs/RELEASE.md): MAJOR for a change that breaks saved data or links, MINOR for something
// new that a job seeker would use, PATCH for everything else.
export const VERSION = '1.21.3';
export const RELEASED = '2027-01-02';

/** Fills every [data-version] on a plain page (about, features, privacy, terms). */
export function stampVersion(root = document) {
  for (const el of root.querySelectorAll('[data-version]')) {
    el.textContent = 'v' + VERSION;
    el.title = 'Borderless v' + VERSION + ', released ' + RELEASED;
  }
}
if (typeof document !== 'undefined' && document.querySelector('[data-version]')) stampVersion();
