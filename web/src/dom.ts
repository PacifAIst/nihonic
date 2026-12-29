// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/** Small tools for building a page. No innerHTML anywhere: what an AI writes stays text. */
import { segments } from '../../brain/contract.ts';
import { ICONS, type Icon } from './icons.ts';

export type Child = Node | string | null | false | undefined;
export type Props = { [k: string]: unknown };

/** replaceChildren() for browsers of 2020. */
export function put(e: Element, ...children: Child[]) {
  while (e.lastChild) e.lastChild.remove();
  e.append(...children.filter((c): c is Node | string => !!c));
}
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === false || v === null || v === undefined) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected') (e as unknown as Props)[k] = v;
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  e.append(...children.filter((c): c is Node | string => !!c));
  return e;
}
const SVG = 'http://www.w3.org/2000/svg';
export function icon(name: Icon): SVGElement {
  const s = document.createElementNS(SVG, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', fill: name === 'stop' ? 'currentColor' : 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) s.setAttribute(k, v);
  for (const [tag, at] of ICONS[name]) {
    const p = s.appendChild(document.createElementNS(SVG, tag));
    for (const [k, v] of Object.entries(at)) p.setAttribute(k, v);
  }
  return s;
}
export const ruby = (text: string, reading?: string): Node | string => reading ? h('ruby', {}, text, h('rt', {}, reading)) : text;
export const japanese = (ja: string, props: Props = {}) => h('p', { lang: 'ja', ...props }, ...segments(ja).map(s => ruby(s.text, s.reading)));
export function label(b: HTMLElement, name: string, ...face: Child[]) {
  b.setAttribute('aria-label', name);
  b.title = name;
  put(b, ...face);
}
/** A button that is only an icon. */
export function tool(name: Icon, title: string, onclick: (e: MouseEvent) => void, props: Props = {}): HTMLButtonElement {
  const b = h('button', { class: 'icon', type: 'button', onclick, ...props });
  label(b, title, icon(name));
  return b;
}
export const button = (name: Icon | null, text: string, onclick: (e: MouseEvent) => void, more = '') => h('button', { class: `button ${more}`, type: 'button', onclick }, name && icon(name), text);
export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// ---- The small box ----

export const pop = $('pop');
let shut = 0, owner: Element | null = null;
export const unpop = () => { pop.hidden = true; if (pop.parentNode !== document.body) document.body.append(pop); owner = null; clearTimeout(shut); };
/** Shows a small box next to something. The same press again closes it. */
export function box(at: Element | DOMRect, seconds: number, ...children: Child[]) {
  if (!pop.hidden && owner && owner === at && !seconds) return unpop();
  put(pop, ...children);
  pop.hidden = false;
  const r = at instanceof Element ? at.getBoundingClientRect() : at, b = pop.getBoundingClientRect(), above = r.top - b.height - 6;
  pop.style.left = `${Math.max(8, Math.min(innerWidth - b.width - 8, r.left + r.width / 2 - b.width / 2))}px`;
  pop.style.top = `${r.bottom + 6 + b.height < innerHeight && (r.top < innerHeight / 2 || above < 8) ? r.bottom + 6 : Math.max(8, above)}px`;
  // Dialogs lie above everything else, so the box has to be inside.
  const inside = at instanceof Element ? at.closest('dialog') : null;
  (inside ?? document.body).append(pop);
  clearTimeout(shut);
  owner = at instanceof Element ? at : null;
  if (seconds) shut = setTimeout(unpop, seconds * 1000) as unknown as number;
}
addEventListener('pointerdown', e => { if (!pop.hidden && !pop.contains(e.target as Node) && !(owner && owner.contains(e.target as Node))) unpop(); }, true);
addEventListener('scroll', () => { if (!pop.hidden && owner && !owner.closest('.say, .top')) unpop(); }, { passive: true });
/** The tiny question mark. */
export function why(title: string, ...text: string[]): HTMLButtonElement {
  const b = h('button', { class: 'q', type: 'button', onclick: (e: Event) => { e.preventDefault(); e.stopPropagation(); box(b, 0, ...text.map(x => h('p', {}, x))); } });
  label(b, `${title}?`, icon('help'));
  return b;
}
