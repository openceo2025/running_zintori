import type { Lang } from '../shared/types.ts';

const ja = {
  appName: 'ハシリガキ',
  tagline: '走った距離のぶんだけ、世界に1枚の画用紙に線を引く。囲んだところが、あなたの陣地。',
  rule1: 'アプリで走ると、その距離だけ線を描ける',
  rule2: '線は一筆書き。いつも前回の続きから',
  rule3: '線が交わって囲んだところが陣地。あとから囲んだ人が奪える',
  nickname: 'ニックネーム',
  nicknameHint: '本名は避けてね。あとから変えられます',
  color: 'あなたのクレヨン',
  customColor: '好きな色',
  start: 'はじめる',
  haveAccount: '別の端末から引き継ぐ（ログイン）',
  run: '走る',
  draw: '描く',
  ranking: 'ランキング',
  news: 'お知らせ',
  settings: '設定',
  findMe: '自分',
  myArea: 'あなたの陣地',
  worldRank: '世界 {n} 位',
  noArea: 'まだ陣地なし',
  runTitle: 'ラン',
  gpsWaiting: 'GPS を探しています…',
  gpsOk: 'GPS 良好（±{m} m）',
  gpsWeak: 'GPS が弱い（±{m} m）。空が見える場所へ',
  gpsDenied: '位置情報が許可されていません。ブラウザの設定で許可してください',
  gpsUnsupported: 'この端末では位置情報が使えません',
  startRun: 'スタート',
  stopRun: 'ストップ',
  confirmStop: 'ここで終わりにしますか？',
  finish: '終わる',
  keepRunning: '続ける',
  elapsed: '時間',
  pace: 'ペース',
  todayLeft: '今日あと {km}',
  wakeOn: '画面は自動で消えません。電源ボタンでロックすると計測が止まります',
  wakeOff: 'この端末は画面を点けたままにできません。自動ロックをオフにして走ってください',
  resumed: '計測中の走行を続きから再開しました',
  unsent: 'まだ送れていない走行があります',
  sendRun: 'この走行を送る',
  discardRun: '捨てる',
  dailyLimit: '今日の上限（100 km）に達しました',
  tooShort: '距離が短すぎて描けません',
  capped: '今日の上限を超えた分は数えません（{km} まで）',
  debugAdd: 'テスト用 +1 km',
  close: '閉じる',
  drawTitle: '{km} 描けます',
  left: 'のこり',
  hintTip: '光っている先端から1本指でなぞる。2本指で移動・拡大',
  hintStart: '好きな場所をタップして、描き始める場所を決めてください',
  undo: '1つ戻す',
  clear: '最初から',
  commit: '確定',
  later: 'あとで',
  goTip: '先端へ',
  ready: '描き切りました。確定できます',
  enclosing: '囲めそう: {a}',
  tipMoved: '描いている間に現在地が取られました。新しい先端から描き直してください',
  runGone: 'この描く権利はもう使えません',
  resultTitle: '描けました',
  gained: '+{a}',
  noLoop: '今回は輪ができませんでした',
  tookFrom: '「{name}」から {a} 奪った',
  total: '合計 {a}',
  ok: 'OK',
  lastRun: '最後に走った: {when}・{km}',
  neverRan: 'まだ走っていない',
  you: 'あなた',
  world: '世界',
  byClass: 'クラス別',
  class0: '〜3 km',
  class1: '3〜5 km',
  class2: '5〜10 km',
  class3: '10〜21 km',
  class4: '21 km〜',
  classNote: '直近30日の、1回あたりの平均距離でクラスを分けています',
  yourClass: 'あなたのクラス: {c}（平均 {km}）',
  noClass: '直近30日に走ると、クラスが決まります',
  emptyRanking: 'まだ誰もいません',
  yourRank: 'あなた: {n} 位',
  unranked: 'あなた: ランク外',
  newsEmpty: 'まだお知らせはありません',
  evTaken: '「{name}」が {km} 走って、あなたの陣地を {a} 取った',
  evTook: '「{name}」から {a} 取った',
  evTipTaken: '「{name}」に現在地を取られた。線が残っているところから再開します',
  evWiped: '「{name}」に線をすべて消された。好きな場所からリスポーンできます',
  ranAt: '{when} に走った',
  someone: 'だれか',
  profile: 'プロフィール',
  save: '保存',
  saved: '保存しました',
  language: '言語',
  notifications: 'プッシュ通知',
  notifyOn: '通知をオンにする',
  notifyOff: '通知をオフにする',
  notifyEnabled: 'オン：陣地や現在地を取られたら通知します',
  notifyUnsupported: 'このブラウザは通知を受け取れません。iPhone はホーム画面に追加すると使えます（iOS 16.4 以降）',
  notifyDenied: '通知がブロックされています。ブラウザの設定で許可してください',
  notifyNotConfigured: 'このサーバーでは通知がまだ設定されていません',
  transfer: '引き継ぎ',
  loginGoogle: 'Google でログイン',
  linked: 'ログイン済み。別の端末で同じアカウントにログインすると、続きから遊べます',
  notLinked: 'ログインしておくと、スマホを替えても続きから遊べます。ゲーム内に名前やメールは出ません',
  loginUnavailable: 'このサーバーではログインがまだ設定されていません',
  loginDone: 'ログインしました',
  loginSwitched: 'ログインしたアカウントのデータに切り替えました',
  loginNotLinked: 'このアカウントにはまだゲームがありません。はじめての方は「はじめる」から',
  loginError: 'ログインできませんでした',
  install: 'ホーム画面に追加すると、アプリのように使えて通知も届きます',
  respawn: '線がすべて消えました。次に描くときは好きな場所から始められます',
  network: '通信に失敗しました。もう一度お試しください',
  paperSize: '画用紙 {w} 四方',
};

