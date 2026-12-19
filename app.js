let state,pending='',tick
const date=t=>new Date(t*1000).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'})
const hm=t=>date(t).slice(-8,-3),yuan=n=>'¥ '+(n/100).toFixed(2),span=s=>date(s.begin).slice(0,-3)+' – '+hm(s.end)
const fullSpan=s=>span(s)+(date(s.begin).slice(0,5)===date(s.end).slice(0,5)?'':'（次日）')
function summary(slots,plan){
 return slots.map(s=>{
 const num=plan.filter(a=>a.slot===s.slot).length,gap=s.need-num
 return '<button class="capacity '+(gap?'short':'')+'" data-to="'+s.slot[0]+'"><b>'+s.slot[0]+' 班 · '+hm(s.begin)+'</b><span class="progress"><i style="width:'+(s.need?100*num/s.need:0)+'%"></i></span><span>'+num+' / '+s.need+' 人　'+(gap?'缺 '+gap+' 人':s.need?'已排满':'已停排')+'</span></button>'
 }).join('')
}

const jump=id=>{const el=$(id);if(el){el.focus({preventScroll:true});if(id==='main')window.scrollTo(0,0);else el.scrollIntoView({block:'center'})}}
const statusName={pending:'待审批',approved:'已批准',rejected:'未批准',withdrawn:'已撤回',expired:'已过期'}
const activeRequests=v=>v.requests.filter(r=>r.status==='pending')
const missed=r=>r.slots.reduce((n,s)=>n+s.need,0)-r.plan.length
function difference(v,q){
 const delta=(a,b)=>a.filter(i=>!b.some(j=>i.code===j.code&&i.slot===j.slot)).map(x=>x.code+' → '+x.slot[0]+' 班')
 const gains=delta(q.plan,v.plan),losses=delta(v.plan,q.plan)
 const gaps=q.gaps.filter(g=>g.missing)
 return `<h3>试排结果 · 尚未保存</h3><b>缺口 ${missed(v)} → ${missed(q)} 人次</b>
 ${gaps.map(g=>`<p class="warning">${g.slot[0]} 班缺 ${g.missing} 人 · ${g.closed?'班次已结束':`时段可覆盖且未请假 ${g.eligible} 人，其中 ${g.busy} 人已排重叠班。`}</p>`).join('')}
 <p>新增 ${gains.length} 人次　撤下 ${losses.length} 人次</p>
 ${gains.length||losses.length?`<details ${gains.length+losses.length<=5?'open':''}><summary>查看具体变动</summary>新增　${gains.join('，')||'无'}<br>撤下　${losses.join('，')||'无'}</details>`:''}
 <small>已打卡和待审批岗位锁定。请在 2 分钟内确认，修改后需重新试排。</small>`
}
function ledger(logs,now){
 const total=logs.reduce((s,l)=>s+(l.fen||0),0)
 return `<section id="ledger" tabindex="-1" aria-label="工时结算明细"><div class="row between"><h2>工时结算明细</h2><strong>累计已结算　${yuan(total)}</strong></div>
 ${logs.map(l=>`<div class="line"><div class="row between"><b>${l.code} · ${l.slot[0]} 班</b><strong>${l.stop?yuan(l.fen):now>=l.deadline?'已截止 · 待本人下岗':'计时中'}</strong></div>
 <p>${date(l.start)} 至 ${l.stop?date(l.stop):'待确认'}　·　${yuan(l.rate)} / 小时　${l.stop?l.seconds+' 秒':''}</p>
 ${l.stop?`<details><summary>核对这笔工时</summary><p>${l.deadline?'班次截止 '+date(l.deadline)+(l.stop===l.deadline?'，已按截止截断':''):'旧记录未存截止时刻'}<br>上岗时薪 ${l.rate} 分/小时 × ${l.seconds} 秒 ÷ 3600 ≈ ${l.fen} 分。单笔四舍五入到分。</p></details>`:''}</div>`).join('')||'<small>暂无上岗记录。下岗后可逐笔复算。</small>'}</section>`
}
let editing=false,busy=0,stale=false
document.addEventListener('keydown',e=>{if(e.repeat&&e.key==='Enter'&&e.target.matches('button'))e.preventDefault()})
const render=v=>{
 clearInterval(tick);pending='';editing=false;stale=false
 $('logout').hidden=false
 $('sync').hidden=true;state=v
 if(v.profile)worker(v);else admin(v)
 messages(v)
 document.title=(v.profile?v.profile.code+' · 我的班次':'排班工作台')+' | 云上咖啡'
}
function messages(v){
 const count=v.messages.filter(m=>!m.seen).length
 $('inbox').textContent='消息'+(count?' '+count:'')
 $('inbox').hidden=false
 $('mail').innerHTML=v.messages.map(m=>`<div class="line"><small>${date(m.at)}${m.seen?'':' · 未读'}</small>${esc(m.body)}</div>`).join('')||'<p>暂无通知。</p>'
 $('mark').disabled=!count
 $('mark').onclick=async()=>{
  const r=await api('read',{last:v.messages[0].id})
  if(state){messages(r);state.messages=r.messages}
 }
}
function admin(v){
 const {workers,base,slots,plan,logs}=v
 const waiting=activeRequests(v)
 const running=logs.filter(l=>!l.stop)
 main.innerHTML=`<div class="grid"><div class="cover row between">
 <div><small>排班员　 /　 20 位虚拟员工　 /　 北京时间 ${date(v.now)}　 ·　 第 ${v.version} 版</small><h1>远程值班室</h1>
 <div class="row"><button id="toEdit" class="hot">调整排班</button><button class="ghost" id="toIssue">员工授权</button>
 ${v.now>=base+7200?'<button class="ghost" id="guideReset">开新一期</button>':''}</div></div>
 <div class="metrics"><div><b>${plan.length} / ${plan.length+missed(v)}</b>岗位覆盖</div><div><b>${missed(v)}</b>缺岗人次</div><div><b>${running.length}</b>待下岗</div><div><b>${waiting.length}</b>待审批</div></div></div>
 ${waiting.length?`<section id="requests"><h2>待审批请假 · ${waiting.length}</h2>${waiting.map(r=>`<div class="line row between"><b>${r.code} · ${r.slot[0]} 班</b><small>${date(r.at)} 申请</small><button id="review${r.id}">查看替班方案</button></div><div id="reviewBox${r.id}" tabindex="-1" role="status"></div>`).join('')}</section>`:''}
 <div class="capacityRow" role="group" aria-label="选择班次查看人员和缺口">${summary(slots,plan)}</div>
 <div class="split"><section><div class="row between"><h2>班次安排</h2><button id="refresh" class="soft">刷新排班</button></div>
 <small>选择未开通的编号发放一次性授权码。✓ 表示已开通，点击可调整时段。A、B 班不能兼任。</small>
 ${slots.map(s=>{
 const team=plan.filter(p=>p.slot===s.slot),gap=s.need-team.length
 return `<div class="line" id="shift${s.slot[0]}" tabindex="-1"><div class="row between"><h3>${s.slot[0]} 班 · ${fullSpan(s)}</h3><strong>${team.length} / ${s.need} 人</strong></div>
 ${gap?`<p class="warning">缺 ${gap} 人。${s.end<=v.now?'已结束':`<button class="soft" data-adjust="${s.slot}">调整 ${s.slot[0]} 班需求</button>`}</p>`:''}
 <div class="row">${team.map(a=>{
 const log=logs.find(l=>l.code===a.code&&l.slot===s.slot)
 const note=log?(log.stop?'已结':v.now>=s.end?'待结':'在岗'):waiting.some(r=>r.code===a.code&&r.slot===s.slot)?'待审':''
 if(workers.find(w=>w.code===a.code).registered)return `<button class="soft" data-select="${a.code}" aria-label="查看 ${a.code} 的排班设置，账号已开通 ${note}">${a.code}${note?' · '+note:''} ✓</button>`
 return `<button class="soft" data-w="${a.code}" aria-label="发放 ${a.code} 的授权码 ${note}">${a.code}${note?' · '+note:''}</button>`}).join('')}</div></div>`}).join('')}
 </section><section id="edit"><h2>调整排班</h2>
 <label>员工编号<select id="worker">${workers.map(w=>`<option value="${w.code}">${w.code}　${hm(w.begin)} – ${hm(w.end)}　${w.registered?(w.trained?'已培训':'已开通'):'待开通'}</option>`).join('')}</select></label>
 <div class="row" id="accessActions"><button class="soft" id="issue">发放授权码</button><button class="soft" id="revoke">撤销授权与会话</button></div>
 <small>从 ${date(base)} 起算 0–480 分钟，相同表示不可用。</small>
 <div class="pair"><label>开始 / 分钟<input id="from" type="number" min="0" max="480"></label><label>结束 / 分钟<input id="to" type="number" min="0" max="480"></label></div>
 <p id="range" role="status"></p>
 <div class="pair"><label>约定时薪 / 元<input id="rate" type="number" min="0.01" max="1000" step=".01"></label><label>岗位数（0–20）<input id="need" type="number" min="0" max="20"></label></div>
 <label>调整需求的班次<select id="slot">${slots.map(s=>`<option value="${s.slot}">${s.slot[0]} 班　${fullSpan(s)}</option>`).join('')}</select></label>
 <button id="preview">先试排</button> <button id="undo" class="soft">还原修改</button>
 <div id="impact" tabindex="-1" role="status" hidden></div>
 <button id="apply" disabled>确认保存排班</button>

 ${v.now>=base+7200?'<p>首班已结束。先处理请假并完成全部计时。开新一期会替换本期未开始的安排，保留培训与结算。</p><button id="reset" class="soft">开新一期</button>':''}
 </section></div>${ledger(logs,v.now)}
 ${v.requests.length?`<section><h2>本期请假记录</h2>${v.requests.map(r=>`<p>${r.code} · ${r.slot[0]} 班　${statusName[r.status]}　${date(r.handled||r.at)}</p>`).join('')}</section>`:''}</div>`
 bind('toEdit',()=>jump('worker'))
 if($('guideReset'))bind('guideReset',()=>jump('reset'))
 bind('toIssue',()=>jump('worker'))
 for(const r of waiting){
  bind('review'+r.id,async()=>{
   const req={version:v.version,request:r.id},q=await api('review',req)
   const box=$('reviewBox'+r.id)
   editing=true
   box.className='review'
   box.innerHTML=difference(v,q)+`<div class="row"><button id="approve${r.id}">${missed(q)?'已有缺口，仍批准请假':'批准并重排'}</button><button class="soft" id="reject${r.id}">不批准，保留原班</button></div>`
   for(const op of ['approve','reject'])bind(op+r.id,async()=>{
    const result=await api(op,{...req,proof:q.proof,until:q.until})
    render(result);jump('main');info('已处理 '+r.code+' 的请假申请，结果已写入员工消息。')
   })
   jump(box.id)
  })
 }
 let ticket
 const resetPreview=()=>{
  ticket=null;$('apply').disabled=true;$('impact').hidden=true
  const start=+$('from').value,end=+$('to').value
  $('range').textContent=end<start||end>480||start<0?'请核对起止分钟':end===start?'本期不可用':'可用时段　'+fullSpan({begin:base+start*60,end:base+end*60})
 }
 $('worker').onchange=()=>{for(const id of ['from','to','rate'])clearIssue(id);let w=workers.find(w=>w.code===$('worker').value);$('issue').disabled=w.registered;$('issue').textContent=w.registered?'账号已开通':'发放授权码';$('from').value=(w.begin-base)/60;$('to').value=(w.end-base)/60;$('rate').value=w.rate/100;resetPreview()}
 $('slot').onchange=()=>{clearIssue('need');$('need').value=slots.find(s=>s.slot===$('slot').value).need;resetPreview()}
 $('worker').onchange();$('slot').onchange()
 const readValues=()=>{
  const value=id=>$(id).value===''?NaN:Number($(id).value)
  const req={version:v.version,code:$('worker').value,start:value('from'),end:value('to'),rate:/^\d+(?:\.\d{1,2})?$/.test($('rate').value)?Math.round(value('rate')*100):NaN,slot:$('slot').value,need:value('need')}
  const fields=scheduleErrors(req)
  if(Object.keys(fields).length)throw Object.assign(Error('请核对排班设置。'),{fields})
  return req
 }
 $('edit').oninput=e=>{if(['from','to','need','rate'].includes(e.target.id))editing=true;resetPreview()}
 bind('undo',()=>{$('worker').onchange();$('slot').onchange();editing=false;info('已还原修改。')})
 bind('preview',async()=>{
  resetPreview()
  const req=readValues(),q=await api('preview',req)
  if(state!==v||JSON.stringify(req)!==JSON.stringify(readValues()))return
  editing=true;ticket={proof:q.proof,until:q.until}
  $('impact').hidden=false;$('impact').innerHTML=difference(v,q)
  $('apply').disabled=false;$('apply').textContent=missed(q)?'确认缺口并保存':'确认保存排班';jump('impact')
 })
 document.querySelectorAll('[data-to]').forEach(el=>el.onclick=()=>jump('shift'+el.dataset.to))
 document.querySelectorAll('[data-adjust]').forEach(el=>el.onclick=()=>{
  $('slot').value=el.dataset.adjust;$('slot').onchange();jump('need');$('need').select()
 })
 bind('apply',async()=>{
  if(!ticket)throw Error('请先试排。')
  const q=await api('update',{...readValues(),...ticket})
  render(q);jump('main');info('排班已更新，已通知有变动的员工。')
 })
 bind('issue',()=>invite($('worker').value));bind('refresh',load)
 bind('revoke',async()=>{
  const code=$('worker').value
  if(confirm('撤销 '+code+' 的未用授权码并退出其全部会话？原账号、密码与工时不变。')){
   await api('revoke',{code});info(code+' 已退出登录，未用授权码已撤销。')
  }
 })
 if($('reset'))bind('reset',async()=>{if(confirm('恢复默认班次与可用时段，保留历史打卡。确定开新一期吗？')){render(await api('reset',{version:v.version}));jump('main')}})
 document.querySelectorAll('[data-select]').forEach(el=>el.onclick=()=>{$('worker').value=el.dataset.select;$('worker').onchange();jump('worker')})
 document.querySelectorAll('[data-w]').forEach(el=>el.onclick=()=>invite(el.dataset.w).catch(problem))
}

