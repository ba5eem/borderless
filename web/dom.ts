// Small DOM helpers shared by the Pulse modules. No innerHTML anywhere: text from job boards
// and from Claude is always set as text, never parsed as HTML.

/** What h() takes as a child: text, numbers, elements, lists of them; null, undefined and false add nothing. */
export type Kid = Node | string | number | boolean | null | undefined | Kid[];
type StyleValue = Partial<Record<keyof CSSStyleDeclaration, string | number>> | null | undefined | false;
/** Attributes and listeners for h(). `on…` listens to that event; `class`, `style`, `value` and `checked` set the property. */
export type Attrs<E extends Element = HTMLElement> = {
  // `any` on purpose: a listener says which event and target it expects, as it is written next to the element it is for.
  [K in `on${string}`]?: ((this: E, e: any) => unknown) | null | false;
} & { style?: StyleValue } & { [name: string]: unknown };

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs?: Attrs<HTMLElementTagNameMap[K]> | null, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v as string;
    else if (k === 'style') Object.assign(el.style, v as object);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'value') (el as HTMLInputElement).value = v as string;
    else if (k === 'checked') (el as HTMLInputElement).checked = !!v;
    else el.setAttribute(k, v === true ? '' : v as string);
  }
  for (const k of (kids as unknown[]).flat(Infinity) as Exclude<Kid, Kid[]>[]) if (k !== null && k !== undefined && k !== false) el.append(k instanceof Node ? k : String(k));
  return el;
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const safeUrl = (u: unknown): string | null => (typeof u === 'string' && /^https?:\/\//i.test(u) ? u : null);
export const ext = (href: string | null | undefined, text: Kid) => (safeUrl(href) ? h('a', { href: safeUrl(href), target: '_blank', rel: 'noopener noreferrer' }, text) : null);
export const host = (u: string | null | undefined) => (u || '').replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
export const fmtDay = (d: string | null | undefined) => (d ? `${MON[+d.slice(5, 7) - 1]} ${d.slice(8, 10)}` : '');
export const usd = (n: number) => (n < 0.01 && n > 0 ? '<$0.01' : `$${n.toFixed(2)}`);
export const num = (n: number) => n.toLocaleString('en-US');
