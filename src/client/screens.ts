import { formatArea, formatKm } from '../shared/format.ts';
import { fieldTicket, type FieldPrint } from './field-ticket.ts';
import { dist } from '../shared/geometry.ts';
import type { DrawResponse } from '../shared/types.ts';
import { ApiError, api, setToken } from './api.ts';
import { formatDuration, formatPace, lang, t } from './i18n.ts';
import { refreshSubscription } from './notify.ts';
import { pencilKey, readPencil } from './pencil-draft.ts';
import { pencilSwitch, workbookButton } from './workbook.ts';
import { S, emit, onChange, setMe, sync } from './state.ts';
import { CRAYONS, append, closeSheet, colorPicker, h, icon, inkOn, openSheet, swatch, toast } from './ui.ts';

const overlayRoot = () => document.getElementById('overlay-root')!;

function errorText(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === 'daily_limit') return t('dailyLimit');
    if (err.code === 'too_short') return t('tooShort');
  }
  return t('network');
}

// ---------------------------------------------------------------- onboarding

export function showOnboarding(): void {
  let color = CRAYONS[Math.floor(Math.random() * CRAYONS.length)];
  const nick = h('input', {
    id: 'onboard-nick',
    class: 'field',
    maxlength: 20,
    autocomplete: 'nickname',
    enterkeyhint: 'done',
    'aria-describedby': 'onboard-nick-hint',
  });
  const startBtn = h('button', { type: 'submit', class: 'btn btn-primary btn-block' }, t('start'));
  const paint = () => {
    startBtn.style.setProperty('--btn', color);
    startBtn.style.setProperty('--btn-ink', inkOn(color));
    card.style.setProperty('--me', color);
  };
  const form = h(
    'form',
    { class: 'onboard-form' },
    h('label', { class: 'field-label', for: 'onboard-nick' }, t('nickname')),
    nick,
    h('p', { class: 'field-hint', id: 'onboard-nick-hint' }, t('nicknameHint')),
    h('p', { class: 'field-label' }, t('color')),
    colorPicker(color, (c) => {
      color = c;
      paint();
    }),
    startBtn,
  );
  const card = h(
    'div',
    { class: 'onboard-card' },
    h('h1', { class: 'wordmark wordmark-lg' }, t('appName')),
    h('p', { class: 'onboard-tagline' }, t('tagline')),
    workbookButton(),
    h('ul', { class: 'rules' }, h('li', {}, t('rule1')), h('li', {}, t('rule2')), h('li', {}, t('rule3'))),
    form,
    S.config?.login_provider ? h('a', { class: 'text-link', href: '/auth/google/start' }, t('haveAccount')) : null,
  );
  const root = h('div', { class: 'onboard' }, card);
  overlayRoot().append(root);
  paint();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = nick.value.trim();
    if (!name) {
      nick.focus();
      nick.classList.add('is-invalid');
      return;
    }
    startBtn.disabled = true;
    try {
      const res = await api.createPlayer(name, color, lang());
      setToken(res.token);
      setMe(res.me);
      root.remove();
      await sync();
      void refreshSubscription();
    } catch (err) {
      toast(errorText(err));
      startBtn.disabled = false;
    }
  });
}

// ---------------------------------------------------------------- running

let runScreen: HTMLElement | null = null;

