import { workbookButton } from './workbook.ts';
import { formatArea, formatKm } from '../shared/format.ts';
import { CLASS_COUNT, type EventItem, type Lang, type PublicPlayer, type RankingResponse } from '../shared/types.ts';
import { api } from './api.ts';
import { formatWhen, lang, setLang, t, type MsgKey } from './i18n.ts';
import { currentSubscription, disablePush, enablePush, pushSupported } from './notify.ts';
import { S, emit, setMe } from './state.ts';
import { append, closeSheet, colorPicker, h, inkOn, openSheet, spinner, swatch, toast } from './ui.ts';

const className = (cls: number) => t(`class${cls}` as MsgKey);

// ---------------------------------------------------------------- ranking

export function openRanking(scope: 'world' | 'class' = 'world'): void {
  const sheet = openSheet(t('ranking'));
  const tabs = h('div', { class: 'tabs', role: 'tablist' });
  const classChips = h('div', { class: 'chips' });
  const note = h('p', { class: 'muted small' });
  const list = h('ol', { class: 'rank-list' });
  const foot = h('p', { class: 'rank-foot' });
  append(sheet.body, tabs, classChips, note, list, foot);

  let cls: number | undefined;
  const load = async () => {
    tabs.replaceChildren(
      ...(['world', 'class'] as const).map((s) =>
        h(
          'button',
          {
            type: 'button',
            role: 'tab',
            class: 'tab',
            'aria-selected': String(scope === s),
            onclick: () => {
              scope = s;
              cls = undefined;
              void load();
            },
          },
          s === 'world' ? t('world') : t('byClass'),
        ),
      ),
    );
    list.replaceChildren(spinner());
    foot.textContent = '';
    let res: RankingResponse;
    try {
      res = await api.rankings(scope, cls);
    } catch {
      list.replaceChildren(h('li', { class: 'muted' }, t('network')));
      return;
    }
    classChips.hidden = scope !== 'class';
    note.hidden = scope !== 'class';
    if (scope === 'class') {
      cls = res.cls ?? 0;
      classChips.replaceChildren(
        ...Array.from({ length: CLASS_COUNT }, (_, i) =>
          h(
            'button',
            {
              type: 'button',
              class: 'chip chip-btn',
              'aria-pressed': String(i === cls),
              onclick: () => {
                cls = i;
                void load();
              },
            },
            className(i),
          ),
        ),
      );
      note.textContent =
        res.my_cls === null
          ? `${t('classNote')} ${t('noClass')}`
          : `${t('classNote')} ${t('yourClass', { c: className(res.my_cls), km: formatKm(res.my_avg_km ?? 0, lang(), 1) })}`;
    }

    list.replaceChildren(
      ...(res.entries.length
        ? res.entries.map((e) =>
            h(
              'li',
              { class: `rank-row${e.id === S.me?.id ? ' is-me' : ''}` },
              h(
                'button',
                {
                  type: 'button',
                  class: 'rank-btn',
                  onclick: () => {
                    if (S.view.focusPlayer(e.id)) closeSheet();
                  },
                },
                h('span', { class: 'rank-n' }, e.rank),
                swatch(e.color),
                h('span', { class: 'rank-name' }, e.nickname, e.id === S.me?.id ? h('span', { class: 'you' }, t('you')) : null),
                h('span', { class: 'rank-area' }, formatArea(e.area_km2, lang())),
              ),
            ),
          )
        : [h('li', { class: 'muted empty' }, t('emptyRanking'))]),
    );
    if (S.me) foot.textContent = res.my_rank ? t('yourRank', { n: res.my_rank }) : t('unranked');
  };
  void load();
}

// ---------------------------------------------------------------- news

function eventText(e: EventItem): string {
  const name = e.actor_nickname || t('someone');
  const a = formatArea(e.area_km2 ?? 0, lang());
  const km = formatKm(e.run_km ?? 0, lang());
  switch (e.type) {
    case 'taken':
      return t('evTaken', { name, km, a });
    case 'took':
      return t('evTook', { name, a });
    case 'tip_taken':
      return t('evTipTaken', { name });
    case 'wiped':
      return t('evWiped', { name });
  }
}

export function openNews(): void {
  const sheet = openSheet(t('news'));
  const list = h('ul', { class: 'news-list' });
  const more = h('button', { type: 'button', class: 'btn btn-ghost btn-block', hidden: true }, '…');
  append(sheet.body, list, more);
  list.append(spinner());

  let oldest = 0;
  let firstPage = true;
  const load = async () => {
    try {
      const res = await api.events(oldest);
      if (firstPage) list.replaceChildren();
      for (const e of res.events) {
        const unseen = e.id > res.last_seen_id;
        list.append(
          h(
            'li',
            { class: `news-item news-${e.type}${unseen ? ' is-new' : ''}` },
            swatch(e.actor_color ?? '#8c8796', 'sm'),
            h(
              'div',
              {},
              h('p', { class: 'news-text' }, eventText(e)),
              h('p', { class: 'news-when' }, e.run_at ? t('ranAt', { when: formatWhen(e.run_at) }) : formatWhen(e.created_at)),
            ),
          ),
        );
      }
      if (firstPage && !res.events.length) list.append(h('li', { class: 'muted empty' }, t('newsEmpty')));
      if (firstPage && res.events.length) {
        await api.markSeen(res.events[0].id).catch(() => {});
        if (S.me) setMe({ ...S.me, unread: 0 });
      }
      firstPage = false;
      oldest = res.events[res.events.length - 1]?.id ?? oldest;
      more.hidden = res.events.length < 50;
    } catch {
      if (firstPage) list.replaceChildren(h('li', { class: 'muted' }, t('network')));
    }
  };
  more.addEventListener('click', () => void load());
  void load();
}

