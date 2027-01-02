// What helps when you apply through one hiring system (#442): what its own help pages say about
// reading a résumé and sorting applicants. Read on 2027-01-01; change `checked` when you read a
// source again. Each tip says only what its source says. A search for what applicants and recruiters
// tell each other found only the blogs of résumé tools, which are not used. A system without an
// entry gets the general tips, and is said to have none of its own.

import { h, ext, fmtDay } from './dom.ts';
import { toast } from './toast.ts';
import type { Source } from './platforms-data.ts';

export interface Tip { text: string; source: Source }
export interface SystemTips { key: string; name: string; tips: Tip[]; general: boolean }

const from = (label: string, url: string) => (text: string): Tip => ({ text, source: { label, url, checked: '2027-01-01' } });
const ghParse = from('Greenhouse on résumés it cannot read', 'https://support.greenhouse.io/hc/en-us/articles/200989175-Unsuccessful-resume-parse');
const ghMatch = from('Greenhouse on Talent Matching', 'https://support.greenhouse.io/hc/en-us/articles/41396009937307-Talent-Matching');
const waCv = from('Workable on how a résumé is read', 'https://resources.workable.com/blog/how-ATS-reads-resumes/');
const waOut = from('Workable on automatic disqualification', 'https://help.workable.com/hc/en-us/articles/115012238688-Auto-disqualify-candidates-using-application-form-questions');
const ashby = from('Ashby on AI-assisted review', 'https://docs.ashbyhq.com/ai-assisted-application-review');
const wdParse = from('Workday on reading a résumé', 'https://doc.workday.com/admin-guide/en-us/human-capital-management/recruiting/candidates/set-up-prospects-and-candidates/hdc1552497830785.html');
const wdMatch = from('Workday on skills match', 'https://doc.workday.com/admin-guide/en-us/human-capital-management/recruiting/candidates/candidate-skills-match/bmj1604095304483.html');

const TIPS: Record<string, Tip[]> = {
  workable: [
    waOut('Read every yes-or-no question twice. An employer can have a “No” disqualify you automatically, and you are not told.'),
    waCv('Send a Word file, or a PDF exported from your word processor. Never a scan.'),
    waCv('Leave out tables, columns, headers, footers and WordArt.'),
    waCv('Call the sections “Work Experience” and “Education”, and list jobs by date rather than by skill.'),
  ],
  greenhouse: [
    ghParse('Put your name and contact details in the text of the page, not in a header, footer or text box.'),
    ghParse('Use one column, with no tables, photos or graphics, and keep the file under 2.5 MB.'),
    ghParse('Write job titles in full: “Senior Account Executive”, not “Sr. Account Exec”.'),
    ghMatch('An employer can have applicants grouped by how well they match 4 to 6 key skills. Name the main skills of the posting that you really have, in its words. Greenhouse says the match rejects nobody by itself.'),
  ],
  ashby: [
    ashby('An employer can have AI check a résumé against its own list of requirements: met, not met or undecided. For each requirement you meet, have a line that plainly shows it.'),
    ashby('Answer every question of the form. A blank or unrelated answer can count as a requirement not met.'),
    ashby('Applicants can be sorted by how many requirements they meet, if the employer sorts them that way. Its page does not say that anyone is rejected automatically.'),
  ],
  workday: [
    wdParse('After you upload a résumé, check every box it filled in. Skills and languages are not filled in from it: add them yourself.'),
    wdParse('Use a résumé without images. What is read depends on the format and the order of words.'),
    wdMatch('Where the employer uses skills match, the skills you list are compared with the ones it requires, and required ones count more. List each one you really have.'),
  ],
};
const GENERAL: Tip[] = [
  waCv('Send a Word file, or a PDF exported from your word processor. Never a scan.'),
  ghParse('Use one column, with no tables, photos or graphics, and keep contact details in the text of the page.'),
  waCv('Use the usual section names: “Work Experience” and “Education”.'),
];

/** The tips for one system: its own, or the general ones, said to be so. Pure. */
export function tipsFor({ key, name }: { key: string; name: string }): SystemTips {
  const own = Object.hasOwn(TIPS, key) ? TIPS[key] : null;
  return { key, name, tips: own ?? GENERAL, general: !own };
}

/** The tips as text, to paste into an AI that writes your résumé. Pure. */
export function tipsText(all: SystemTips[]): string {
  return [...all.map((s) => `This application goes through ${s.name}. ${s.general ? 'General tips for hiring systems' : `What ${s.name} says about its own system`}:\n${s.tips.map((t) => `- ${t.text}`).join('\n')}`),
    'Follow these when you write my résumé. Use only what my own résumés and answers say: do not add a skill, number, title or employer that is not there, and tell me what the posting asks for that I do not show.'].join('\n\n');
}

/** What the note shows: the tips, their sources, and a button that copies them. */
export function tipsBlock(systems: { key: string; name: string }[]) {
  const all = systems.map(tipsFor);
  const copy = async () => { try { await navigator.clipboard.writeText(tipsText(all)); toast('Tips copied. Paste them into the AI that writes your résumé.'); } catch { toast('Your browser did not allow copying.'); } };
  return h('div', { class: 'ats-tips' }, all.map((s) => {
    const sources = [...new Map(s.tips.map((t) => [t.source.url, t.source])).values()], read = sources[0]?.checked;
    return [h('p', null, h('b', null, s.general ? `${s.name}’s own pages have not been read yet. These help with hiring systems in general:` : `From ${s.name}’s own pages:`)),
      h('ul', null, s.tips.map((t) => h('li', null, t.text))),
      h('p', { class: 'mut' }, 'Source: ', sources.map((x, i) => [i ? ' · ' : null, ext(x.url, x.label)]), read ? `, read ${fmtDay(read)} ${read.slice(0, 4)}` : null)];
  }), h('p', { class: 'mut' }, 'A résumé made here with Customize résumé already has the layout these ask for.'),
  h('button', { class: 'sg sm', type: 'button', onclick: copy }, 'Copy the tips for your AI'));
}