export function openRunScreen(): void {
  if (runScreen) return;
  const tr = S.tracker;
  const km = h('div', { class: 'run-km' });
  const time = h('dd', {});
  const pace = h('dd', {});
  const gps = h('p', { class: 'chip run-gps' });
  const wake = h('p', { class: 'run-note' });
  const left = h('p', { class: 'run-left' });
  const actions = h('div', { class: 'run-actions' });
  const closeBtn = h('button', { type: 'button', class: 'icon-btn run-close', 'aria-label': t('close') }, '×');
  let confirming = false;
  let submitting = false;
  let shownPhase = '';

  const screen = h(
    'section',
    { class: 'run-screen', role: 'dialog', 'aria-label': t('runTitle') },
    h('div', { class: 'run-head' }, h('h2', { class: 'wordmark' }, t('runTitle')), closeBtn),
    h(
      'div',
      { class: 'run-main' },
      km,
      h('dl', { class: 'run-stats' }, h('dt', {}, t('elapsed')), time, h('dt', {}, t('pace')), pace),
      gps,
    ),
    h('div', { class: 'run-foot' }, left, wake, actions),
  );
  runScreen = screen;
  overlayRoot().append(screen);
  screen.style.setProperty('--me', S.me?.color ?? CRAYONS[0]);

  const button = (label: string, cls: string, onclick: () => void) =>
    h('button', { type: 'button', class: `btn ${cls}`, onclick }, label);

  const render = () => {
    const st = tr.state;
    const elapsed = st ? (st.endedAt ?? Date.now()) - st.startedAt : 0;
    km.textContent = formatKm(tr.km, lang());
    time.textContent = formatDuration(elapsed);
    pace.textContent = formatPace(elapsed, tr.km);

    const acc = tr.accuracy === null ? '' : String(Math.round(tr.accuracy));
    const gpsText: Record<string, string> = {
      idle: '',
      waiting: t('gpsWaiting'),
      ok: t('gpsOk', { m: acc }),
      weak: t('gpsWeak', { m: acc }),
      denied: t('gpsDenied'),
      unsupported: t('gpsUnsupported'),
    };
    gps.textContent = gpsText[tr.status];
    gps.hidden = !gps.textContent;
    gps.dataset.state = tr.status;

    wake.textContent = tr.running ? (tr.wakeLocked === false ? t('wakeOff') : t('wakeOn')) : '';
    const todayLeft = Math.max(0, 100 - (S.me?.today_km ?? 0));
    left.textContent = t('todayLeft', { km: formatKm(todayLeft, lang(), 1) });

    // Rebuild the buttons only when the phase changes, so the 1 s refresh never swallows a tap.
    const phase = submitting ? 'sending' : !st ? 'idle' : st.endedAt === null ? 'running' : confirming ? 'confirm' : 'unsent';
    if (phase === shownPhase) return;
    shownPhase = phase;
    if (submitting) {
      actions.querySelectorAll('button').forEach((b) => (b.disabled = true));
      return;
    }
    actions.replaceChildren();
    const old = S.me?.pending_run;
    if (old && st?.endedAt)
      actions.append(h('p', { class: 'run-replace' }, t('pendingReplace', { km: formatKm(old.distance_km, lang()) })));
    if (!st) {
      actions.append(button(t('startRun'), 'btn-primary btn-huge', () => tr.start()));
    } else if (st.endedAt === null) {
      actions.append(
        button(t('stopRun'), 'btn-stop btn-huge', () => {
          confirming = true;
          tr.stop();
        }),
      );
      if (S.config?.debug_tools) actions.append(button(t('debugAdd'), 'btn-ghost', () => tr.addDebugMeters(1000)));
    } else if (confirming) {
      actions.append(
        h('p', { class: 'run-confirm' }, t('confirmStop')),
        h(
          'div',
          { class: 'btn-row' },
          button(t('keepRunning'), '', () => {
            confirming = false;
            tr.unstop();
          }),
          button(t(old ? 'confirmReplace' : 'finish'), 'btn-primary', submit),
        ),
      );
    } else {
      actions.append(
        h('p', { class: 'run-confirm' }, t('unsent')),
        h(
          'div',
          { class: 'btn-row' },
          button(t('discardRun'), '', () => tr.clear()),
          button(t(old ? 'confirmReplace' : 'sendRun'), 'btn-primary', submit),
        ),
      );
    }
  };

  const submit = async () => {
    const st = tr.state;
    if (!st || st.endedAt === null || submitting) return;
    submitting = true;
    confirming = false;
    actions.querySelectorAll('button').forEach((b) => (b.disabled = true));
    try {
      const previous = S.me?.pending_run;
      const who = S.me?.id;
      const res = await api.recordRun(tr.km, st.startedAt, st.endedAt);
      if (who && previous) {
        try {
          localStorage.removeItem(pencilKey(who, previous.id));
        } catch {
          /* optional draft */
        }
      }
      tr.clear();
      close();
      await sync();
      if (res.capped) toast(t('capped', { km: formatKm(res.run.distance_km, lang()) }));
      startDrawMode();
    } catch (err) {
      if (err instanceof ApiError && (err.code === 'daily_limit' || err.code === 'too_short')) {
        tr.clear();
        close();
      }
      toast(errorText(err));
      submitting = false;
      shownPhase = '';
      render();
    }
  };

  const ticker = window.setInterval(render, 1000);
  const prevOnChange = tr.onChange;
  tr.onChange = () => {
    render();
    prevOnChange();
  };
  const close = () => {
    clearInterval(ticker);
    tr.onChange = prevOnChange;
    screen.remove();
    runScreen = null;
    prevOnChange();
  };
  closeBtn.addEventListener('click', close);
  render();
}