export type MsgKey = keyof typeof ja;

const en: Record<MsgKey, string> = {
  appName: 'Hashirigaki',
  tagline: 'Run, then draw that distance on the one sheet of paper the whole world shares. Whatever you enclose is yours.',
  rule1: 'Every run earns that much line to draw',
  rule2: 'One continuous line, always picking up where you left off',
  rule3: 'Loops you close become territory, and a later loop can take it',
  nickname: 'Nickname',
  nicknameHint: 'Skip your real name. You can change it later.',
  color: 'Your crayon',
  customColor: 'Any color',
  start: 'Start playing',
  haveAccount: 'Continue from another device (sign in)',
  run: 'Run',
  draw: 'Draw',
  ranking: 'Ranking',
  news: 'News',
  settings: 'Settings',
  findMe: 'Me',
  myArea: 'Your territory',
  worldRank: 'World #{n}',
  noArea: 'No territory yet',
  runTitle: 'Run',
  gpsWaiting: 'Finding GPS…',
  gpsOk: 'GPS ready (±{m} m)',
  gpsWeak: 'Weak GPS (±{m} m). Head somewhere with open sky.',
  gpsDenied: 'Location is blocked. Allow it in your browser settings.',
  gpsUnsupported: 'Location isn’t available on this device.',
  startRun: 'Start',
  stopRun: 'Stop',
  confirmStop: 'Finish this run?',
  finish: 'Finish',
  keepRunning: 'Keep going',
  elapsed: 'Time',
  pace: 'Pace',
  todayLeft: '{km} left today',
  wakeOn: 'The screen stays on. Locking it with the power button pauses tracking.',
  wakeOff: 'This device can’t keep the screen on by itself. Turn off auto-lock while you run.',
  resumed: 'Picked up your unfinished run.',
  unsent: 'This run hasn’t been sent yet.',
  sendRun: 'Send this run',
  discardRun: 'Discard',
  dailyLimit: 'You’ve reached today’s 100 km limit.',
  tooShort: 'That run is too short to draw.',
  capped: 'Only {km} counts toward today’s 100 km limit.',
  debugAdd: 'Test: +1 km',
  close: 'Close',
  drawTitle: 'You have {km} to draw',
  left: 'left',
  hintTip: 'Trace from the glowing tip with one finger. Two fingers move and zoom.',
  hintStart: 'Tap anywhere to choose where your line starts.',
  undo: 'Undo',
  clear: 'Start over',
  commit: 'Confirm',
  later: 'Later',
  goTip: 'Find tip',
  ready: 'All drawn. Ready to confirm.',
  enclosing: 'Enclosing: {a}',
  tipMoved: 'Your tip was taken while you drew. Redraw from the new tip.',
  runGone: 'This drawing can’t be used anymore.',
  resultTitle: 'Drawn',
  gained: '+{a}',
  noLoop: 'No loop closed this time.',
  tookFrom: 'Took {a} from {name}',
  total: 'Total {a}',
  ok: 'OK',
  lastRun: 'Last run: {when} · {km}',
  neverRan: 'Hasn’t run yet',
  you: 'You',
  world: 'World',
  byClass: 'By class',
  class0: 'Under 3 km',
  class1: '3–5 km',
  class2: '5–10 km',
  class3: '10–21 km',
  class4: '21 km+',
  classNote: 'Classes group runners by average distance per run over the last 30 days.',
  yourClass: 'Your class: {c} (avg {km})',
  noClass: 'Run within the last 30 days to get a class.',
  emptyRanking: 'No one here yet.',
  yourRank: 'You: #{n}',
  unranked: 'You: not ranked',
  newsEmpty: 'Nothing yet.',
  evTaken: '{name} ran {km} and took {a} of your territory',
  evTook: 'You took {a} from {name}',
  evTipTaken: '{name} took your tip. You’ll continue from where your line survives.',
  evWiped: '{name} erased all of your line. Respawn anywhere you like.',
  ranAt: 'ran {when}',
  someone: 'Someone',
  profile: 'Profile',
  save: 'Save',
  saved: 'Saved',
  language: 'Language',
  notifications: 'Push notifications',
  notifyOn: 'Turn on notifications',
  notifyOff: 'Turn off notifications',
  notifyEnabled: 'On: you’ll hear when your territory or tip is taken.',
  notifyUnsupported: 'This browser can’t receive notifications. On iPhone, add the app to your Home Screen first (iOS 16.4+).',
  notifyDenied: 'Notifications are blocked. Allow them in your browser settings.',
  notifyNotConfigured: 'Notifications aren’t set up on this server yet.',
  transfer: 'Carry over',
  loginGoogle: 'Sign in with Google',
  linked: 'Signed in. Sign in with the same account on another device to keep playing there.',
  notLinked: 'Sign in to keep playing on a new phone. Your name and email never appear in the game.',
  loginUnavailable: 'Sign-in isn’t set up on this server yet.',
  loginDone: 'Signed in.',
  loginSwitched: 'Switched to the game saved with that account.',
  loginNotLinked: 'That account has no game yet. New here? Tap “Start playing”.',
  loginError: 'Sign-in failed.',
  install: 'Add it to your Home Screen to use it like an app and get notifications.',
  respawn: 'Your whole line is gone. Next time you draw, start anywhere.',
  network: 'Couldn’t reach the server. Try again.',
  paperSize: 'Paper: {w} square',
};

