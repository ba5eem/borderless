// An application typed in for an employer Borderless does not have (#408): asks whether to add it, then for
// its website and careers page. Signed in, the owner adds it to the list for everyone. A visitor keeps the two
// links with their own applications, in this browser; asking for the employer on Borderless is a public GitHub
// issue that they open and send themselves, with the employer's name and links in it and nothing about them.

import { ext, h, safeUrl, mountDialog } from './dom.ts';
import { validRepo, serverRepo } from './report.ts';
import { sure } from './sure.ts';
import type { CompanyLinks } from './types.ts';

export interface NewEmployer extends CompanyLinks { name: string }
export interface AddCompanyOptions {
  /** Keeps the links with every application to that employer typed in here. */
  keep(x: NewEmployer): void;
  /** Adds it to Borderless, when the owner is signed in. → its id */
  publish(): ((x: NewEmployer) => Promise<string>) | null;
  /** It is on Borderless now, under this id. */
  added(name: string, id: string): void;
}

/** A web address as people type it: "acme.com" is fine. Null when it is not one. Pure. */
export function webAddress(text: string): string | null {
  const t = text.trim();
  if (!t || /\s/.test(t)) return null;
  const url = safeUrl(/^[a-z][a-z\d+.-]*:/i.test(t) && !/^[\w.-]+:\d+(?:\/|$)/.test(t) ? t : `https://${t}`);
  try { return url && /^[^.]+(?:\.[^.]+)+$/.test(new URL(url).hostname) ? new URL(url).href : null; } catch { return null; }
}
/** The public issue a visitor can send: the employer and its two links, nothing else. Pure. */
export function employerIssue(x: NewEmployer, repo?: string): string {
  const code = (v: string | undefined) => (v ? `\`${v.replace(/`/g, "'").replace(/\s+/g, ' ')}\`` : '–');
  const q = new URLSearchParams({ title: `Add a company: ${x.name}`.slice(0, 240), body: `Please add this employer.\n\n- Company: ${code(x.name)}\n- Website: ${code(x.website)}\n- Careers page: ${code(x.careers)}\n`, labels: 'from-app' });
  return `https://github.com/${validRepo(repo)}/issues/new?${q}`;
}

export function createAddCompany(ctx: AddCompanyOptions) {
  const dialog = h('dialog', { class: 'settings add-app', 'aria-label': 'Add a company' });
  const close = () => dialog.close();
  const draw = (title: string, ...kids: (HTMLElement | null)[]) => dialog.replaceChildren(h('div', { class: 'shead' }, h('h2', { class: 'h' }, title), h('button', { class: 'jb', type: 'button', onclick: close }, 'Close')), ...kids.filter(Boolean) as HTMLElement[]);

  function ask(name: string) {
    draw('Add a company', h('section', null, h('p', null, h('strong', null, `${name} is not on Borderless yet. Add it?`)),
      h('p', { class: 'mut hint' }, 'Your application is saved either way.'),
      h('div', { class: 'row' }, h('button', { class: 'sg on', type: 'button', onclick: () => details({ name }) }, 'Add it'), h('button', { class: 'sg', type: 'button', onclick: close }, 'Not now'))));
    show();
    dialog.querySelector<HTMLElement>('.sg.on')?.focus();
  }
  function details(had: NewEmployer) {
    const publish = ctx.publish(), bad = h('p', { class: 'snote', role: 'alert', hidden: true });
    const field = (id: string, label: string, value: string | undefined, hint: string | null, required = false) => { const el = h('input', { class: 'inp', id, type: 'text', inputmode: 'url', autocomplete: 'off', maxlength: 500, placeholder: 'https://…', value: value ?? '', required }); return [el, h('label', { class: 'fld', for: id }, h('span', { class: 'lbl' }, label), el, hint ? h('span', { class: 'mut hint' }, hint) : null)] as const; };
    const [site, siteF] = field('ac-site', 'Website', had.website, null, true), [jobs, jobsF] = field('ac-jobs', 'Careers page (optional)', had.careers, 'Where its open jobs are listed.');
    const go = h('button', { class: 'sg on', type: 'submit' }, publish ? 'Add to Borderless' : 'Save');
    const say = (text: string) => { bad.hidden = false; bad.textContent = text; };
    const submit = async (e: SubmitEvent) => {
      e.preventDefault();
      const website = webAddress(site.value), careers = jobs.value.trim() ? webAddress(jobs.value) : undefined;
      if (!website) { say('The website should look like https://example.com'); site.focus(); return; }
      if (careers === null) { say('The careers page should look like https://example.com/careers'); jobs.focus(); return; }
      const x: NewEmployer = { name: had.name, website, ...(careers ? { careers } : {}) };
      ctx.keep(x);
      if (!publish) { await kept(x); return; }
      go.disabled = true;
      try { ctx.added(x.name, await publish(x)); } catch (err) { go.disabled = false; say(`Kept with your application, but not added to Borderless: ${(err as Error).message}`); return; }
      draw('Add a company', h('section', null, h('p', { role: 'status' }, `${x.name} is on Borderless. Its job board is being looked for now.`), h('div', { class: 'row' }, h('button', { class: 'sg on', type: 'button', onclick: close }, 'Done'))));
    };
    draw(`Add ${had.name}`, h('form', { class: 'sform', onsubmit: submit, oninput: () => { bad.hidden = true; } }, bad, h('section', null,
      h('p', { class: 'mut hint' }, publish ? 'You are signed in as the owner: it goes on the list for everyone, with these links. Nothing about your application is sent.' : 'Kept in this browser only, with your applications there.'),
      siteF, jobsF, h('div', { class: 'row' }, go, h('button', { class: 'sg', type: 'button', onclick: close }, 'Cancel')))));
    show();
    site.focus();
  }
  async function kept(x: NewEmployer) {
    const link = sure(ext(employerIssue(x, await serverRepo()), 'Ask for it on GitHub ↗'), 'the link to GitHub');
    link.className = 'sg';
    draw(x.name, h('section', null, h('p', { role: 'status' }, 'Saved. Its links are with your applications there.'),
      h('p', null, 'Want to see its open roles on Borderless too? Ask for it. That opens a public GitHub issue, filled in with its name and the two links and nothing about you. You send it yourself, with your own GitHub account.'),
      h('div', { class: 'row' }, link, h('button', { class: 'sg on', type: 'button', onclick: close }, 'Done'))));
  }
  function show() {
    mountDialog(dialog);
    if (!dialog.open) dialog.showModal();
  }
  /** Asks first whether to add it, or, when that was the press, goes straight to its links. */
  const open = (x: NewEmployer, { sure: known = false } = {}) => (known ? details(x) : ask(x.name));
  return { dialog, open };
}