// ---------------------------------------------------------------- drawing

export function startDrawMode(): void {
  const run = S.me?.pending_run;
  if (!run || S.drawing) return;
  closeSheet();
  S.drawing = true;
  document.body.classList.add('is-drawing');
  const view = S.view;
  const owner = S.me!.id;
  const key = pencilKey(owner, run.id);
  const startTip = view.myTip();
  let committing = false;
  let allowUnsavedExit = false;
  const removeDraft = () => {
    try {
      localStorage.removeItem(key);
    } catch {
      /* no storage */
    }
  };
  const saveDraft = (): boolean => {
    if (!view.draw || S.me?.id !== owner) return false;
    const snap = view.toDraft(run!.id);
    try {
      if (snap) localStorage.setItem(key, JSON.stringify(snap));
      else localStorage.removeItem(key);
      allowUnsavedExit = false;
      return true;
    } catch {
      return false;
    }
  };
  const onHidden = () => {
    if (document.visibilityState === 'hidden') saveDraft();
  };
  const bar = document.getElementById('drawbar')!;
  bar.hidden = false;
  bar.style.setProperty('--me', S.me!.color);

  const numLeft = h('span', { class: 'draw-num' });
  const numOf = h('span', { class: 'draw-of' });
  const progress = h('i', {});
  const hint = h('p', { class: 'draw-hint' });
  const preview = h('p', { class: 'draw-preview' });
  const commitBtn = h('button', { type: 'button', class: 'btn btn-primary draw-commit' }, icon('check'), t('commit'));
  commitBtn.style.setProperty('--btn', S.me!.color);
  commitBtn.style.setProperty('--btn-ink', inkOn(S.me!.color));
  const tool = (label: string, ic: Parameters<typeof icon>[0] | null, onclick: () => void) =>
    h('button', { type: 'button', class: 'btn btn-tool', onclick }, ic ? icon(ic) : null, label);

  const modeSwitch = pencilSwitch('trace', (m) => {
    if (!committing) {
      view.pencilMode = m;
      saveDraft();
      render();
    }
  });
  const laterBtn = tool(t('later'), null, () => {
    if (committing) return;
    if (!allowUnsavedExit && view.draw?.pts.length && !saveDraft()) {
      allowUnsavedExit = true;
      laterBtn.textContent = t('leaveAnyway');
      toast(t('draftUnavailable'), 6000);
      return;
    }
    exit();
  });
  laterBtn.title = t('laterSave');
  const undoBtn = tool(t('undo'), 'undo', () => view.undo());
  const clearBtn = tool(t('clear'), 'eraser', () => view.clearStroke());
  const tipBtn = tool(t('goTip'), 'pin', () => view.focusDrawTip());
  bar.replaceChildren(
    h(
      'div',
      { class: 'draw-top' },
      h('div', { class: 'draw-remaining' }, h('span', { class: 'draw-label' }, t('left')), numLeft, numOf),
      modeSwitch.root,
      h(
        'div',
        {
          class: 'crayon-progress',
          role: 'progressbar',
          'aria-label': t('practiceProgress'),
          'aria-valuemin': 0,
          'aria-valuemax': 100,
        },
        progress,
      ),
      hint,
      preview,
    ),
    h('div', { class: 'draw-actions' }, laterBtn, tipBtn, undoBtn, clearBtn, commitBtn),
  );

  const render = () => {
    const d = view.draw;
    if (!d) return;
    const rem = view.remaining;
    numLeft.textContent = rem >= 1 ? formatKm(rem, lang()) : `${Math.floor(rem * 1000)} m`;
    numOf.textContent = `/ ${formatKm(d.distance, lang())}`;
    const pct = Math.round((1 - rem / d.distance) * 100);
    progress.style.width = `${pct}%`;
    progress.parentElement!.setAttribute('aria-valuenow', String(pct));
    hint.textContent = view.drawReady
      ? t('ready')
      : d.pts.length === 0
        ? t('pencilStart')
        : t(view.pencilMode === 'trace' ? 'hintTip' : 'pointHint');
    modeSwitch.reflect(view.pencilMode);
    modeSwitch.root.querySelectorAll('button').forEach((b) => (b.disabled = committing));
    undoBtn.disabled = committing || !d.chunkEnds.length;
    clearBtn.disabled = committing || (d.freeStart ? !d.pts.length : d.pts.length <= 1);
    tipBtn.disabled = committing || !d.pts.length;
    laterBtn.disabled = committing;
    preview.textContent = d.previewArea > 0 ? t('enclosing', { a: formatArea(d.previewArea, lang()) }) : '';
    preview.hidden = !preview.textContent;
    commitBtn.disabled = committing || !view.drawReady;
  };

  view.onDrawChange = render;
  view.startDraw(run.distance_km);
  if (view.draw?.freeStart && !view.focusMe(Math.max(2, run.distance_km))) view.fitContent();
  try {
    const saved = readPencil(localStorage.getItem(key), run.id, run.distance_km, startTip, S.halfKm);
    if (saved) {
      view.restoreDraft(saved);
      if (saved.pts.length > 1) toast(t('savedDraft'));
    }
  } catch {
    /* private mode */
  }
  view.onPencilRest = saveDraft;
  document.addEventListener('visibilitychange', onHidden);
  window.addEventListener('pagehide', saveDraft);
  render();

  // If someone takes our tip mid-drawing, the stroke no longer connects.
  const stopWatching = onChange(() => {
    if (!S.drawing || committing) return;
    if (!S.me?.pending_run || S.me.pending_run.id !== run.id) {
      removeDraft();
      toast(t('runGone'));
      exit();
      return;
    }
    const tip = view.myTip();
    const moved = (startTip === null) !== (tip === null) || (startTip && tip && dist(startTip, tip) > 1e-6);
    if (moved) {
      removeDraft();
      toast(t('tipMoved'), 5000);
      exit();
      startDrawMode();
    }
  });

  commitBtn.addEventListener('click', async () => {
    const d = view.draw;
    if (!d || !view.drawReady || committing) return;
    committing = true;
    view.inputLocked = true;
    saveDraft();
    render();
    try {
      const print: FieldPrint = { line: d.pts, fill: d.preview, distance: run.distance_km };
      const res = await api.draw(run.id, d.pts);
      removeDraft();
      exit();
      if (S.me?.id === owner && S.me.pending_run?.id === run.id)
        setMe({ ...S.me, pending_run: null, area_km2: res.area_km2, world_rank: res.world_rank });
      await sync().catch(() => {});
      showResult(res, print);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'tip_moved') {
        removeDraft();
        toast(t('tipMoved'), 5000);
        exit();
        await sync();
        startDrawMode();
        return;
      }
      if (err instanceof ApiError && (err.code === 'run_expired' || err.code === 'run_used' || err.code === 'run_not_found')) {
        removeDraft();
        toast(t('runGone'));
        exit();
        await sync();
        return;
      }
      toast(t('network'));
      committing = false;
      view.inputLocked = false;
      render();
    }
  });

  function exit() {
    stopWatching();
    document.removeEventListener('visibilitychange', onHidden);
    window.removeEventListener('pagehide', saveDraft);
    view.onPencilRest = () => {};
    view.endDraw();
    view.onDrawChange = () => {};
    bar.hidden = true;
    bar.replaceChildren();
    document.body.classList.remove('is-drawing');
    S.drawing = false;
    emit();
  }
}

