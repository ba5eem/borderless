// Progressive enhancement: turns the stacked "moments" into a tab switcher.
// Without scripting, every moment stays visible in sequence.
for (const root of document.querySelectorAll('[data-switch]')) {
  const tabs = root.querySelector('.switch-tabs');
  const moments = [...root.querySelectorAll('.moment')];
  if (!tabs || moments.length < 2) continue;
  root.classList.add('js');
  const buttons = moments.map((m, i) => {
    const id = 'moment-' + i;
    m.id = id; m.setAttribute('role', 'tabpanel');
    const b = document.createElement('button');
    b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-controls', id);
    b.textContent = m.dataset.label || ('View ' + (i + 1));
    b.addEventListener('click', () => select(i));
    b.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        const n = (i + (e.key === 'ArrowRight' ? 1 : -1) + moments.length) % moments.length;
        select(n); buttons[n].focus(); e.preventDefault();
      }
    });
    tabs.append(b);
    return b;
  });
  function select(n) {
    moments.forEach((m, i) => { m.hidden = i !== n; });
    buttons.forEach((b, i) => { b.setAttribute('aria-selected', String(i === n)); b.tabIndex = i === n ? 0 : -1; });
  }
  tabs.hidden = false;
  select(0);
}
