// Stand-ins for the two application forms the extension fills (extension/, docs/QUICK-APPLY.md), for
// the browser journeys: no journey ever reaches a real hiring system. They are built the way the
// real pages were found to be on 2027-01-01, in the parts the extension depends on:
//
//   Greenhouse  boxes found by id; text kept by the page as React keeps it; a choice that opens on
//               the Down key and is chosen by a click; several choices as checkboxes; a file that
//               is uploaded the moment it is attached; a phone number written the page's own way.
//   Lever       a plain form, boxes found by name; radio buttons; a résumé that is uploaded and
//               read the moment it is attached, and whose words the page writes into the name box.
//
// The markup is made here; what makes it behave is forms-page.ts, which the page loads.

interface Question { label: string; required?: boolean; fields: { name: string; type: string; values?: { label: string }[] }[] }
export interface StandInForm { questions: Question[]; compliance?: { questions: Question[] }[] }

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const page = (title: string, body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title></head><body>${body}<script type="module" src="/stand-in.js"></script></body></html>`;

function greenhouseBox(q: Question): string {
  const f = q.fields[0], id = esc(f.name), label = `${esc(q.label)}${q.required ? '<span class="required">*</span>' : ''}`;
  if (f.type === 'input_file') return `<div class="file-upload"><div class="label">${label}</div><input id="${id}" type="file"><p class="file-name"></p></div>`;
  if (f.type === 'textarea') return `<div class="text-input-wrapper"><label for="${id}" class="label">${label}</label><textarea id="${id}" class="input"></textarea></div>`;
  if (f.type === 'multi_value_multi_select') {
    return `<fieldset class="checkbox" id="${id}"><legend class="label">${label}</legend>${(f.values ?? []).map((v, i) => `<div class="checkbox__wrapper"><div class="checkbox__input"><input type="checkbox" id="${id}_${i}" name="${id}" value="${i}"></div><label for="${id}_${i}">${esc(v.label)}</label></div>`).join('')}</fieldset>`;
  }
  if (f.type === 'multi_value_single_select') {
    return `<div class="select"><div class="select__container"><label for="${id}" class="label select__label">${label}</label><div class="select-shell"><div class="select__control"><div class="select__value-container"><div class="select__placeholder">Select...</div>`
      + `<input id="${id}" class="select__input" type="text" role="combobox" aria-expanded="false" autocomplete="off" data-options="${esc(JSON.stringify((f.values ?? []).map((v) => v.label)))}"></div></div></div></div></div>`;
  }
  return `<div class="text-input-wrapper"><label for="${id}" class="label">${label}</label><input id="${id}" type="text" class="input"></div>`;
}
/** A Greenhouse application page for a form as its board's feed gives it. */
export function greenhousePage(form: StandInForm): string {
  const own = form.questions.map(greenhouseBox).join('\n'), voluntary = (form.compliance ?? []).flatMap((c) => c.questions).map(greenhouseBox).join('\n');
  return page('Job application (stand-in for Greenhouse)', `<main><h1>Apply for this job</h1><form id="application-form" data-system="greenhouse">${own}<h2>Voluntary Self-Identification</h2>${voluntary}<button type="submit">Submit application</button></form><p id="sent"></p></main>`);
}

const leverQ = (label: string, required: boolean, control: string) => `<li class="application-question"><label><div class="application-label">${esc(label)}${required ? '<span class="required">✱</span>' : ''}</div><div class="application-field">${control}</div></label></li>`;
/** A Lever application page, also what the server's reader is given in the journeys. */
export const LEVER_PAGE_HTML = page('Job application (stand-in for Lever)', `<main><form id="application-form" method="POST" data-system="lever"><ul>
${leverQ('Resume/CV', true, '<input id="resume-upload-input" type="file" name="resume"><input type="hidden" name="resumeStorageId"><span class="resume-upload-working"></span>')}
${leverQ('Full name', true, '<input type="text" name="name" required>')}
${leverQ('Email', true, '<input type="email" name="email" required>')}
${leverQ('Phone', false, '<input type="text" name="phone">')}
${leverQ('Current location', false, '<input id="location-input" class="location-input" type="text" name="location"><input id="selected-location" type="hidden" name="selectedLocation">')}
${leverQ('Current company', false, '<input type="text" name="org">')}
${leverQ('LinkedIn URL', false, '<input type="text" name="urls[LinkedIn]">')}
</ul><ul>
${leverQ('Are you legally authorized to work in the United States?', true, '<ul><li><label><input type="radio" name="cards[c1][field0]" value="Yes" required><span>Yes</span></label></li><li><label><input type="radio" name="cards[c1][field0]" value="No"><span>No</span></label></li></ul>')}
${leverQ('Why do you want to work at this company?', true, '<textarea name="cards[c1][field1]" required></textarea>')}
</ul><div class="section eeo-section"><ul>
${leverQ('Gender', false, '<select name="eeo[gender]"><option value="">Select ...</option><option value="Decline to self-identify">Decline to self-identify</option></select>')}
</ul></div><button type="submit" id="btn-submit">Submit application</button></form><p id="sent"></p></main>`);