function worker(v){
 const {profile:w,slots,logs,now,requests}=v
 const active=logs.find(l=>!l.stop),available=slots.find(s=>s.begin<=now&&s.end>now&&!logs.some(l=>l.slot===s.slot))
 const next=active?slots.find(s=>s.slot===active.slot):available||slots.find(s=>s.begin>now)
 const waiting=s=>activeRequests(v).find(r=>r.slot===s?.slot)
 const held=waiting(available)
 const step=active?(now>=next.end?'已到截止时间':'正在值班'):held?'请假待审批':available?'当前班次':next?'下一班':'本期暂无待上班次'
 const agree=$('agree')?.checked||false
 const button=active?'结束计时':held?'查看请假进度':!w.trained?'先做培训题':available?'上岗计时':'刷新班次'
 const hint=active?'下岗需再次确认，断线重连后可继续。':held?'审批前暂停上岗。需上岗时可先撤回申请。':!w.trained?'首次上岗前，请阅读设备失联课程并答题。':available?'培训已通过，确认后才开始计时。':next?'班次开放后可上岗。':'有新安排时会在这里通知你。'
 main.innerHTML=`<div class="grid"><div class="cover" id="shifts" tabindex="-1" role="region" aria-label="我的班次与计时">
 <div class="row between"><small>${w.code} · 我的班次　<span class="unit">北京时间</span></small><span class="tag">${w.trained?'培训已通过':'待培训'}</span></div>
 <h1>${step}${next?' · '+next.slot[0]+' 班':''}</h1>
 <p class="nextStep">${next?fullSpan(next):'请查看下方班表'}　<span class="unit">${active?'上岗时薪':'约定时薪'} ${yuan(active?.rate??w.rate)}</span></p>
 <div id="count" role="timer" aria-live="off"></div><p id="cutoff" role="status"></p>
 <p>${hint}</p>
 <div class="row"><button id="action" class="hot">${button}</button><button id="toVoice" class="ghost">语音指令</button>
 <button id="toPlan" class="ghost">班表与请假</button></div>
 <div id="confirm" role="region" aria-label="计时确认" hidden></div></div>
 <div class="split">
 <div class="grid">
 <section id="training" tabindex="-1" aria-labelledby="lesson"><div class="row between"><h2 id="lesson">培训 · 设备失联怎么办？</h2></div>
 <p>画面停顿或连接中断，请先暂停操作，立即向值班负责人报告。确认设备安全后再恢复。不要连续重复发送指令。</p>
 ${w.trained?`<p class="success">已培训打卡 · ${date(w.trained)}</p>`:`<label>画面卡顿时首先做什么？<select id="choice"><option value="">请选择</option><option value="repeat">第一项 · 反复发送指令</option><option value="pause">第二项 · 暂停并报告负责人</option></select></label>
 <button id="train">提交培训</button><p role="status" id="answer"></p>`}</section>
 <section id="schedule" tabindex="-1" aria-labelledby="scheduleTitle"><div class="row between"><h2 id="scheduleTitle">班表与请假</h2><button class="soft" id="refresh">刷新</button></div>
 <small>可用时段 ${fullSpan(w)}　·　约定时薪 ${yuan(w.rate)}</small>
 ${slots.map(s=>{
 const l=logs.find(l=>l.slot===s.slot),r=waiting(s)
 return `<div class="line row between"><div><b>${s.slot[0]} 班　${fullSpan(s)}</b><small>${l?.stop?'已完成':l?'待下岗':s.end<=now?'已结束':r?'请假待审批':now>=s.begin?(w.trained?'可上岗':'培训通过后可上岗'):'未开始'}</small></div>
 ${!l&&s.end>now?`<button class="soft" id="leave${s.slot[0]}">${r?'撤回':'申请'}${s.slot[0]}班请假</button>`:''}</div>`
 }).join('')||'<p>本期未分配班次。</p>'}
 ${requests.length?'<h3>我的请假记录</h3>':''}
 ${requests.slice(0,6).map(r=>`<p>${r.slot[0]} 班 · ${statusName[r.status]}　${date(r.handled||r.at)}</p>`).join('')}</section>
 </div><section id="voicePanel" aria-labelledby="voiceTitle"><h2 id="voiceTitle">语音与键盘</h2>
 <p>每次说一条指令，最多 4 秒。仅发送至本机 Windows 中文引擎，不存档。</p>
 <label><input id="agree" type="checkbox"> 同意本页使用本机麦克风</label>
 <button id="listen" aria-describedby="heard">开始语音</button><p role="status" id="heard" tabindex="-1" aria-atomic="true">先试试说“查班”。</p>
 <div class="commands"><p>查班　打开培训</p><p><span class="unit">选择第一项</span>　<span class="unit">选择第二项</span>　<span class="unit">提交培训</span></p><p>上岗　下岗　确认　取消</p></div>
 <label>也可键入相同指令<input id="key" maxlength="12"></label><button class="soft" id="cmd">执行指令</button>
 <button id="toTraining" class="soft">查看培训</button></section></div>${ledger(logs,now)}
 <div class="row between"><small>数据时间 ${date(now)} · ${'仅显示 '+w.code+' 的记录'}</small></div></div>`
 $('agree').checked=agree
 bind('toVoice',()=>jump($('agree').checked?'listen':'agree'))
 bind('toPlan',()=>jump('schedule'))
 bind('toTraining',()=>jump($('choice')?'choice':'training'))
 if(active){
  const stamp=performance.now(),end=next.end
  const count=()=>{
   const at=now+Math.floor((performance.now()-stamp)/1000)
   const seconds=Math.max(0,Math.min(end,at)-active.start)
   $('count').textContent='已计时 '+seconds+' 秒 · 预计 '+yuan(Math.floor((active.rate*seconds+1800)/3600))
   const note=at>=end?'已达本班上限，计时已停止增长。请确认下岗。':'最多计至 '+date(end)
   if($('cutoff').textContent!==note)$('cutoff').textContent=note
  }
  count();tick=setInterval(count,1000)
 }
 for(const s of slots){
  const id='leave'+s.slot[0],r=waiting(s)
  if($(id))bind(id,async()=>{
   if(!r&&!confirm('申请 '+s.slot[0]+' 班请假？审批前暂停上岗，可随时撤回。'))return
   render(await api(r?'withdraw':'leave',{slot:s.slot,request:r?.id}))
   jump('schedule');info(r?'已撤回，可按原班次上岗。':'请假已提交，等待排班员处理。')
  })
 }
 function cancel(){
  pending='';$('confirm').hidden=true;$('confirm').replaceChildren()
  $('heard').textContent='已取消，没有更改计时。';jump('action');info('已取消。')
 }
 async function ask(action){
  if(action==='start'&&(!w.trained||!available||active||held))throw Error(!w.trained?'请先完成培训打卡。':held?'请先撤回请假或等待审批。':'暂无可开始的班次，请刷新或联系排班员。')
  if(action==='stop'&&!active)throw Error('没有进行中的计时。')
  const slot=(action==='start'?available:active).slot
  const ticket=await api('prepare',{slot,action})
  if(state!==v)return
  pending=action
  const prompt=(action==='start'?'确认开始上岗计时':'确认下岗并结算')+'？'+w.code+' · '+slot[0]+' 班，时薪 '+yuan(ticket.rate)+'，截止 '+date(ticket.deadline)+'。'
  $('heard').textContent=prompt+' 请再说“确认”或“取消”。'
  $('confirm').hidden=false
  $('confirm').innerHTML=`<p id="prompt">${prompt}</p><div class="row"><button id="yes" aria-describedby="prompt">确认</button><button class="soft" id="no">取消</button><button class="soft" id="again">用语音确认</button></div>`
  bind('yes',async()=>{
   if(pending!==action)return
   const fixed=['no','listen','cmd','refresh','train','action','again','logout'].map($).filter(Boolean)
   fixed.forEach(el=>el.disabled=true)
   let r
   try{r=await api(action,{...ticket})}finally{fixed.forEach(el=>el.disabled=false)}
   if(state!==v)return
   render(r);jump(action==='start'?'shifts':'ledger')
   info(action==='start'?'上岗计时已开始。':'已结束，工时结算明细已更新。')
  })
  bind('again',()=>{$('listen').scrollIntoView({block:'center'});$('listen').click()})
  bind('no',cancel);jump('yes')
 }
 bind('action',async()=>{
  if(active)return ask('stop')
  if(held)return jump('schedule')
  if(!w.trained)return jump('choice')
  if(!available){await load();info('已刷新本人班次。');jump('shifts');return}
  return ask('start')
 });bind('refresh',load)
 if(!w.trained){
  $('choice').onchange=()=>{editing=true;$('answer').textContent='';clearIssue('choice')}
  bind('train',async()=>{
   if(!$('choice').value)return fieldIssues({choice:'培训答案不能为空，请选择第一项或第二项。'})
   const r=await api('train',{choice:$('choice').value})
   if(!r.passed)return fieldIssues({choice:'请再读一次课程，失联时应先暂停。请修改答案后重新提交。'})
   render(r);jump('action');info('培训已通过，请核对班次后再上岗。')
  })
 }
 async function handle(t){
  const q=t.replace(/[。！？\s]/g,'')
  $('heard').className='';$('heard').textContent='收到指令「'+t+'」'
  if(pending&&!['确认','取消'].includes(q))cancel()
  if(q==='查班'){jump('schedule');info(slots.map(s=>s.slot[0]+'班 '+fullSpan(s)).join('，')||'暂无班次')}
  else if(q==='打开培训'||q==='培训')jump('training')
  else if(['选择第一项','选择第二项'].includes(q)&&$('choice')){
   clearIssue('choice')
   $('choice').value=q==='选择第一项'?'repeat':'pause';editing=true
   $('answer').textContent='已选'+$('choice').selectedOptions[0].textContent+'，请说“提交培训”或点击提交。';jump('choice')
  }
  else if(q==='提交培训'&&$('train'))$('train').click()
  else if(q==='上岗'||q==='下岗')await ask(q==='上岗'?'start':'stop')
  else if(pending&&['确认','取消'].includes(q))$(q==='确认'?'yes':'no').click()
  else info('未执行，请使用列出的单一指令。')
 }
 window.voiceResult=r=>{
  if(state!==v)return
  if(!Number.isFinite(r.confidence)||r.confidence<.72){if(pending)cancel();throw Error('没有听清，请靠近麦克风，一次只说一条指令。')}
  return handle(r.text)
 }
 bind('cmd',()=>{const word=$('key').value;$('key').value='';return handle(word)})
 $('key').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing&&!e.repeat){e.preventDefault();$('cmd').click()}}
 bind('listen',async()=>{
  $('heard').className=''
  if(!$('agree').checked){$('heard').textContent='请先勾选麦克风授权，也可键入指令或使用按钮。';jump('agree');return}
  $('heard').scrollIntoView({block:'center'})
  const intent=pending
  try{
   const r=await localVoice($('heard'),4,{})
   if(state!==v||pending!==intent)return
   await window.voiceResult(r)
  }catch(e){
   if(state!==v)return
   if(e.expired)return blocked(e)
   if(pending)cancel()
   $('heard').textContent=e.message+(/拒绝/.test(e.message)?'请点地址栏网站设置允许麦克风。':'')+'请点“开始语音”重试，或键入指令、直接使用按钮。'
   $('heard').className='error';jump('heard')
  }
 })
}

