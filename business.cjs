'use strict'
const pay=(rate,seconds)=>Math.floor((rate*seconds+1800)/3600)
const overlap=(a,b)=>a.begin<b.end&&b.begin<a.end
// Each block contains overlapping posts. Across blocks posts never overlap.
// Match each block by augmenting paths, preferring the least assigned worker.
function match(workers,shifts,pinned=[],previousPlan=[],excluded=new Set()){
 const assignments=[...pinned],hours=new Map(workers.map(w=>[w.code,0]))
 for(let x of pinned){
  const s=shifts.find(t=>t.slot===x.slot);hours.set(x.code,hours.get(x.code)+s.end-s.begin)
 }
 for(const block of new Set(shifts.map(s=>s.block))){
  const slots=shifts.filter(s=>s.block===block),assigned=new Map()
  let pool=workers.filter(w=>!excluded.has(w.code+":"+block)&&!pinned.some(p=>p.code===w.code&&slots.some(s=>p.slot===s.slot)))
   .sort((a,b)=>hours.get(a.code)-hours.get(b.code)||a.code.localeCompare(b.code))
  // Keep existing assignments when possible. An augmenting path may still move
  // an unpinned employee if that fills an otherwise vacant post.
  const remaining=s=>s.need-pinned.filter(a=>a.slot===s.slot).length-[...assigned.values()].filter(x=>x===s).length
  for(const a of previousPlan){
   const s=slots.find(x=>x.slot===a.slot),w=pool.find(x=>x.code===a.code)
   if(s&&w&&w.begin<=s.begin&&s.end<=w.end&&remaining(s)>0)assigned.set(a.code,s)
  }
  function fill(s,seen){
   let options=pool.filter(w=>w.begin<=s.begin&&s.end<=w.end&&!seen.has(w.code))
   options.sort((a,b)=>Number(assigned.has(a.code))-Number(assigned.has(b.code)))
   for(let w of options){
    if(seen.has(w.code))continue
    seen.add(w.code)
    let previous=assigned.get(w.code)
    if(!previous||fill(previous,seen)){assigned.set(w.code,s);return true}
   }
   return false
  }
  for(let s of slots){
   let todo=remaining(s)
   for(let i=0;i<todo;i++)if(!fill(s,new Set()))break
  }
  for(let [code,s] of assigned){assignments.push({slot:s.slot,code});hours.set(code,hours.get(code)+s.end-s.begin)}
 }
 return assignments
}
module.exports=({db,one,all,run,check,id,clock=()=>Math.floor(Date.now()/1000)})=>{
 db.exec(`create table if not exists staff(code text primary key,begin integer,end integer,rate integer,trained integer);
 create table if not exists shifts(slot text primary key,block integer,begin integer,end integer,need integer);
 create table if not exists plan(code text,slot text,primary key(code,slot));
 create table if not exists logs(code text,slot text,start integer,stop integer,rate integer,seconds integer,fen integer,primary key(code,slot));
 create unique index if not exists single_running on logs(code) where stop is null;
 create table if not exists roles(token text primary key,code text,issued integer);
 create table if not exists control(base integer,version integer,manager text);
 create table if not exists training(code text,at integer,pass integer);
 create table if not exists absences(
  id integer primary key,code text not null,slot text not null,status text not null,at integer,handled integer);
 create unique index if not exists pending_leave on absences(code,slot) where status='pending';
 create table if not exists inbox(id integer primary key,recipient text not null,at integer,body text,seen integer default 0);
 create index if not exists recipient_idx on inbox(recipient,id);
 create table if not exists browsers(token text primary key,owner text);
 create table if not exists deadlines(slot text primary key,deadline integer);
 insert or ignore into deadlines select slot,end from shifts;
 `)
 const cfg=()=>one('select * from control')
 const employees=()=>all('select * from staff order by code')
 const shifts=()=>all('select * from shifts order by begin')
 const planNow=()=>all('select * from plan order by rowid')
 const employee=c=>one('select * from staff where code=?',c)
 const history='select l.*,d.deadline from logs l left join deadlines d using(slot)'
 const inbox=who=>all('select id,at,body,seen from inbox where recipient=? order by id desc limit 30',who)
 const notify=(who,t,body)=>run('insert into inbox(recipient,at,body) values(?,?,?)',who,t,body)
 const mark=(who,last)=>run('update inbox set seen=1 where recipient=? and id<=?',who,last)
 const bump=()=>run('update control set version=version+1')
 const absences=()=>all('select a.*,s.block from absences a join shifts s using(slot) order by a.id desc')
 const epoch=()=>cfg().version
 function calculate(staff,slots,t,approve,keep=true){
  const old=planNow(),requests=absences()
  const fixed=old.filter(a=>slots.find(s=>s.slot===a.slot).end<=t||
   one('select 1 from logs where code=? and slot=?',a.code,a.slot)||
   requests.some(r=>r.id!==approve&&r.status==='pending'&&r.code===a.code&&r.slot===a.slot))
  for(const s of slots){
   const n=fixed.filter(a=>a.slot===s.slot).length
   check(n<=s.need,s.slot[0]+' 班有 '+n+' 个锁定岗位，需求不能再减少。')
   for(const a of fixed.filter(a=>a.slot===s.slot)){
    const w=staff.find(w=>w.code===a.code)
    check(w.begin<=s.begin&&s.end<=w.end,a.code+' 的 '+s.slot[0]+' 班已打卡、已结束或有待审请假，调整时段不能排除该班。')
   }
  }
  const blocked=requests.filter(r=>r.id===approve||r.status==='approved').map(r=>r.code+':'+r.block)
  const plan=match(staff,slots.map(s=>s.end<=t?{...s,need:fixed.filter(a=>a.slot===s.slot).length}:s),fixed,keep?old:[],new Set(blocked))
  const gaps=slots.map(s=>{
   const eligible=staff.filter(w=>w.begin<=s.begin&&w.end>=s.end&&!blocked.includes(w.code+':'+s.block))
   const busy=eligible.filter(w=>plan.some(a=>a.code===w.code&&a.slot!==s.slot&&overlap(s,slots.find(x=>x.slot===a.slot))))
   return {slot:s.slot,missing:s.need-plan.filter(a=>a.slot===s.slot).length,eligible:eligible.length,busy:busy.length,closed:s.end<=t}
  })
  return {plan,slots,workers:staff,gaps}
 }
 function replan(plan,t){
  const old=planNow()
  run('delete from plan')
  for(let x of plan)run('insert into plan values(?,?)',x.code,x.slot)
  bump()
  for(const w of employees()){
   const list=rows=>rows.filter(a=>a.code===w.code).map(a=>a.slot).sort()
   const prev=list(old),next=list(plan)
   if(JSON.stringify(prev)!==JSON.stringify(next))notify(w.code,t,'班表已更新 · '+(next.map(a=>a[0]+' 班').join('、')||'本期暂无班次')+'。请查看最新安排。')
  }
 }

 function init(t){
  const base=Math.floor(t/60)*60-120
  run('update control set base=?',base)
  run('delete from shifts')
  let defs=[[0,120,6,0],[30,120,4,0],[120,240,7,1],[240,360,6,2],[360,480,5,3]]
  for(let [i,[start,end,count,block]] of defs.entries())
   run('insert into shifts values(?,?,?,?,?)',String.fromCharCode(65+i)+'-'+base,block,base+60*start,base+60*end,count)
  for(let i=0;i<20;i++){
   let code='C'+String(i+1).padStart(2,'0')
   run('insert into staff values(?,?,?,?,null) on conflict(code) do update set begin=excluded.begin,end=excluded.end',code,base+(i<8?0:i<12?1800:i<16?7200:14400),base+60*(i<5?120:i<10?240:i<15?360:480),2400+i%4*100)
  }
  run('insert or ignore into deadlines select slot,end from shifts')
  replan(match(employees(),shifts()),t)
 }

 // A review is valid only for the same principal and the exact computed payload.
 // Restarting the service invalidates outstanding confirmations, never the time log.
 const secret=id()
 const sign=values=>require('node:crypto').createHmac('sha256',secret).update(JSON.stringify(values)).digest('hex')
 return (b,user,principal)=>{
  const t=clock()
  const staffCode=principal==='admin'?null:principal
  check(principal==='admin'||(staffCode&&employee(staffCode)),'请先登录本人账号。')
  if(!cfg()){
   check(principal==='admin'&&b.op==='view','请排班员先登录并建立本期排班。')
   run('insert into control values(0,0,?)',id());init(t)
  }
  const {base}=cfg()
  for(const r of all("select a.* from absences a join shifts s using(slot) where a.status='pending' and s.end<=?",t)){
   run("update absences set status='expired',handled=? where id=?",t,r.id)
   notify(r.code,t,r.slot[0]+' 班已结束，请假申请已过期。')
   notify('admin',t,r.code+' 的 '+r.slot[0]+' 班请假已过期。');bump()
  }
  function review(values){
   const until=b.until??t+120
   const proof=sign([user,staffCode?null:epoch(),until,...values])
   if(['preview','review','prepare'].includes(b.op))return {until:t+120,proof:sign([user,staffCode?null:epoch(),t+120,...values])}
   check(Number.isSafeInteger(until)&&until>=t&&proof===b.proof,'请重新试排或再次发起计时确认，原确认已失效。')
  }
  if(staffCode){
   const code=staffCode
   check(!b.code||b.code===code,'只能操作本人。')
   const mine=()=>({now:t,version:epoch(),profile:employee(code),
    slots:all('select s.* from shifts s join plan p using(slot) where p.code=? order by begin',code),
    logs:all(history+' where code=? order by start desc',code),messages:inbox(code),
    requests:all("select * from absences where code=? order by (status='pending') desc,id desc limit 30",code)})
   if(b.op==='mine')return mine()
   if(b.op==='read'){mark(code,b.last);return mine()}
   if(b.op==='train'){
    check(['pause','repeat'].includes(b.choice),'请先选择一项答案。')
    const ok=b.choice==='pause'
    run('insert into training values(?,?,?)',code,t,+ok)
    if(ok&&!employee(code).trained){
     run('update staff set trained=? where code=?',t,code)
     notify('admin',t,code+' 已通过设备失联培训。')
    }
    return {...mine(),passed:ok}
   }
   const s=mine().slots.find(s=>s.slot===b.slot)
   check(s,'只能操作本人当前获分配的班次，请刷新。')
   const log=one('select * from logs where code=? and slot=?',code,s.slot)
   const leave=one("select * from absences where code=? and slot=? and status='pending'",code,s.slot)
   const name=code+' · '+s.slot[0]+' 班'
   if(b.op==='leave'||b.op==='withdraw'){
    check(!log&&s.end>t,'已打卡或已结束，不能申请请假。')
    if(b.op==='leave'){
     check(!leave,'已有待处理的请假申请。')
     run("insert into absences(code,slot,status,at) values(?,?,'pending',?)",code,s.slot,t)
     notify('admin',t,name+' 申请请假，请查看替班安排。')
    }else{
     check(leave&&leave.id===b.request,'申请状态已变化，请刷新。')
     run("update absences set status='withdrawn',handled=? where id=?",t,leave.id)
     notify('admin',t,name+' 已撤回请假。')
    }
    bump();return mine()
   }
   const op=b.op==='prepare'?b.action:b.op
   check(['start','stop'].includes(op),'操作无效。')
   if(b.op==='start'&&log&&!log.stop||b.op==='stop'&&log?.stop)return mine()
   const w=employee(code)
   if(op==='start'){
    check(!log,'该班已完成，不能再次计时。')
    check(!leave,'请假待处理，请先撤回申请或等候排班员答复。')
    check(w.trained,'请先完成培训打卡。')
    check(t>=s.begin&&t<s.end&&t>=w.begin&&t<w.end,'当前未到上岗时间或班次已结束。')
    check(!one('select * from logs where code=? and stop is null',code),'请先结束之前的计时。')
   }else check(log&&!log.stop,'没有进行中的计时，请刷新。')
   const rate=log?.rate??w.rate
   const ticket=review([staffCode,op,s.slot,rate,log?.start])
   if(b.op==='prepare')return {...ticket,rate,deadline:s.end,slot:s.slot}
   if(op==='start'){
    run('insert into logs(code,slot,start,rate) values(?,?,?,?)',code,s.slot,t,w.rate)
    notify('admin',t,name+' 已上岗。')
    bump()
   }else{
    const stop=Math.min(s.end,t);check(stop>=log.start,'服务器时间异常，请核对时钟。')
    const seconds=stop-log.start
    run('update logs set stop=?,seconds=?,fen=? where code=? and slot=?',stop,seconds,pay(log.rate,seconds),code,s.slot)
    notify('admin',t,name+' 已下岗 · '+seconds+' 秒，工时结算 '+pay(log.rate,seconds)+' 分。')
   }
   return mine()
  }
  check(principal==='admin','仅限排班员。')
  const view=()=>({now:t,base:cfg().base,version:epoch(),workers:employees().map(w=>({...w,registered:!!one('select 1 from accounts where code=?',w.code)})),slots:shifts(),plan:planNow(),
    logs:all(history+' order by start desc'),messages:inbox('admin'),requests:absences()})
  if(b.op==='view')return view()
  if(b.op==='read'){mark('admin',b.last);return view()}
  check(epoch()===b.version,'排班已更新，请刷新重试。')
  if(b.op==='reset'){
   check(!one('select * from logs where stop is null'),'请先完成进行中的计时。')
   check(!absences().some(a=>a.status==='pending'),'请先处理待审请假。')
   check(t>=base+120*60,'当前首班仍开放，请结束后再开新一期。')
   init(t);return view()
  }
  if(['review','approve','reject'].includes(b.op)){
   const r=absences().find(x=>x.id===b.request&&x.status==='pending')
   check(r,'申请已撤回或处理，请刷新。')
   if(b.op!=='reject'){
    const q=calculate(employees(),shifts(),t,r.id)
    const ticket=review(['leave',r.id,q])
    if(b.op==='review')return {...q,...ticket}
    replan(q.plan,t)
   }else bump()
   const approved=b.op==='approve'
   run('update absences set status=?,handled=? where id=?',approved?'approved':'rejected',t,r.id)
   notify(r.code,t,r.slot[0]+' 班请假'+(approved?'已批准，本班无需上岗。':'未批准，原班次保留。请核对上岗时间。'))
   return view()
  }
  check(['preview','update'].includes(b.op),'操作无效')
  const w=employee(b.code),s=one('select * from shifts where slot=?',b.slot)
  check(w&&s,'编号或班次无效')
  const fields=require('./validation.js').scheduleErrors(b)
  if(t>=s.end&&b.need!==s.need)fields.need='该班已结束，请保留原需求 '+s.need+' 人。'
  for(const x of shifts()){
   const fixed=planNow().filter(a=>a.slot===x.slot&&(x.end<=t||one('select 1 from logs where code=? and slot=?',a.code,a.slot)||one("select 1 from absences where code=? and slot=? and status='pending'",a.code,a.slot)))
   if(s.slot===x.slot&&fixed.length>b.need&&!fields.need)fields.need=x.slot[0]+' 班已锁定 '+fixed.length+' 人，岗位数不能再减少。'
   if(fixed.some(a=>a.code===w.code)){
    const lo=(x.begin-base)/60,hi=(x.end-base)/60
    if(b.start>lo&&!fields.from)fields.from='调整时段不能排除该班。'+x.slot[0]+' 班已锁定，开始分钟最多为 '+lo+'。'
    if(b.end<hi&&!fields.to)fields.to='调整时段不能排除该班。'+x.slot[0]+' 班已锁定，结束分钟至少为 '+hi+'。'
   }
  }
  if(Object.keys(fields).length)throw Object.assign(new Error('请检查排班字段。'),{fields})
  const begin=base+b.start*60,end=base+b.end*60
  const roster=employees().map(x=>x.code===w.code?{...x,begin,end,rate:b.rate}:x)
  const proposed=shifts().map(x=>x.slot===s.slot?{...x,need:b.need}:x)
  const q=calculate(roster,proposed,t,null,w.begin===begin&&w.end===end&&b.need===s.need)
  const ticket=review(['edit',b.code,b.slot,q])
  if(b.op==='preview')return {...q,...ticket}
  run('update staff set begin=?,end=?,rate=? where code=?',begin,end,b.rate,w.code)
  run('update shifts set need=? where slot=?',b.need,s.slot)
  if(w.rate!==b.rate||begin!==w.begin||end!==w.end)notify(w.code,t,'可用时间或约定时薪已更新。已上岗的记录沿用原时薪。')
  replan(q.plan,t);return view()
 }
}
module.exports.match=match;module.exports.pay=pay