function showResult(res: DrawResponse, print: FieldPrint): void {
  const me = S.me;
  const color = me?.color ?? CRAYONS[0];
  const sheet = openSheet(t('resultTitle'));
  sheet.body.style.setProperty('--me', color);
  append(
    sheet.body,
    fieldTicket(print, color),
    res.gained_km2 > 0
      ? h('p', { class: 'result-gain' }, t('gained', { a: formatArea(res.gained_km2, lang()) }))
      : h(
          'div',
          {},
          h('p', { class: 'result-none' }, t(print.fill.length ? 'noNewArea' : 'noLoop')),
          h('p', { class: 'small muted' }, t('lineKept')),
        ),
    res.took.length
      ? h(
          'ul',
          { class: 'result-took' },
          ...res.took.map((x) =>
            h('li', {}, swatch(x.color, 'sm'), t('tookFrom', { name: x.nickname, a: formatArea(x.area_km2, lang()) })),
          ),
        )
      : null,
    h(
      'p',
      { class: 'result-total' },
      t('total', { a: formatArea(res.area_km2, lang()) }),
      res.world_rank ? h('span', { class: 'chip' }, t('worldRank', { n: res.world_rank })) : null,
    ),
    h(
      'button',
      {
        type: 'button',
        class: 'btn btn-primary btn-block',
        style: `--btn:${color};--btn-ink:${inkOn(color)}`,
        onclick: () => sheet.close(),
      },
      t('ok'),
    ),
  );
  if (!me || !S.view.focusPlayer(me.id)) S.view.focusMe();
}
