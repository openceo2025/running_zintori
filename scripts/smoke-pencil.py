import os, subprocess, pathlib
from playwright.sync_api import sync_playwright
CWD=pathlib.Path.cwd()
server=subprocess.Popen(['node','scripts/preview.mjs'],env={**os.environ,'PORT':'8805','DB_PATH':':memory:'},stdout=subprocess.PIPE)
server.stdout.readline()
errors=[];n=0
def check(condition,msg):
 global n
 assert condition,msg
 n+=1
 print('+',msg,flush=True)
def btn(p,name):return p.get_by_role('button',name=name,exact=True)
def tap(p,name):btn(p,name).click()
def run(p,replace=False):
 tap(p,'走る');tap(p,'スタート');tap(p,'テスト用 +1 km');tap(p,'ストップ');tap(p,'前の分と入れ替えて送る' if replace else '終わる');p.locator('#drawbar').wait_for()
def draft(p):
 return p.evaluate("""()=>{const k=Object.keys(localStorage).find(k=>k.startsWith('hashirigaki.pencil.'));return k?JSON.parse(localStorage.getItem(k)):null}""")
def len_marker(p):
 return p.locator('#scalebar').evaluate("""e=>{const [n,u]=e.dataset.label.split(' ');return e.offsetWidth/(Number(n)*(u==='km'?1:.001))}""")
def trial(p):
 tap(p,'1 に点を置く');tap(p,'2 に点を置く');tap(p,'3 に点を置く')
 check(p.locator('.study-status').inner_text().startswith('輪ができた'),'practice computed real enclosure')
 tap(p,'仕上がりを見る');check('一筆できあがり' in p.locator('.study-status').inner_text(),'practice finished')
