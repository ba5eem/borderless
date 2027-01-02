// What opens over the page and most visits never open (#279): documents, the workspace of a role, a résumé or letter for it,
// interviews, Help me choose and the break. One of each, for both layouts.

import { companyName, companyOf } from './data.ts';
import { createCloseness } from './semantic/closeness.ts';
import { createSearch } from './search/client.ts';
import { createDocuments } from './documents.ts';
import { mine, tracker } from './mine.ts';
import { nothing } from './companies.ts';
import { onDemand } from './ondemand.ts';
import { ai, apps, need } from './parts.ts';
import { keepPasted, onPasted, pastedPosting } from './kept-postings.ts';
import { render, shell } from './shell.ts';
import { setCustomizer, setQuickApply } from './jobui.ts';
import * as store from './store.ts';
import type { Job } from './types.ts';
import type { WorkKind } from './insights.ts';

// Parts most visits never open load the first time they are opened (#279).
export const arcade = onDemand(() => import('./arcade.ts').then((m) => m.createArcade({ company: companyOf, nothing: (id) => { const c = companyOf(id); return c ? nothing(c) : null; }, openCompany: (id) => shell?.open(id) })));
/** What the boxes that ask for a posting need (#567): what was pasted before, where to keep it, and where the employer lists its roles. */
const posted = { postingOf: pastedPosting, keepPosting: (job: Job, text: string) => { keepPasted(job, text).catch((err) => console.warn('The pasted posting:', err)); }, careersOf: (job: Job) => { const c = companyOf(job.company); return c?.careers ?? c?.page?.url ?? null; } };
/** Adds what a search or a letter cost to this month's AI spend (✦ Settings → Spend). */
export const addSpend = (usdAmount: number) => ai?.addSpend(usdAmount);
export const claudeKey = () => (ai?.hasKey() ? ai.apiKey : '');
// Résumés and letters, and the job workspace (#264, #267): kept in this browser.
export const docs = createDocuments({ tracker, getKey: () => ai?.claudeKey ?? '', addSpend,
  // A résumé with new text is read again for the Career page (#398): fixed rules, in this browser.
  onText: (d) => { import('./disc-store.ts').then(({ disc }) => disc.scanDoc(d)).catch((err) => { if (!store.isReset(err)) console.warn('DISC reading:', err); }); } });
export const work = onDemand(() => import('./workspace.ts').then((m) => m.createWorkspace({ careersOf: posted.careersOf, onEdit: (job) => noteWork(job, 'edit'), openPrep: (job) => prep.open(job), openCover: (job) => cover.open(job), docs, tracker, getKey: claudeKey, addSpend, companyName })));
// A résumé for one posting, from all the ones you have saved (#288), from the button on every role.
export const customize = onDemand(() => Promise.all([import('./customize.ts'), import('./career.ts')]).then(([m, { career }]) => m.createCustomize({ ...posted, onWork: noteWork, career, openCover: (job) => cover.open(job), docs, tracker, getKey: claudeKey, addSpend, openKey: () => need('ai').openSettings('key'), openWork: (job) => work.open(job), companyName })));
setCustomizer((job) => customize.open(job));
setQuickApply((job) => apps?.openQuick(job));
// The cover letter that goes with it (#335).
export const cover = onDemand(() => Promise.all([import('./cover.ts'), import('./career.ts')]).then(([m, { career }]) => m.createCover({ career, docs, tracker, getKey: claudeKey, addSpend, openKey: () => need('ai').openSettings('key'), ...posted })));
// Quick apply (#415): saved roles made ready for their application forms. Loaded with its tab in Applications.
export const quickApply = (redraw: () => void) => Promise.all([import('./apply/ui.ts'), import('./apply/store.ts')]).then(([ui, s]) => ui.createQuickApply({ store: s.applyStore(), tracker, docs, profile: () => ai?.profile ?? null,
  companyName, openCover: (job) => cover.open(job), ...posted, onPasted, redraw }));
// Getting ready for an interview (#301), from an application or the workspace.
export const prep = onDemand(() => import('./interview.ts').then((m) => m.createInterview({ docs, tracker, getKey: claudeKey, addSpend, openKey: () => need('ai').openSettings('key'),
  companyOf, fitOf: (id) => ai?.fitOf(id) ?? null, ...posted })));
// Patterns in your own activity, and a next step when a search is stuck (#414): insights.ts, nudge.ts, choose.ts.
export const drafts = () => store.get('kv', 'workspace').then((x) => x ?? {});
export const insightsStore = () => import('./insights-store.ts').then((m) => m.insights);
const noteWork = (job: Job, kind: WorkKind) => { insightsStore().then((x) => x.note(tracker, job, kind)).catch((err) => console.warn('Suggestions:', err)); };
export const openRoles = () => shell?.show('opportunities');
export const chooser = onDemand(() => Promise.all([import('./choose-ui.ts'), insightsStore()]).then(([m, insights]) => m.createChooser({ ai: need('ai'), places: (roles) => closeness.order(roles), tracker, docs, insights, drafts, hiddenHere: (id) => !!mine.hidden[id],
  companyName, openWork: (job) => work.open(job), openCover: (job) => cover.open(job), openPrefs: () => need('prefs').open(), openRoles })));
// Roles in order of how close they are to you, worked out here (#299).
export const closeness = createCloseness({ profile: () => need('ai').profile, resume: () => docs.load().then(() => docs.sources().use[0]?.text ?? ''), onChange: render });
// Roles found by what you say you are after (#588), also here.
export const search = createSearch({ roles: () => need('ai').data.open, labelOf: (id) => need('ai').labelOf(id), companyName, profile: () => need('ai').profile, resume: () => docs.load().then(() => docs.sources().use[0]?.text ?? ''), onChange: render });