const font=()=>{
 const large=localStorage.getItem('large')==='1'
 $('font').setAttribute('aria-pressed',large);document.documentElement.style.fontSize=large?'24px':'16px'
 $('font').textContent=large?'标准字号':'大字模式'
}
$('font').onclick=()=>{localStorage.setItem('large',localStorage.getItem('large')==='1'?'0':'1');font()};font()
$('inbox').onclick=()=>$('mailbox').showModal()
for(const button of document.querySelectorAll('[data-close]'))button.onclick=()=>button.closest('dialog').close()
$('entry').onclose=()=>$('access').replaceChildren()
async function fetchState(){return api(actor==='admin'?'view':'mine')}
async function load(){
 const session=actor,data=await fetchState()
 if(session===actor)render(data)
}
bind('logout',async()=>{
 await api('logout');actor='';location.reload()
})
function blocked(e){
 clearInterval(tick);state=null;pending='';actor=''
 for(const d of document.querySelectorAll('dialog'))d.close()
 info();$('mail').replaceChildren();$('inbox').hidden=true;$('sync').hidden=true;$('logout').hidden=true
 main.innerHTML='<section><h1>请重新进入工作台</h1><p>'+esc(e.message)+'</p><button id="retry">重新打开</button></section>'
 bind('retry',()=>location.reload());jump('retry')
}
const signature=v=>JSON.stringify([v.profile||v.version,v.workers,v.plan,v.slots,v.logs,v.messages,v.requests,v.slots.map(s=>v.now>=s.end?2:v.now>=s.begin?1:0)])
let polling=false
function warn(text){
 $('sync').hidden=false
 if($('syncNote').textContent!==text)$('syncNote').textContent=text
}
bind('reload',load)
async function poll(){
 if(!state||polling||busy)return
 polling=true
 const v=state
 try{
  const fresh=await fetchState()
  if(state!==v||busy)return
  if(signature(fresh)===signature(v)){
   if(!stale)$('sync').hidden=true
   return
  }
  const focus=document.activeElement
  if(editing||pending||$('key')?.value||document.querySelector('dialog[open],details[open]')||focus.matches('input,select')){
   stale=true
   warn('有新动态 · '+(fresh.messages[0]?.body||'班表发生变化')+' 刷新会放弃未保存的修改。')
   messages(fresh);return
  }
  const id=focus.id
  render(fresh);if(id)$(id)?.focus({preventScroll:true})
  info(fresh.messages[0]?.id!==v.messages[0]?.id?fresh.messages[0]?.body:'已同步最新班次和进度。')
 }catch(e){
  if(state!==v)return
  if(e.expired)blocked(e)
  else warn('连接中断，正在自动重试。工时以服务器为准。')
 }finally{polling=false}
}
setInterval(poll,3000)
window.addEventListener('online',poll)
document.addEventListener('visibilitychange',()=>{if(!document.hidden)poll()})
boot()
