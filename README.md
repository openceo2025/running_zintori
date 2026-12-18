# ハシリガキ

走った距離のぶんだけ、世界に1枚しかない真っ白な画用紙に一筆書きで線を引き、線で囲んだところを自分の陣地にする陣取りゲーム。仕様は [SPEC.md](SPEC.md)。

- スマホ向け Web アプリ（PWA）。ホーム画面に追加して使う
- サーバーは Node.js（VPS）でも Cloudflare Workers + D1（ChatGPT Sites の中身）でも、同じコードで動く
- データベースは SQLite（VPS ではファイル、Workers では D1）。表は初回アクセス時に自動で作られる

## 必要なもの

- Node.js 22.13 以上（`node:sqlite` を使うため）

## パソコンで試す

```bash
npm install
```

```bash
npm run build
```

```bash
node scripts/preview.mjs
```

http://localhost:8787 を開く。パソコンには GPS がないので、プレビューでは走る画面に「テスト用 +1 km」ボタンが出る。データは `data/preview.db` に入る（消せば最初から）。

コードを直しながら動かすときは `npm run dev`（http://localhost:5173、保存すると自動で反映）。

## テスト

```bash
npm test
```

図形の計算（輪の検出・陣地の足し引き・線の削除）、ゲーム全体の流れ（奪う・現在地を取られる・全滅・リスポーン・1日100 km）、プッシュ通知の暗号化（RFC 8291 のテストベクター）、ログインによる引き継ぎを確認している。

## 設定（.env）

`.env.example` を `.env` にコピーして埋める。空でもゲームは動き、通知とログインだけがオフになる。

| 変数 | 内容 |
|---|---|
| `PUBLIC_URL` | 公開 URL。Google ログインの戻り先に使う |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | プッシュ通知の鍵。`npm run gen:vapid` で作る |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | 引き継ぎ用の Google ログイン |
| `DB_PATH` | SQLite ファイルの場所（既定 `data/hashirigaki.db`） |
| `PORT` | 待ち受けポート（既定 8787） |
| `DEBUG_TOOLS` | `1` で「テスト用 +1 km」ボタンを出す。本番では `0` |

### Google ログインの準備

1. Google Cloud Console で「OAuth クライアント ID（ウェブアプリケーション）」を作る
2. 承認済みのリダイレクト URI に `<PUBLIC_URL>/auth/google/callback` を登録する
3. スコープは `openid` だけ。名前やメールは受け取らず、アカウント ID もハッシュにして保存する

## VPS に置く

GPS とプッシュ通知は HTTPS でしか動かないので、nginx や Caddy などで HTTPS にしてから、このサーバーへ転送する。

```bash
npm ci
```

```bash
npm run build
```

```bash
node dist/server/node.mjs
```

- `.env` は作業ディレクトリに置く（起動時に読み込む）
- 常駐させるなら systemd などで `node dist/server/node.mjs` を動かす
- バックアップ対象は `data/hashirigaki.db`（と同じ場所の `-wal` / `-shm`）

## Cloudflare Workers / ChatGPT Sites に置く

ChatGPT Sites は Cloudflare Workers + D1 の上で動く。入口は [src/server/worker.ts](src/server/worker.ts)、画面のファイルは `dist/client`。

```bash
npx wrangler d1 create hashirigaki
```

表示された `database_id` を [wrangler.toml](wrangler.toml) に書き、`[vars]` に公開鍵などを入れてから、秘密の値を登録する。

```bash
npx wrangler secret put VAPID_PRIVATE_KEY
```

```bash
npm run cf:deploy
```

ChatGPT Sites について、まだ確かめられていないこと:

- サービスワーカー（通知とホーム画面追加に必要）を置けるか
- 自分で書いたコードを Codex 経由で持ち込めるか
- 「ChatGPT でログイン」の API。今は Google ログインだけを実装している。Sites は外部のログインにも対応しているとされるので、Google のまま使える可能性がある

どれかがダメなら VPS に置く。

## しくみ

```
src/shared/geometry.ts   輪の検出（平面グラフの面）、陣地の足し引き、線の削除
src/shared/types.ts      API の型と定数（1日100 km、画用紙の広さ、クラス分け）
src/server/game.ts       走行の記録、描いた線の確定、奪い合い、ランキング、お知らせ
src/server/app.ts        API（Hono）、ログイン、通知の送信
src/server/push.ts       Web Push の暗号化と VAPID 署名（WebCrypto のみ）
src/server/node.ts       VPS 用の入口
src/server/worker.ts     Workers 用の入口
src/client/world-view.ts 画用紙の描画、拡大・移動、一筆書きの入力、陣地の予告表示
src/client/run-tracker.ts GPS で距離を測る（ブレの除去、途中保存、画面の点灯維持）
src/client/screens.ts    はじめの画面、走る画面、描く画面、結果
src/client/panels.ts     ランキング、お知らせ、設定、陣地をタップしたときのカード
public/sw.js             通知を受け取るサービスワーカー
```

- 同時に2人が線を確定したときは、世界全体の版番号で後から来た方をやり直すので、陣地の計算が食い違わない
- 画面は開いている間30秒ごとに最新の状態を取りに行く（常時接続は使わない）

## 分かっている制限

- Web アプリの間は、電源ボタンで画面をロックすると GPS が止まる（画面の自動消灯は防いでいる）。あとでスマホアプリにして解決する予定
- iPhone で通知を受け取るには、ホーム画面に追加する必要がある（iOS 16.4 以降）
- ズル対策はしない（仕様どおり）

## クレヨン練習帳と描きかけの再開

初回画面または「設定」の **走る前に、輪を描いてみる** から、GPS・名前入力なしで1 km分のクレヨンを試せます。①→②→③の順に点を置く、または先端からなぞって古い線を横切ると、実際と同じ判定で輪に色がつきます。この紙は共有ワールドにもランキングにも書き込みません。

本編では、最初の地点をタップすると走った距離に合わせて拡大します。「なぞる」と「点で描く」は途中で切り替え可能。どちらも同じ残り距離を使います。「あとで」やページを開き直した後も、同じブラウザ・同じ人・同じ走行であれば、描きかけと取り消し履歴を続けられます。下書きはゲームの画用紙上の点だけで、GPSの走行ルートは含みません。先端が奪われた場合や別の走行になった場合は、その下書きを使いません。新しい走行を送る前には、前の描く権利を失うときだけ確認文が出ます。

- 単体の練習帳：`npm run build:workbook` → `dist/workbook/hashirigaki-practice.html`。このHTMLだけでオフライン起動（本編の共有機能・GPSなし）。
- PC用の本編試遊パック：`npm run build` → `python3 scripts/package-playtest.py`。ZIPを展開し、Node.js 22.13以上で `node start.mjs`（Windows は `start.cmd`）を実行。専用ポート18792のループバックと専用DBだけを使い、公開サーバー・Googleログイン・プッシュ通知には接続しません。
- ブラウザ検証（任意）：PythonのPlaywrightとChromiumのある環境で、本編と単体練習帳のビルド後に `python3 scripts/smoke-pencil.py`。既存Chromiumを使う場合は `CHROMIUM_PATH` に実行ファイルを指定。試走はメモリ内のSQLiteで行い、実データに触れません。
