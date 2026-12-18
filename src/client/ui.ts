// Small DOM helpers: element builder, bottom sheets, toasts, crayon palette.
import { t } from './i18n.ts';

type Child = Node | string | number | null | undefined | false;
type Attrs = Record<string, string | number | boolean | EventListener | undefined | null>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'style' && typeof v === 'string') el.setAttribute('style', v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  append(el, ...children);
  return el;
}

export function append(el: Element, ...children: Child[]): void {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.append(typeof c === 'number' ? String(c) : c);
  }
}

export const CRAYONS = [
  '#e8453c',
  '#f57c2b',
  '#f7b32b',
  '#f2da3a',
  '#9bc53d',
  '#3ba55c',
  '#1fa3a0',
  '#39a0ed',
  '#2f5dd7',
  '#6a4cc9',
  '#b04bc2',
  '#e4579b',
  '#f28fa6',
  '#8c5a3c',
  '#5c6770',
  '#2b2a33',
];

/** Ink or paper, whichever reads better on `hex`. */
export function inkOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return L > 0.36 ? '#2a2733' : '#fffdf8';
}

export function swatch(color: string, size = 'md'): HTMLElement {
  return h('span', { class: `swatch swatch-${size}`, style: `--c:${color}` });
}

/** A grid of crayon swatches plus a free color input. */
export function colorPicker(initial: string, onPick: (c: string) => void): HTMLElement {
  let current = initial;
  const wrap = h('div', { class: 'crayons', role: 'radiogroup', 'aria-label': t('color') });
  const custom = h('input', { type: 'color', id: 'custom-color', value: initial, 'aria-label': t('customColor') });
  const buttons = CRAYONS.map((c) =>
    h('button', {
      type: 'button',
      class: 'crayon',
      style: `--c:${c}`,
      role: 'radio',
      'aria-label': c,
      onclick: () => select(c),
    }),
  );
  const customLabel = h('label', { class: 'crayon crayon-custom', title: t('customColor') }, custom);
  custom.addEventListener('input', () => select(custom.value));
  const select = (c: string, notify = true) => {
    current = c.toLowerCase();
    buttons.forEach((b, i) => b.setAttribute('aria-checked', String(CRAYONS[i] === current)));
    const isCustom = !CRAYONS.includes(current);
    customLabel.classList.toggle('is-on', isCustom);
    customLabel.style.setProperty('--c', current);
    if (notify) onPick(current);
  };
  append(wrap, ...buttons, customLabel);
  select(current, false);
  return wrap;
}

// ---------------------------------------------------------------- toast

let toastTimer = 0;
export function toast(message: string, ms = 3600): void {
  const el = document.getElementById('toast')!;
  el.textContent = message;
  el.classList.add('is-on');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.remove('is-on'), ms);
}

// ---------------------------------------------------------------- sheets

let closeCurrent: (() => void) | null = null;

export interface Sheet {
  body: HTMLElement;
  close: () => void;
}

/** A bottom sheet over the map. Only one is open at a time. */
export function openSheet(title: string, opts: { onClose?: () => void; wide?: boolean } = {}): Sheet {
  closeCurrent?.();
  const root = document.getElementById('overlay-root')!;
  const body = h('div', { class: 'sheet-body' });
  const heading = h('h2', { class: 'sheet-title', id: 'sheet-title' }, title);
  const closeBtn = h('button', { type: 'button', class: 'icon-btn sheet-close', 'aria-label': t('close') }, '×');
  const panel = h(
    'section',
    { class: `sheet${opts.wide ? ' sheet-wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sheet-title' },
    h('div', { class: 'sheet-head' }, heading, closeBtn),
    body,
  );
  const scrim = h('div', { class: 'scrim' });
  root.append(scrim, panel);
  requestAnimationFrame(() => {
    scrim.classList.add('is-on');
    panel.classList.add('is-on');
  });
  const close = () => {
    if (closeCurrent !== close) return;
    closeCurrent = null;
    scrim.remove();
    panel.remove();
    document.removeEventListener('keydown', onKey);
    opts.onClose?.();
  };
  const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('dialog[open]') && close();
  document.addEventListener('keydown', onKey);
  scrim.addEventListener('click', close);
  closeBtn.addEventListener('click', close);
  closeCurrent = close;
  closeBtn.focus({ preventScroll: true });
  return { body, close };
}

export function closeSheet(): void {
  closeCurrent?.();
}

export function spinner(): HTMLElement {
  return h('div', { class: 'loading', 'aria-busy': 'true' }, h('span'), h('span'), h('span'));
}

/** Minimal line icons, drawn loosely to match the crayon look. */
export function icon(name: 'trophy' | 'bell' | 'target' | 'gear' | 'undo' | 'eraser' | 'pin' | 'check'): SVGSVGElement {
  const paths: Record<string, string> = {
    trophy: 'M7 4h10v4a5 5 0 0 1-10 0V4Zm-3 1h3v2a3 3 0 0 1-3-2Zm16 0h-3v2a3 3 0 0 0 3-2ZM12 13v4m-4 3h8m-6-3h4',
    bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4l2-2Zm4 4a2 2 0 0 0 4 0',
    target: 'M12 3v3m0 12v3M3 12h3m12 0h3M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8Z',
    gear: 'M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6Zm0-6 1.5 2.6 3-.6.6 3 2.6 1.5-1.4 2.5 1.4 2.5-2.6 1.5-.6 3-3-.6L12 21l-1.5-2.6-3 .6-.6-3L4.3 14.5 5.7 12 4.3 9.5 6.9 8l.6-3 3 .6L12 3Z',
    undo: 'M9 5 4 10l5 5M4 10h10a5 5 0 0 1 0 10h-3',
    eraser: 'M4 15 13 6l6 6-7 7H7l-3-4Zm5-5 6 6M10 19h10',
    pin: 'M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11Zm0-13a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z',
    check: 'M5 12.5 10 17l9-10',
  };
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('icon');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', paths[name]);
  svg.append(path);
  return svg;
}