try:
 with sync_playwright() as w:
  b=w.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox','--disable-dev-shm-usage'])
  def page(size,mobile,locale='ja-JP'):
   p=b.new_page(viewport=dict(width=size[0],height=size[1]),locale=locale,has_touch=mobile,is_mobile=mobile,reduced_motion='reduce')
   p.set_default_timeout(5500);p.on('pageerror',lambda x:errors.append(str(x)));p.route('https://**/*',lambda r:r.abort());return p
  p=page((390,844),True)
  p.goto('http://127.0.0.1:8805/',wait_until='domcontentloaded')
  p.locator('#onboard-nick').wait_for()
  p.get_by_role('button',name='走る前に、輪を描いてみる',exact=False).click()
  trial(p);tap(p,'もう一枚描く');tap(p,'1 に点を置く');tap(p,'1つ戻す')
  check('1,000 m' in p.locator('.study-left').inner_text() or '1000 m' in p.locator('.study-left').inner_text(),'undo restores practice budget')
  tap(p,'練習を終える');check(p.locator('#onboard-nick').is_visible(),'no registration required to practice')
  p.locator('#onboard-nick').fill('試走');tap(p,'はじめる');run(p);p.wait_for_timeout(80)
  before=len_marker(p);p.touchscreen.tap(195,422);p.wait_for_timeout(80);after=len_marker(p)
  print('first-run px/km',before,after);check(before<25 and after>500,'first-run full sheet then finger-scale pencil')
  tap(p,'点で描く')
  p.touchscreen.tap(288,422);p.touchscreen.tap(288,491);d=draft(p)
  check(len(d['pts'])==3 and d['mode']=='points','touch vertices saved without spending a second run')
  tap(p,'あとで');check(p.locator('#callout').is_visible(),'draw later stays actionable')
  p.reload(wait_until='domcontentloaded');tap(p,'描く');check(draft(p)==d,'reload retained undo history')
  check(btn(p,'点で描く').get_attribute('aria-pressed')=='true','input mode restored')
  tap(p,'1つ戻す');check(len(draft(p)['pts'])==2,'undo after reload removes only last corner')
  tap(p,'最初から');check(draft(p) is None,'clear discards only free-start pencil')
  # Current camera remains at last position after clear. Choose its center again.
  p.touchscreen.tap(195,422)
  for x,y in [(288,422),(288,491),(217,491),(217,370),(65,370),(300,370)]: p.touchscreen.tap(x,y)
  check(btn(p,'確定').is_enabled(),'budget capped at earned length; commit enabled')
  check(p.locator('.draw-preview').is_visible(),'actual crossing previews enclosed area')
  tap(p,'確定');p.locator('.field-ticket').wait_for()
  check('1.00 km' in p.locator('.field-ticket').inner_text() and p.locator('.result-gain').is_visible(),'real server awards territory and prints the route')
  check(draft(p) is None,'committing clears saved draft')
  tap(p,'OK');tap(p,'ランキング')
  p.locator('.rank-name').first.wait_for()
  check('試走' in p.locator('.sheet').inner_text(),'captured territory appears in real ranking')
  tap(p,'閉じる');tap(p,'設定');p.get_by_role('button',name='走る前に、輪を描いてみる',exact=False).click();p.keyboard.press('Escape')
  check(p.locator('.sheet').is_visible(),'Escape closes practice, not settings underneath');tap(p,'閉じる')
  run(p);p.wait_for_timeout(80);tap(p,'点で描く');p.touchscreen.tap(266,422);d=draft(p);check(len(d['pts'])==2 and d['anchor'] is not None,'second real run starts at previous tip')
  tap(p,'あとで');tap(p,'走る');tap(p,'スタート');tap(p,'テスト用 +1 km');tap(p,'ストップ')
  check(p.locator('.run-replace').is_visible(),'before replacing unused distance, clear warning shown')
  tap(p,'続ける');check(draft(p)==d,'continue instead of replace keeps old draft')
  tap(p,'ストップ');tap(p,'前の分と入れ替えて送る');p.locator('#drawbar').wait_for();check(btn(p,'1つ戻す').is_disabled(),'fresh run does not inherit expired draft')
  tap(p,'あとで');tap(p,'描く');check(btn(p,'1つ戻す').is_disabled(),'expired draft remains unavailable')
  p.close()
  # Real Mouse/Chromium pointer stream: use the pad without course buttons.
  off=CWD/'dist/workbook/hashirigaki-practice.html'
  for size,mobile,locale in [((320,568),True,'ja-JP'),((568,320),True,'ja-JP'),((1366,768),False,'en-US')]:
   p=page(size,mobile,locale);requests=[];p.on('request',lambda req:requests.append(req.url));p.context.set_offline(True);p.goto(off.as_uri())
   p.locator('dialog[open]').wait_for()
   metrics=p.locator('dialog').evaluate('(e)=>[e.scrollWidth,e.clientWidth,document.documentElement.scrollWidth,innerWidth]')
   check(metrics[0]<=metrics[1]+1 and metrics[2]<=metrics[3]+1,f'{size} no horizontal overflow')
   names=['1 に点を置く','2 に点を置く','3 に点を置く'] if mobile else ['Place point 1','Place point 2','Place point 3']
   for name in names:
    target=btn(p,name);check(target.bounding_box()['width']>=44 and target.bounding_box()['height']>=44,f'{size} waypoint target')
    if not mobile: target.focus();p.keyboard.press('Enter')
    else:target.tap()
   tap(p,'仕上がりを見る' if mobile else 'See result')
   check(p.locator('dialog.has-result').is_visible(),f'{size} offline result using touch or keyboard')
   check(not any(x.startswith(('http:','https:')) for x in requests),f'{size} offline zero HTTP requests')
   check(p.evaluate('()=>localStorage.length')==0,f'{size} practice never writes game storage')
   p.close()
  p=page((1024,720),False);p.context.set_offline(True);p.goto(off.as_uri());tap(p,'なぞる')
  paper=p.locator('.study-paper canvas').bounding_box();scale=min(paper['width'],paper['height'])/.65
  def xy(point):
   return (paper['x']+paper['width']/2+(point[0]-.035)*scale,paper['y']+paper['height']/2+(point[1]-.015)*scale)
  p.mouse.move(*xy((.10,0)));p.mouse.down()
  for vert in [(.19,-.18),(-.13,-.22),(-.11,.28)]:p.mouse.move(*xy(vert),steps=7)
  p.mouse.up()
  check(btn(p,'仕上がりを見る').is_enabled() and '輪ができた' in p.locator('.study-status').inner_text(),'freehand with real mouse also captures')
  tap(p,'1つ戻す');check('1000 m' in p.locator('.study-left').inner_text(),'one continuous drag is one undo')
  p.close()
  check(not errors,f'no page crashes: {errors}');b.close()
finally:
 server.terminate();server.wait()
print(n,'browser checks passed',flush=True)