// ---------------------------------------------------------------- settings

export function openSettings(rerender: () => void): void {
  const me = S.me;
  const sheet = openSheet(t('settings'));
  const section = (title: string, ...children: (Node | null)[]) =>
    h('section', { class: 'settings-section' }, h('h3', { class: 'settings-title' }, title), ...children);

  sheet.body.append(workbookButton());
  if (me) {
    let color = me.color;
    const nick = h('input', { id: 'settings-nick', class: 'field', maxlength: 20, value: me.nickname, autocomplete: 'nickname' });
    const saveBtn = h('button', { type: 'submit', class: 'btn btn-primary' }, t('save'));
    const paintSave = () => {
      saveBtn.style.setProperty('--btn', color);
      saveBtn.style.setProperty('--btn-ink', inkOn(color));
    };
    const form = h(
      'form',
      { class: 'settings-form' },
      h('label', { class: 'field-label', for: 'settings-nick' }, t('nickname')),
      nick,
      h('p', { class: 'field-label' }, t('color')),
      colorPicker(color, (c) => {
        color = c;
        paintSave();
      }),
      saveBtn,
    );
    paintSave();
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = nick.value.trim();
      if (!name) return nick.focus();
      saveBtn.disabled = true;
      try {
        const res = await api.updateMe({ nickname: name, color });
        setMe(res.me);
        toast(t('saved'));
      } catch {
        toast(t('network'));
      }
      saveBtn.disabled = false;
    });
    sheet.body.append(section(t('profile'), form));
  }

  const langRow = h(
    'div',
    { class: 'segmented', role: 'radiogroup', 'aria-label': t('language') },
    ...(['ja', 'en'] as Lang[]).map((l) =>
      h(
        'button',
        {
          type: 'button',
          role: 'radio',
          'aria-checked': String(lang() === l),
          onclick: async () => {
            setLang(l);
            if (S.me) api.updateMe({ lang: l }).then((r) => setMe(r.me)).catch(() => {});
            rerender();
            openSettings(rerender);
          },
        },
        l === 'ja' ? '日本語' : 'English',
      ),
    ),
  );
  sheet.body.append(section(t('language'), langRow));

  if (me) {
    const status = h('p', { class: 'muted small' });
    const btn = h('button', { type: 'button', class: 'btn' });
    const renderPush = async () => {
      btn.hidden = true;
      if (!S.config?.vapid_public_key) return void (status.textContent = t('notifyNotConfigured'));
      if (!pushSupported()) return void (status.textContent = t('notifyUnsupported'));
      if (Notification.permission === 'denied') return void (status.textContent = t('notifyDenied'));
      const sub = await currentSubscription();
      const on = !!sub && Notification.permission === 'granted';
      status.textContent = on ? t('notifyEnabled') : '';
      btn.textContent = on ? t('notifyOff') : t('notifyOn');
      btn.hidden = false;
      btn.onclick = async () => {
        btn.disabled = true;
        if (on) await disablePush();
        else {
          const r = await enablePush(S.config!.vapid_public_key!);
          if (r === 'denied') toast(t('notifyDenied'));
          if (r === 'error') toast(t('network'));
        }
        btn.disabled = false;
        void renderPush();
      };
    };
    void renderPush();
    sheet.body.append(section(t('notifications'), status, btn));

    const loginText = h('p', { class: 'muted small' });
    let loginBtn: HTMLElement | null = null;
    if (!S.config?.login_provider) loginText.textContent = t('loginUnavailable');
    else if (me.linked) loginText.textContent = t('linked');
    else {
      loginText.textContent = t('notLinked');
      loginBtn = h(
        'button',
        {
          type: 'button',
          class: 'btn',
          onclick: async () => {
            try {
              const { ticket } = await api.loginTicket();
              location.href = `/auth/google/start?ticket=${encodeURIComponent(ticket)}`;
            } catch {
              toast(t('network'));
            }
          },
        },
        t('loginGoogle'),
      );
    }
    sheet.body.append(section(t('transfer'), loginText, loginBtn));
  }

  const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone;
  if (!standalone) sheet.body.append(h('p', { class: 'install-hint' }, t('install')));
  sheet.body.append(h('p', { class: 'muted small' }, t('paperSize', { w: formatKm(S.halfKm * 2, lang(), 1) })));
  emit();
}

// ---------------------------------------------------------------- player card

let card: HTMLElement | null = null;

export function showPlayerCard(p: PublicPlayer | null): void {
  card?.remove();
  card = null;
  if (!p) return;
  const isMe = p.id === S.me?.id;
  card = h(
    'aside',
    { class: 'player-card', style: `--c:${p.color}` },
    swatch(p.color, 'lg'),
    h(
      'div',
      { class: 'player-info' },
      h('p', { class: 'player-name' }, p.nickname, isMe ? h('span', { class: 'you' }, t('you')) : null),
      h('p', { class: 'player-area' }, formatArea(p.area_km2, lang())),
      h(
        'p',
        { class: 'muted small' },
        p.last_run_at ? t('lastRun', { when: formatWhen(p.last_run_at), km: formatKm(p.last_run_km ?? 0, lang()) }) : t('neverRan'),
      ),
    ),
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': t('close'), onclick: () => showPlayerCard(null) }, '×'),
  );
  document.getElementById('overlay-root')!.append(card);
}
