// What the US-citizen research (scripts/import_research.py) says about a company: whether it
// accepts US citizens and whether they may live outside the US. `c.us` comes from the API
// (usCitizen in scanner/src/api.ts); `c.us.abroad` is the "can apply from abroad" list:
// Verified, US citizens accepted Yes, living abroad Yes. Unknown means unanswered, not no.
// A single role can still say otherwise (some crypto employers exclude US persons for some roles).

import { h } from './dom.ts';
import type { CompanyFacts } from './types.ts';

export const ABROAD_LABEL = 'US citizens abroad';
export const ABROAD_TIP = 'Only employers checked to accept US citizens who live outside the US. Each role can still say otherwise; read the posting.';

const ACCEPTED: Record<string, string> = { Yes: 'accepted', Conditional: 'accepted with conditions', 'Depends on role': 'depends on the role', No: 'not accepted', 'Not applicable': 'not applicable', Unknown: 'not known yet' };
const ABROAD: Record<string, string> = { Yes: 'can live abroad', 'No (must live in US)': 'must live in the US', Unknown: 'living abroad not known yet' };

/** "US citizens · accepted · can live abroad", for the company panel, or null with no research. */
export function usLine(c: Pick<CompanyFacts, 'us'>, cls = 'usline') {
  const u = c.us;
  if (!u) return null;
  const tone = u.abroad ? 'ok' : u.accepted === 'No' || u.livingAbroad === 'No (must live in US)' ? 'no' : 'unk';
  return h('div', { class: `${cls} ${tone}`, title: `${u.verified ? 'Checked against the company’s own sources' : 'Not settled yet'}${u.on ? ` on ${u.on}` : ''}. Remote scope: ${u.scope}. Each role can still say otherwise.` },
    h('b', null, 'US citizens'), ` · ${ACCEPTED[u.accepted] ?? u.accepted} · ${ABROAD[u.livingAbroad] ?? u.livingAbroad}`,
    u.verified ? null : h('span', { class: 'mut' }, ' · unconfirmed'));
}
