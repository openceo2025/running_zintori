"""Create an offline, localhost-only prebuilt playtest after npm run build.
The zip contains runnable files only, never .env, logs, keys or a database.
"""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import re

root=Path(__file__).resolve().parents[1]
out=root/'dist'/'hashirigaki-playtest.zip'
client=root/'dist'/'client'
def add(z,name,data): z.writestr('hashirigaki-playtest/'+name,data)
launcher="""import {fileURLToPath} from 'node:url';
import {dirname} from 'node:path';
process.chdir(dirname(fileURLToPath(import.meta.url)));
Object.assign(process.env,{
  HASHIRIGAKI_LISTEN_HOST:'127.0.0.1',PORT:'18792',DB_PATH:'data/playtest.sqlite',
  DEBUG_TOOLS:'1',PUBLIC_URL:'',GOOGLE_CLIENT_ID:'',GOOGLE_CLIENT_SECRET:'',
  VAPID_PUBLIC_KEY:'',VAPID_PRIVATE_KEY:'',VAPID_SUBJECT:'',STATIC_DIR:'dist/client'
});
console.log('Playtest: http://127.0.0.1:18792');
await import('./dist/server/node.mjs');
"""
readme="""ハシリガキ｜PC用ローカル試遊版

Node.js 22.13 以上が入ったPCで、ZIPをすべて展開してください。
Windows: start.cmd を開く。macOS / Linux: 展開したフォルダで node start.mjs
ブラウザで http://127.0.0.1:18792 を開きます。終わるときは端末で Ctrl+C。
ネット接続、npm install、アカウントやAPIキーは不要です。

初めてなら「走る前に、輪を描いてみる」でお試し。練習はGPS不要で記録も残りません。
本編: ニックネームと色 → 走る → スタート → テスト用 +1 km → ストップ → 終わる。
GPSの許可は不要です。紙をタップして開始地点を決め、なぞる／点で描くで一筆書き。
輪を作って残りを使い切ると確定できます。あとで→描くで同じ下書きに戻れます。

このPCの専用アドレスでのみ動作します。データは同梱フォルダ内 data/playtest.sqlite と
このアドレス専用のブラウザ保存領域に残ります。本番のログインや通知は使いません。
別の端末や実際の共有ワールドへの公開版ではありません。
"""
with ZipFile(out,'w',compression=ZIP_DEFLATED) as z:
 for path in sorted(client.rglob('*')):
  if not path.is_file():continue
  rel='dist/client/'+path.relative_to(client).as_posix()
  if path.name=='index.html':
   s=path.read_text();s=re.sub(r'<link\b[^>]*https://fonts\.(?:googleapis|gstatic)\.com[^>]*>','',s,flags=re.I)
   add(z,rel,s)
  else:add(z,rel,path.read_bytes())
 add(z,'dist/server/node.mjs',(root/'dist/server/node.mjs').read_bytes())
 add(z,'start.mjs',launcher)
 add(z,'start.cmd','@echo off\r\ncd /d "%~dp0"\r\nnode start.mjs\r\npause\r\n')
 add(z,'README.txt',readme)
 # Keep shipped attribution next to the bundle rather than harvesting assets.
 for dep in ('hono','@hono/node-server','polygon-clipping','robust-predicates','splaytree'):
  folder=root/'node_modules'/dep
  for f in sorted(folder.glob('*')):
   if f.is_file() and re.fullmatch('(?:licen[cs]e|notice|copying)(?:\\..*)?',f.name,re.I):
    add(z,'licenses/'+dep.replace('/','-')+'-'+f.name,f.read_bytes())
 add(z,'licenses/splaytree-LICENSE.txt',(root/'node_modules/splaytree/Readme.md').read_text().rsplit('## License',1)[1])
print(out)
