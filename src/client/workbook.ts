// Isolated paper: same canvas gestures and capture calculation as the shared
// world, no tracker, API client, account, storage writes or server calls.
import type { Pt } from '../shared/geometry.ts';
import { formatArea } from '../shared/format.ts';
import { h } from './ui.ts';
import { t, lang } from './i18n.ts';
import { WorldView } from './world-view.ts';

const ink = '#247a69';
const route: Pt[] = [
  [0.1, 0],
  [0.19, -0.18],
  [-0.13, -0.22],
  [-0.11, 0.27],
];
const base: Pt[] = [
  [-0.24, 0],
  [0.1, 0],
];
export function workbookButton(): HTMLButtonElement {
  return h(
    'button',
    { type: 'button', class: 'workbook-entry', onclick: () => openWorkbook() },
    h('span', { class: 'study-icon', 'aria-hidden': 'true' }, '↺'),
    h('span', {}, h('b', {}, t('tryPractice')), h('small', {}, t('practiceShort'))),
    h('span', { class: 'study-arrow', 'aria-hidden': 'true' }, '→'),
  );
}

let current: HTMLDialogElement | null = null;
export function openWorkbook(onClose?: () => void): void {
  if (current?.open) return;
  const dlg = h('dialog', { class: 'workbook', 'aria-labelledby': 'study-title' });
  const closeButton = h(
    'button',
    { type: 'button', class: 'icon-btn', 'aria-label': t('practiceReturn'), onclick: () => dlg.close() },
    '×',
  );
  const canvas = h('canvas', { 'aria-label': t('practiceAlt') });
  const bar = h('div', { class: 'study-scale', 'aria-hidden': 'true' });
  const meter = h('progress', { max: 1000, value: 0, 'aria-label': t('practiceProgress') });
  const left = h('b', { class: 'study-left' });
  const hint = h('span', { class: 'study-hint' });
  const status = h('p', { class: 'study-status', role: 'status' });
  const tools = h('div', { class: 'study-tools' });
  const controls = h('div', { class: 'study-controls' });
  const actions = h('div', { class: 'study-actions' });
  const board = h('div', { class: 'study-paper' }, canvas, bar);
  const head = h(
    'header',
    { class: 'study-head' },
    h('div', {}, h('small', {}, t('practiceBook')), h('h2', { id: 'study-title' }, t('practiceTitle'))),
    closeButton,
  );
  const wrapper = h(
    'div',
    { class: 'study-frame' },
    head,
    h('p', { class: 'study-help' }, t('practiceHelp')),
    board,
    h('div', { class: 'study-meter' }, h('span', {}, t('practiceBudget')), meter, left),
    status,
    tools,
    controls,
    actions,
    h('small', { class: 'study-note' }, t('practiceNote')),
  );
  dlg.append(wrapper);
  document.body.append(dlg);
  current = dlg;
  dlg.showModal();
  const view = new WorldView(canvas, bar);
  view.meId = 'practice';
  view.setPlayers([
    { id: 'practice', nickname: '', color: ink, lines: [base], territory: [], area_km2: 0, last_run_at: null, last_run_km: null },
  ]);
  let result = false;
  const btn = (text: string, fn: () => void, c = 'btn') => h('button', { type: 'button', class: c, onclick: fn }, text);
  const trace = btn(t('trace'), () => mode('trace'), 'study-tab');
  const points = btn(t('points'), () => mode('points'), 'study-tab');
  const dots = route.slice(1).map((p, i) => {
    const b = btn(String(i + 1), () => view.placePoint(p), 'study-dot');
    b.setAttribute('aria-label', t('practiceDot', { n: i + 1 }));
    return b;
  });
  const undo = btn(t('undo'), () => view.undo(), 'btn study-undo');
  const finish = btn(
    t('practiceFinish'),
    () => {
      if (!view.drawReady) return;
      result = true;
      view.inputLocked = true;
      view.guide = null;
      view.invalidate();
      render();
    },
    'btn study-finish',
  );
  const again = btn(t('practiceAgain'), () => restart(), 'btn study-finish');
  const back = btn(t('practiceReturn'), () => dlg.close());
  function mode(m: 'trace' | 'points') {
    view.pencilMode = m;
    render();
  }
  const toolRow = h('div', { class: 'study-mode', role: 'group', 'aria-label': t('pencilTools') }, trace, points);
  tools.append(toolRow, hint);
  controls.append(h('span', {}, t('practiceStops')), ...dots);
  function render() {
    const d = view.draw;
    if (!d) return;
    const ready = view.drawReady,
      hasLoop = d.previewArea > 0,
      m = view.pencilMode;
    left.textContent = t('practiceLeft', { m: Math.round(view.remaining * 1000) });
    meter.value = Math.round(d.length * 1000);
    trace.setAttribute('aria-pressed', String(m === 'trace'));
    points.setAttribute('aria-pressed', String(m === 'points'));
    hint.textContent = t(m === 'trace' ? 'traceHint' : 'pointHint');
    controls.hidden = result || m !== 'points';
    tools.hidden = result;
    dots.forEach((b) => {
      b.disabled = ready;
    });
    undo.disabled = !d.chunkEnds.length;
    finish.disabled = !ready;
    const text = result
      ? hasLoop
        ? t('practiceStamp') + '　+' + formatArea(d.previewArea, lang())
        : t('practiceMiss')
      : hasLoop
        ? t('practiceLoop', { a: formatArea(d.previewArea, lang()) })
        : ready
          ? t('practiceReady')
          : t('practiceOpen');
    if (status.textContent !== text) status.textContent = text;
    status.classList.toggle('is-capture', hasLoop);
    dlg.classList.toggle('has-result', result);
    if (actions.firstChild !== (result ? again : undo)) actions.replaceChildren(...(result ? [again, back] : [undo, finish]));
  }
  function restart() {
    result = false;
    view.startDraw(1);
    view.guide = route;
    view.pencilMode = 'points';
    view.focus([0.035, 0.015], 0.65);
    render();
  }
  dlg.addEventListener(
    'close',
    () => {
      view.dispose();
      dlg.remove();
      current = null;
      onClose?.();
    },
    { once: true },
  );
  view.onDrawChange = render;
  restart();
}

export function pencilSwitch(initial: 'trace' | 'points', change: (mode: 'trace' | 'points') => void) {
  const a = h('button', { type: 'button', onclick: () => change('trace') }, t('trace'));
  const b = h('button', { type: 'button', onclick: () => change('points') }, t('points'));
  const root = h('div', { class: 'pencil-switch', role: 'group', 'aria-label': t('pencilTools') }, a, b);
  const reflect = (m: 'trace' | 'points') => {
    a.setAttribute('aria-pressed', String(m === 'trace'));
    b.setAttribute('aria-pressed', String(m === 'points'));
  };
  reflect(initial);
  return { root, reflect };
}