const dicts: Record<Lang, Record<MsgKey, string>> = { ja, en };
const LANG_KEY = 'hashirigaki.lang';

function detect(): Lang {
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (saved === 'ja' || saved === 'en') return saved;
  } catch {
    // storage unavailable
  }
  return navigator.language?.toLowerCase().startsWith('ja') ? 'ja' : 'en';
}

let current: Lang = detect();

export function lang(): Lang {
  return current;
}

export function setLang(l: Lang): void {
  current = l;
  document.documentElement.lang = l;
  try {
    localStorage.setItem(LANG_KEY, l);
  } catch {
    // storage unavailable
  }
}

export function t(key: MsgKey, vars: Record<string, string | number> = {}): string {
  return dicts[current][key].replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
}

export function formatWhen(ms: number): string {
  return new Intl.DateTimeFormat(current, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(ms);
}

export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(h ? 2 : 1, '0');
  return `${h ? h + ':' : ''}${mm}:${String(sec).padStart(2, '0')}`;
}

export function formatPace(ms: number, km: number): string {
  if (km < 0.05) return '–';
  const perKm = ms / km / 1000;
  const m = Math.floor(perKm / 60);
  const s = Math.round(perKm % 60);
  return `${m}'${String(s).padStart(2, '0')}"/km`;
}
