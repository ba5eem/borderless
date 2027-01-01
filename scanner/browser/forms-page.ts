// Runs in the stand-in application pages (forms.ts): makes their markup behave as the real forms do
// where the extension depends on it. Loaded by the page; never part of the app.

const q = <T extends Element>(sel: string, root: ParentNode = document) => [...root.querySelectorAll<T>(sel)];
const post = (path: string, body: BodyInit) => fetch(path, { method: 'POST', body }).catch(() => null);

/**
 * A box kept by the page, as React keeps one: the page holds the value itself, takes a new one only
 * from an `input` event, and writes its own back when it draws again. So a value put into the box
 * without that event, as a careless script would, is undone a moment later.
 */
function kept(el: HTMLInputElement | HTMLTextAreaElement, shape: (v: string) => string = (v) => v) {
  let state = '';
  el.addEventListener('input', () => { state = shape(el.value); });
  setInterval(() => { if (el.value !== state) el.value = state; }, 120);
}
/** The page writes a phone number its own way. */
const phone = (v: string) => v.replace(/[^\d+]/g, '').replace(/^\+1(\d{3})(\d{3})(\d{4})$/, '+1 $1-$2-$3');

/** A choice as react-select makes one: it opens on the Down key while it has the focus, or on a real press of the mouse; a click on an option chooses. */
function choice(input: HTMLInputElement) {
  const shell = input.closest('.select-shell')!, box = input.closest('.select__value-container')!, options = JSON.parse(input.dataset.options ?? '[]') as string[];
  const close = () => { q('.select__menu', shell).forEach((m) => m.remove()); input.setAttribute('aria-expanded', 'false'); };
  const open = () => {
    if (shell.querySelector('.select__menu')) return;
    const menu = document.createElement('div'), list = document.createElement('div');
    menu.className = 'select__menu'; list.className = 'select__menu-list'; list.setAttribute('role', 'listbox');
    for (const o of options) {
      const item = document.createElement('div');
      item.className = 'select__option'; item.setAttribute('role', 'option'); item.textContent = o;
      item.addEventListener('click', () => {
        q('.select__placeholder, .select__single-value', box).forEach((x) => x.remove());
        const value = document.createElement('div');
        value.className = 'select__single-value'; value.textContent = o;
        box.prepend(value);
        close();
      });
      list.append(item);
    }
    menu.append(list); shell.append(menu);
    input.setAttribute('aria-expanded', 'true');
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown' && document.activeElement === input) open(); else if (e.key === 'Escape') close(); });
  input.closest('.select__control')!.addEventListener('mousedown', (e) => { if (e.isTrusted) open(); });
}

const form = document.querySelector<HTMLFormElement>('#application-form')!;
// Pressing the form's button is what sends an application. The journeys check that nothing but a person does.
form.addEventListener('submit', (e) => { e.preventDefault(); document.getElementById('sent')!.textContent = 'sent'; post('/submit', 'application'); });

if (form.dataset.system === 'greenhouse') {
  for (const el of q<HTMLInputElement | HTMLTextAreaElement>('input[type=text]:not([role=combobox]), textarea', form)) kept(el, el.id === 'phone' ? phone : undefined);
  q<HTMLInputElement>('input[role=combobox]', form).forEach(choice);
  // A file is uploaded as soon as it is attached.
  for (const el of q<HTMLInputElement>('input[type=file]', form)) el.addEventListener('change', () => { const f = el.files?.[0]; if (!f) return; el.parentElement!.querySelector('.file-name')!.textContent = f.name; post(`/upload?box=${el.id}&name=${encodeURIComponent(f.name)}`, f); });
} else {
  // Lever uploads and reads a résumé as soon as it is attached, then writes what it read into the boxes.
  const resume = form.querySelector<HTMLInputElement>('#resume-upload-input')!;
  resume.addEventListener('change', async () => {
    const f = resume.files?.[0];
    if (!f) return;
    await post(`/parseResume?name=${encodeURIComponent(f.name)}`, f);
    await new Promise((r) => setTimeout(r, 300));
    form.querySelector<HTMLInputElement>('input[name="name"]')!.value = 'Read From The File';
    form.querySelector<HTMLInputElement>('input[name="resumeStorageId"]')!.value = 'stored-1';
    resume.parentElement!.querySelector('.resume-upload-working')!.className = 'resume-upload-success';
  });
  // Where you live is taken only as a place chosen from its list: words typed into the box are dropped when you leave it.
  const place = form.querySelector<HTMLInputElement>('#location-input')!;
  place.addEventListener('blur', () => { if (!form.querySelector<HTMLInputElement>('#selected-location')!.value) place.value = ''; });
}
