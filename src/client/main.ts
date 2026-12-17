import './styles.css';
import { formatArea, formatKm } from '../shared/format.ts';
import { api, getToken, setToken } from './api.ts';
import { lang, setLang, t } from './i18n.ts';
import { refreshSubscription, registerServiceWorker } from './notify.ts';
import { openNews, openRanking, openSettings, showPlayerCard } from './panels.ts';
import { openRunScreen, showOnboarding, startDrawMode } from './screens.ts';
import { S, onChange, sync } from './state.ts';
import { h, icon, inkOn, toast } from './ui.ts';
import { WorldView } from './world-view.ts';

const POLL_MS = 30_000;

const hud = document.getElementById('hud')!;
const dock = document.getElementById('dock')!;
const callout = document.getElementById('callout')!;

let hudChip: HTMLButtonElement;
let runBtn: HTMLButtonElement;
let badge: HTMLElement;

/** Builds the header and dock; called again when the language changes. */
function renderChrome(): void {
  document.title = t('appName');
  hudChip = h('button', { type: 'button', class: 'chip hud-chip', onclick: () => openRanking('world') });
  hud.replaceChildren(h('span', { class: 'wordmark' }, t('appName')), hudChip);

  const item = (label: string, ic: Parameters<typeof icon>[0], onclick: () => void, extra?: Node) =>
    h('button', { type: 'button', class: 'dock-item', 'aria-label': label, onclick }, icon(ic), h('span', {}, label), extra);
  badge = h('span', { class: 'badge', hidden: true });
  runBtn = h('button', { type: 'button', class: 'dock-run', 'aria-label': t('run'), onclick: () => openRunScreen() });
  dock.replaceChildren(
    item(t('ranking'), 'trophy', () => openRanking('world')),
    item(t('news'), 'bell', () => openNews(), badge),
    runBtn,
    item(t('findMe'), 'target', () => S.view.focusMe() || S.view.fitContent()),
    item(t('settings'), 'gear', () => openSettings(renderChrome)),
  );
  updateChrome();
}

function updateChrome(): void {
  const me = S.me;
  const color = me?.color ?? '#e8453c';
  document.documentElement.style.setProperty('--me', color);
  document.documentElement.style.setProperty('--me-ink', inkOn(color));

  hudChip.hidden = !me;
  if (me) {
    hudChip.textContent = me.area_km2 > 0 ? formatArea(me.area_km2, lang()) : t('noArea');
    if (me.world_rank) hudChip.append(h('span', { class: 'hud-rank' }, t('worldRank', { n: me.world_rank })));
  }

  const tr = S.tracker;
  runBtn.replaceChildren(
    tr.state ? h('span', { class: 'dock-run-live' }, formatKm(tr.km, lang())) : h('span', {}, t('run')),
  );
  runBtn.classList.toggle('is-live', !!tr.state);

  badge.hidden = !me?.unread;
  badge.textContent = me && me.unread > 99 ? '99+' : String(me?.unread ?? '');

  const pending = me?.pending_run;
  callout.hidden = !pending || S.drawing || !!tr.state;
  if (pending) {
    callout.replaceChildren(
      h('span', {}, t('drawTitle', { km: formatKm(pending.distance_km, lang()) })),
      h('button', { type: 'button', class: 'btn btn-primary btn-small', onclick: () => startDrawMode() }, t('draw')),
    );
  }
}

async function handleLoginReturn(): Promise<void> {
  const m = /^#login=(.+)$/.exec(location.hash);
  if (!m) return;
  history.replaceState(null, '', location.pathname);
  const value = decodeURIComponent(m[1]);
  const messages: Record<string, Parameters<typeof t>[0]> = {
    unavailable: 'loginUnavailable',
    error: 'loginError',
    not_linked: 'loginNotLinked',
  };
  if (messages[value]) return toast(t(messages[value]), 5000);
  try {
    const before = getToken() ? (await api.sync(Number.MAX_SAFE_INTEGER).catch(() => null))?.me?.id : undefined;
    const res = await api.exchange(value);
    setToken(res.token);
    toast(before && before !== res.me.id ? t('loginSwitched') : t('loginDone'), 5000);
  } catch {
    toast(t('loginError'), 5000);
  }
}

async function boot(): Promise<void> {
  setLang(lang());
  S.view = new WorldView(document.getElementById('world') as HTMLCanvasElement, document.getElementById('scalebar')!);
  S.view.onTap = showPlayerCard;
  renderChrome();
  onChange(updateChrome);
  S.tracker.onChange = updateChrome;
  registerServiceWorker();

  S.config = await api.config().catch(() => null);
  await handleLoginReturn();

  try {
    await sync(true);
  } catch {
    toast(t('network'));
  }
  if (!S.me) {
    S.view.fitContent();
    showOnboarding();
  } else {
    if (!S.view.focusMe()) S.view.fitContent();
    void refreshSubscription();
  }

  if (S.tracker.running) {
    S.tracker.resume();
    openRunScreen();
    toast(t('resumed'));
  } else if (S.tracker.state) {
    openRunScreen();
  } else if (location.hash === '#news' && S.me) {
    history.replaceState(null, '', location.pathname);
    openNews();
  }

  setInterval(() => {
    if (document.visibilityState === 'visible') sync().catch(() => {});
  }, POLL_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') sync().catch(() => {});
  });
  // A notification tap on an already-open app arrives as a hash change.
  window.addEventListener('hashchange', () => {
    if (location.hash === '#news' && S.me) {
      history.replaceState(null, '', location.pathname);
      openNews();
    }
  });
}

void boot();
