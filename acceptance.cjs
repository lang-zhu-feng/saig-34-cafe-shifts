'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {spawn,execFileSync}=require('node:child_process')
const {DatabaseSync}=require('node:sqlite'),{chromium}=require('playwright')
process.chdir(__dirname)
fs.mkdirSync('tmp',{recursive:true})
const dir=fs.mkdtempSync(path.resolve('tmp','accept-')),DB=path.join(dir,'trial.sqlite')
process.env.TMP=process.env.TEMP=dir
const PORT='28134',url='http://127.0.0.1:'+PORT+'/'
const out=path.join('截图','09-独立验收-'+new Date().toISOString().replace(/\D/g,'').slice(0,17))
fs.mkdirSync(out,{recursive:true})
const report={date:new Date().toISOString(),node:process.version,port:PORT,synthetic:[],images:[],pending:'真人麦克风、实际读屏软件、现场使用'}
let proc,browser,a,b,c,d,sql
const errors=[]
async function stop(){
 if(proc&&proc.exitCode===null&&proc.signalCode===null)await new Promise(resolve=>{proc.once('exit',resolve);proc.kill()})
}
async function start(){
 await stop()
 await new Promise((resolve,reject)=>{
  proc=spawn(process.execPath,['launch.cjs','--open'],{windowsHide:true,env:{...process.env,DB,PORT,SAIG_HEADLESS:'1',BIND:'127.0.0.1'}})
  proc.stdout.on('data',buf=>{if(buf.toString().includes('READY'))resolve()})
  proc.stderr.on('data',b=>{if(!/ExperimentalWarning/.test(String(b)))console.error(String(b))})
  proc.once('exit',()=>reject(Error('独立服务未就绪，检查 28134 是否空闲。')))
 })
}
const api=(p,op,body={})=>p.evaluate(async body=>(await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({actor,...body})})).json(),{op,...body})
const page=async(width=1360,height=920)=>{
 const p=await browser.newPage({viewport:{width,height}})
 p.setDefaultTimeout(10500)
 p.on('pageerror',e=>errors.push(e.message))
 p.on('dialog',d=>d.accept())
 return p
}
const see=(p,t)=>p.getByText(t,{exact:false}).first().waitFor()
const fit=async p=>assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'存在水平溢出')
const shot=async(p,title,fullPage=true)=>{
 if(fullPage)await p.evaluate(()=>scrollTo(0,0))
 await p.waitForTimeout(120);await fit(p)
 const file=title+'.png'
 await p.screenshot({path:path.join(out,file),fullPage})
 report.images.push(file)
}
function verify(v){
 assert.equal(v.workers.length,20)
 for(const w of v.workers){
  const slots=v.plan.filter(a=>a.code===w.code).map(a=>v.slots.find(s=>s.slot===a.slot)).sort((a,b)=>a.begin-b.begin)
  slots.forEach((s,i)=>{assert(s.begin>=w.begin&&s.end<=w.end);if(i)assert(slots[i-1].end<=s.begin)})
 }
 for(const s of v.slots)assert(v.plan.filter(a=>a.slot===s.slot).length<=s.need)
 return {assigned:v.plan.length,missing:v.slots.reduce((n,s)=>n+s.need,0)-v.plan.length,violations:0}
}
function boundary(){
 const {pay,match}=require('./business.cjs')
 assert.equal(pay(2400,90),60);assert.equal(pay(1800,1),1)
 const custom=match([{code:'1',begin:0,end:150},{code:'2',begin:0,end:100}],[{slot:'X',block:1,begin:0,end:100,need:1},{slot:'Y',block:1,begin:10,end:120,need:1},{slot:'Z',block:2,begin:120,end:150,need:1}])
 assert.equal(custom.find(x=>x.slot==='Y').code,'1');assert.equal(custom.length,3)
 const db=new DatabaseSync(':memory:')
 const one=(q,...a)=>db.prepare(q).get(...a),all=(q,...a)=>db.prepare(q).all(...a),run=(q,...a)=>db.prepare(q).run(...a)
 let t=1800000000
 const call=require('./business.cjs')({db,one,all,run,check:assert,id:()=>require('node:crypto').randomUUID(),clock:()=>t})
 require('./identity.cjs')({db,one,run,check:assert})
 const manager=(op,b={})=>call({op,...b},'a','admin')
 const v=manager('view'),{slot,end}=v.slots[0]
 const employee=(op,b={})=>call({op,slot,...b},'b','C01')
 employee('train',{choice:'pause'})
 const expired=employee('prepare',{action:'start'})
 t=end-90
 assert.throws(()=>employee('start',expired))
 employee('start',employee('prepare',{action:'start'}))
 t=end+500
 const l=employee('stop',employee('prepare',{action:'stop'})).logs[0]
 assert.equal(l.stop,end);assert.equal(l.seconds,90);assert.equal(l.fen,60)
 const next=manager('reset',{version:manager('view').version})
 assert.equal(next.base,next.slots[0].begin);assert.equal(next.logs[0].deadline,end)
 assert(next.workers[0].trained);db.close()
 report.boundary={method:'内存 SQLite 注入时钟，班末前 90 秒开始，超时 500 秒下岗，跨期回读',...l,halfFen:pay(1800,1)}
}
function audio(word){
 const ps=path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe')
 return execFileSync(ps,['-NoProfile','-NonInteractive','-File',path.resolve('audio-fixture.ps1')],{input:Buffer.from(word).toString('base64'),windowsHide:true}).toString().trim()
}
async function say(p,word){
 const wave=audio(word)
 const r=await p.evaluate(async wave=>{
  const ctx=new AudioContext()
  try{
   const decoded=await ctx.decodeAudioData(Uint8Array.from(atob(wave),c=>c.charCodeAt(0)).buffer)
   return await recognize(decoded,{})
  }finally{await ctx.close()}
 },wave)
 assert.equal(r.text,word);assert(r.confidence>=.72)
 report.synthetic.push({word,...r})
 await p.evaluate(r=>voiceResult(r),r)
}
async function microphone(p){
 await p.check('#agree')
 await p.evaluate(async wave=>{
  const ctx=new AudioContext();await ctx.resume()
  const clip=await ctx.decodeAudioData(Uint8Array.from(atob(wave),c=>c.charCodeAt(0)).buffer)
  window.ms=clip.duration*1000
  Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:async()=>{
   const dest=ctx.createMediaStreamDestination(),source=ctx.createBufferSource()
   source.buffer=clip;source.connect(dest)
   if(!window.muted)source.start(ctx.currentTime+.22)
   window.track=dest.stream.getTracks()[0];return dest.stream
  }})
 },audio('查班'))
 await p.click('#listen');await see(p,'已收到声音')
 await p.locator('.listening button:enabled').waitFor()
 await shot(p,'07-合成流录音')
 await p.waitForTimeout(await p.evaluate(()=>window.ms))
 await p.locator('.listening button').click()
 await see(p,'收到指令「查班」')
 assert.equal(await p.evaluate(()=>track.readyState),'ended')
 await p.evaluate(()=>window.muted=true)
 await p.click('#listen');await p.locator('.listening button:enabled').click();await see(p,'没有录到声音')
 assert.equal(await p.evaluate(()=>track.readyState),'ended')
 report.microphone='合成查班音频经 MediaRecorder、Web Audio、本机识别；静音回退与轨道释放通过'
}
const password=()=>require('node:crypto').randomBytes(14).toString('hex')
const secret=password(),backup={}
async function credentials(p,account,pin,pass=secret){
 if(!await p.locator('#account').evaluate(e=>e.readOnly))await p.fill('#account',account)
 if(pin)await p.fill('#pin',pin)
 await p.fill('#password',pass)
 if(await p.locator('#repeat').count())await p.fill('#repeat',pass)
 await p.press('#password','Enter')
}
async function invite(p,code){
 await a.locator('[data-w='+code+']').first().click()
 await a.waitForSelector('#address')
 const pin=await a.inputValue('#address')
 await a.click('#entry [data-close]')
 await p.goto(url);await p.click('#mode-register')
 if(code==='C01'){
  await p.fill('#account','C31');await p.click('#enter')
  assert.equal(await p.locator('[aria-invalid=true]').count(),4)
  assert.equal(await p.evaluate(()=>document.activeElement.id),'account')
  await p.fill('#account',code)
  assert.equal(await p.locator('[aria-invalid=true]').count(),3)
  await credentials(p,'C02',pin);await see(p,'授权码不匹配')
  assert.equal(await p.inputValue('#account'),'C02')
  assert.equal(await p.evaluate(()=>document.activeElement.id),'pin')
 }
 await credentials(p,code,pin);await p.waitForSelector('#address')
 backup[code]=await p.inputValue('#address')
 await p.click('#entry [data-close]')
 await p.waitForSelector('#action')
 assert.equal(p.url(),url)
 const newcomer=await page()
 await newcomer.goto(url);await newcomer.waitForSelector('#enter')
 assert((await api(newcomer,'register',{account:code,password:secret,repeat:secret,pin})).error)
 await newcomer.close()
 assert((await api(a,'invite',{code})).error)
 if(code==='C01'){
  await p.click('#logout');await p.waitForSelector('#enter')
  await credentials(p,code,null,password());await see(p,'账号或密码不匹配')
  await credentials(p,code);await p.waitForSelector('#action')
 }
}
async function theme(p,scheme,width){
 await p.setViewportSize({width,height:width<600?844:900})
 await p.emulateMedia({colorScheme:scheme})
 await fit(p)
 const colors=await p.evaluate(()=>[getComputedStyle(document.documentElement).backgroundColor,getComputedStyle(document.querySelector('section')).backgroundColor])
 assert.equal(colors[0],scheme==='dark'?'rgb(16, 27, 26)':'rgb(245, 245, 239)');report.themes.push({scheme,width,colors})
}
async function speechFailures(p){
 await p.click('#listen');await see(p,'请先勾选')
 await p.check('#agree')
 for(const [error,expect] of [['NotAllowedError','已拒绝'],['NotFoundError','未找到麦克风'],['NotReadableError','被占用'],['wait','请求授权超时']]){
  await p.evaluate(error=>Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:async()=>{
   if(error==='wait')return new Promise(()=>{})
   throw new DOMException('unavailable',error)
  }}),error)
  await p.click('#listen')
  if(error==='wait'){
   await see(p,'正在请求麦克风权限')
   await p.locator('#heard').filter({hasText:expect}).waitFor({timeout:16000})
  }else await see(p,expect)
  if(error==='NotFoundError')await shot(p,'语音设备恢复')
 }
 await p.fill('#key','查班');await p.press('#key','Enter')
 assert.equal(await p.evaluate(()=>document.activeElement.id),'schedule')
 assert.equal((await api(p,'mine')).logs.length,0)
 const unsure=await p.evaluate(()=>{try{voiceResult({confidence:.1,text:'上岗'})}catch(e){return e.message}})
 assert(unsure.includes('没有听清'))
 assert.equal(await p.locator('#yes').count(),0)
 report.voiceFailures=['未勾选','拒绝','无设备','占用','授权超时','键入查班','低置信度不执行','无工时']
}
async function test(){
 boundary()
 await start()
 if(process.platform==='win32'){
  const output=execFileSync(process.env.ComSpec,['/d','/c','启动.cmd'],{env:{...process.env,PORT,DB,SAIG_HEADLESS:'1'},timeout:8000,windowsHide:true}).toString()
  assert(output.includes('Already running. Opening '+url))
  report.launch='启动.cmd 在隔离端口识别同一服务，未打开现场窗口'
 }
 browser=await chromium.launch({channel:'msedge',headless:true})
 report.edge=browser.version()
 a=await page();b=await page(390,844);c=await page(1180,890);d=await page(390,844)
 report.themes=[]
 await a.goto(url);await a.waitForSelector('#enter')
 assert.equal((await a.locator('body').innerText()).includes('演示'),false)
 assert((await api(a,'view')).error)
 await theme(a,'light',320);await theme(a,'dark',320);await shot(a,'首次开通-窄屏')
 await credentials(a,'ADMIN','0'.repeat(20));await see(a,'本机授权码无效')
 await credentials(a,'ADMIN',fs.readFileSync(DB+'.recovery','utf8'))
 await a.waitForSelector('#apply')
 await a.click('#logout');await a.waitForSelector('#enter')
 await credentials(a,'ADMIN');await a.waitForSelector('#apply')
 await theme(a,'light',1360)
 assert(await a.isDisabled('#apply'))
 const first=await api(a,'view'),slot=first.slots[0].slot
 report.initial=verify(first);assert.equal(first.plan.length,28)
 await shot(a,'01-排班工作台')
 await a.fill('#from','-1');await a.fill('#to','490');await a.fill('#need','30');await a.fill('#rate','0')
 await a.click('#preview')
 assert.equal(await a.locator('[aria-invalid=true]').count(),4)
 assert.equal(await a.evaluate(()=>document.activeElement.id),'from')
 const serverErrors=await api(a,'preview',{version:first.version,slot,code:'C01',start:-1,end:490,need:30,rate:0})
 assert.equal(Object.keys(serverErrors.fields).length,4)
 await shot(a,'排班多项纠错')
 await a.fill('#from','0');assert.equal(await a.locator('[aria-invalid=true]').count(),3)
 await a.fill('#rate','24')
 const fields={code:'C01',slot,start:0,end:0,rate:2400,need:20,version:first.version}
 assert((await api(a,'update',fields)).error)
 await a.fill('#to','0');await a.fill('#need','20');await a.click('#preview')
 await see(a,'缺口 0 → 13');await shot(a,'02-缺岗试排')
 const before=await api(a,'view');assert.deepEqual(before.plan,first.plan);assert.equal(before.version,first.version)
 const probe=await api(a,'preview',fields)
 assert((await api(a,'update',{...fields,need:19,proof:probe.proof,until:probe.until})).error)
 await a.click('#apply');await see(a,'排班已更新')
 const q=await api(a,'view');report.shortage=verify(q);assert.deepEqual(probe.plan,q.plan);assert.equal(report.shortage.missing,13)
 await a.fill('#to','120');await a.fill('#need','6');await a.click('#preview');await see(a,'缺口 13 → 0');await a.click('#apply');await see(a,'第 3 版')
 const v=await api(a,'view');verify(v)
 fs.writeFileSync(path.join(out,'复原班表.json'),JSON.stringify(v,null,2))
 await a.setViewportSize({width:390,height:844});await fit(a);await a.click('#font');await fit(a);await a.click('#font')
 await a.setViewportSize({width:1360,height:920})
 console.log('排班通过')
 await invite(b,'C01');await invite(c,'C02');await invite(d,'C07')
 assert((await api(a,'mine')).error)
 assert((await api(c,'view')).error);assert((await api(c,'mine',{actor:'C01'})).error)
 assert((await api(c,'invite',{code:'C05'})).error)
 assert((await api(c,'train',{code:'C01',choice:'pause'})).error)
 await theme(a,'dark',1360);await theme(c,'dark',320);await theme(d,'light',390)
 await theme(b,'light',390)
 assert((await api(c,'leave',{slot,code:'C01'})).error)
 assert((await api(c,'prepare',{slot,action:'start'})).error)
 assert((await api(c,'start',{slot:v.slots[1].slot})).error)
 assert(!(await b.innerText('main')).includes('C02'))
 assert((await b.locator('#action').boundingBox()).y<600)
 assert(await b.evaluate(()=>scrollY===0&&document.querySelector('#action').getBoundingClientRect().top>0))
 await shot(b,'03-员工手机首屏',false)
 await c.click('#leaveA');await see(c,'请假已提交');await fit(c)
 await a.waitForSelector('#review1');await a.click('#review1')
 const stale=await api(a,'view')
 await c.click('#leaveA');await see(c,'已撤回')
 assert((await api(a,'approve',{version:stale.version,request:1})).error)
 await a.click('#refresh');await a.locator('#requests').waitFor({state:'detached'})
 await c.click('#leaveA');await a.waitForSelector('#review2');await a.click('#review2');await a.click('#reject2');await see(c,'未批准')
 await c.click('#leaveA');await a.waitForSelector('#review3');await a.click('#review3');await see(a,'C07 → A 班')
 await shot(a,'04-替班审批');await a.click('#approve3')
 await see(c,'已批准');await d.waitForFunction(()=>document.querySelector('h1').textContent.includes('A 班'))
 await c.click('#inbox');await see(c,'本班无需上岗');await shot(c,'05-请假回执',false)
 await c.click('#mark');await c.waitForFunction(()=>document.querySelector('#inbox').textContent==='消息')
 await c.reload();await c.waitForSelector('#action');assert.equal(await c.innerText('#inbox'),'消息')
 const after=await api(a,'view');verify(after)
 assert(!after.plan.some(x=>x.code==='C02'&&[slot,v.slots[1].slot].includes(x.slot)))
 assert(after.plan.some(x=>x.code==='C07'&&x.slot===slot))
 assert((await api(c,'prepare',{slot,action:'start'})).error)
 report.leave={sessions:4,events:after.requests.map(r=>r.status),replacement:'C07',coverage:verify(after),notifications:'排班端自动收到，申请人读回并标已读，替班人自动收到 A 班'}
 console.log('请假、替班、通知通过')
 await theme(b,'light',320)
 await b.fill('#key','打开培训');await b.press('#key','Enter')
 assert.equal(await b.evaluate(()=>document.activeElement.id),'training')
 await theme(b,'dark',320)
 await b.click('#train');await see(b,'培训答案不能为空')
 assert.equal(await b.evaluate(()=>document.activeElement.id),'choice')
 await b.keyboard.press('ArrowDown');await b.keyboard.press('ArrowUp')
 await theme(b,'dark',390)
 await b.click('#font');await fit(b)
 await b.focus('#action');await b.keyboard.press('Enter');assert.equal(await b.evaluate(()=>document.activeElement.id),'choice')
 await b.keyboard.press('ArrowDown');await b.keyboard.press('Tab');await b.keyboard.press('Enter')
 await see(b,'请再读一次')
 await b.keyboard.press('ArrowDown');await b.keyboard.press('Tab');await b.keyboard.press('Enter')
 await see(b,'已培训打卡')
 await b.focus('#action');await b.keyboard.press('Enter');await b.waitForSelector('#yes')
 assert.equal(await b.evaluate(()=>document.activeElement.id),'yes')
 await shot(b,'06-大字二次确认')
 const tree=await b.locator('main').ariaSnapshot()
 assert(tree.includes('button "确认"')&&tree.includes('heading')&&tree.includes('我的班次与计时'))
 fs.writeFileSync(path.join(out,'可访问性树.txt'),tree)
 await b.keyboard.press('Tab');await b.keyboard.press('Enter');await see(b,'已取消')
 assert.equal((await api(b,'mine',{})).logs.length,0)
 assert((await api(b,'start',{slot})).error)
 await b.evaluate(()=>document.documentElement.style.fontSize='32px');await fit(b)
 await b.click('#font')
 await theme(b,'light',1220)
 await speechFailures(b)
 await microphone(b)
 console.log('键盘、语义、录音通过')
 await d.setViewportSize({width:1220,height:920})
 await theme(d,'dark',1220)
 for(const word of ['查班','打开培训','选择第一项','提交培训'])await say(d,word)
 await see(d,'请再读一次')
 for(const word of ['选择第二项','提交培训'])await say(d,word)
 await see(d,'已培训打卡');await shot(d,'08-语音培训')
 for(const word of ['不上岗','上岗','取消'])await say(d,word)
 assert.equal((await api(d,'mine',{})).logs.length,0)
 await d.fill('#key','上岗');await d.press('#key','Enter');await d.waitForSelector('#yes')
 await d.fill('#key','不确认');await d.press('#key','Enter');await d.locator('#yes').waitFor({state:'detached'})
 assert.equal((await api(d,'mine',{})).logs.length,0)
 for(const word of ['上岗','确认'])await say(d,word)
 await see(d,'已计时');await see(a,'在岗')
 await b.click('#action');await b.click('#yes');await see(b,'已计时')
 const rs=await Promise.all([1,2,3].map(()=>api(b,'start',{slot})))
 assert(rs.every(r=>r.logs.length===1))
 assert((await api(b,'leave',{slot})).error)
 assert((await api(b,'stop',{slot})).error)
 await a.reload();await a.waitForSelector('#apply')
 await a.fill('#to','0');await a.click('#preview');await see(a,'调整时段不能排除该班')
 assert(await a.isDisabled('#apply'))
 await a.fill('#to','120');await a.fill('#rate','33');await a.click('#preview');await a.click('#apply');await see(a,'排班已更新')
 await start();await b.reload();await see(b,'已计时')
 await b.context().setOffline(true);await b.click('#refresh');await see(b,'连接中断')
 await b.context().setOffline(false);await b.reload();await see(b,'已计时')
 await b.waitForTimeout(4200);await shot(b,'09-重连计时')
 await b.click('#action');await b.click('#yes');await see(b,'已结束，工时结算')
 await b.click('#ledger summary');await see(b,'分/小时 ×')
 await shot(b,'10-工时复算')
 const l=(await api(b,'stop',{slot})).logs[0]
 assert.equal(l.rate,2400);assert.equal(l.seconds,l.stop-l.start);assert(l.seconds>0)
 assert.equal(l.fen,Math.round(l.seconds*2400/3600))
 for(const word of ['下岗','确认'])await say(d,word)
 await see(d,'已结束，工时结算')
 await a.waitForFunction(()=>document.querySelector('#ledger').innerText.includes('C07')&&!document.querySelector('#ledger').innerText.includes('计时中'))
 sql=new DatabaseSync(DB,{readOnly:true})
 const rows=sql.prepare('select * from logs order by code').all()
 assert.equal(rows.length,2)
 for(const row of rows){
  assert.equal(row.seconds,row.stop-row.start)
  assert.equal(row.fen,Math.round(row.rate*row.seconds/3600))
  assert((await a.innerText('#ledger')).includes(row.seconds+' 秒'))
 }
 assert.equal(sql.prepare("select rate from staff where code='C01'").get().rate,3300)
 assert.deepEqual(sql.prepare("select pass from training where code='C07' order by rowid").all().map(x=>x.pass),[0,1])
 assert.deepEqual(sql.prepare("select pass from training where code='C01' order by rowid").all().map(x=>x.pass),[0,1])
 report.logs=rows
 report.unread=sql.prepare('select recipient,count(*) as total,sum(seen) as read from inbox where recipient in (?,?,?,?) group by recipient').all('C01','C02','C07','admin')
 await api(a,'revoke',{code:'C01'});assert((await api(b,'mine')).error)
 await b.reload();await b.waitForSelector('#enter')
 await b.click('#switchMode');await credentials(b,'C01',backup.C02)
 await see(b,'恢复码与编号不匹配')
 await credentials(b,'C01',backup.C01,password())
 await b.waitForSelector('#address');await b.click('#entry [data-close]')
 assert.equal((await api(b,'mine')).logs[0].fen,l.fen)
 const fallback=await page()
 await fallback.goto(url);await fallback.click('#switchMode')
 await credentials(fallback,'ADMIN',fs.readFileSync(DB+'.recovery','utf8'),password())
 await fallback.waitForSelector('#apply')
 assert.equal((await api(fallback,'view')).logs.length,2)
 assert((await api(a,'view')).error)
 assert.equal(sql.prepare('select count(*) as n from accounts').get().n,4)
 report.accounts='管理员授权文件开通、退出重登、三名员工独立开通、错码与抢注拒绝、撤销会话、本人恢复码找回工时、管理员重设通过'
 report.validation='账号四项、排班四项、服务端字段、首错聚焦、单项清除、键盘重试通过'
 assert.deepEqual(errors,[])
 report.checks=['无试排或篡改预览拒绝','跨浏览器凭据与越权拒绝','锁定已上岗班次','撤回、拒绝、批准和过期版本拒绝','键盘培训错答重试和取消','390 像素、24/32px、可访问性树','合成语音培训与上下岗','未确认拒绝，重复开始/结束幂等','时薪 24 改 33 原记录保持 24','离线、重启、重登、单次恢复码','独立 SQLite 两笔与排班页面复算']
 report.passed=true
 fs.writeFileSync(path.join(out,'验收结果.json'),JSON.stringify(report,null,2))
 console.log('PASS',out)
}
test().catch(async e=>{
 console.error(e.message,e.stack?.split('\n').slice(-4).join('\n'),errors)
 process.exitCode=1
}).finally(async()=>{
 sql?.close();await browser?.close();await stop()
 if(dir.startsWith(path.resolve('tmp')+path.sep+'accept-'))fs.rmSync(dir,{force:true,recursive:true,maxRetries:4})
})
