'use strict'
const crypto=require('node:crypto')
const digest=value=>crypto.createHash('sha256').update(value).digest('hex')
const derive=(password,salt)=>crypto.scryptSync(password,salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024})
const {credentials}=require('./validation.js')
function invalid(fields){
 if(Object.keys(fields).length)throw Object.assign(new Error(Object.values(fields).join(' ')),{fields})
}
module.exports=({db,one,run,id,check,recover,clock=()=>Math.floor(Date.now()/1000)})=>{
 db.exec(`create table if not exists accounts(code text primary key,salt text not null,hash blob not null,backup text);
 create table if not exists invitations(code text primary key,hash text not null,until integer not null);
 create table if not exists sessions(hash text primary key,code text not null references accounts(code),until integer not null);
 pragma user_version=3;`)
 const account=c=>one('select * from accounts where code=?',c)
 const failures=new Map()
 function dropLegacy(code){
  run('delete from browsers where token in (select token from roles where code=?)',code)
  run('delete from roles where code=?',code)
  run('delete from invitations where code=?',code)
 }
 return (b,sid,legacy,setCookie)=>{
  const t=clock(),key=digest(sid),session=one('select code from sessions where hash=? and until>?',key,t)
  const code=session?.code
  if(b.op==='status')return {configured:!!account('admin'),code:code||null}
  if(b.op==='logout'){
   run('delete from sessions where hash=?',key);setCookie('');return {ok:true}
  }
  if(['login','register','setup','restore'].includes(b.op)){
   check(!session,'本浏览器已有登录身份，请先退出或使用独立浏览器。')
   const who=typeof b.account==='string'?b.account.trim().toUpperCase():''
   const name=who==='ADMIN'?'admin':who
   const pass=typeof b.password==='string'?b.password:''
   const pin=typeof b.pin==='string'?b.pin.trim().toLowerCase():''
   const errors=credentials(b.op,who,pass,pin,b.repeat)
   invalid(errors)
   const a=account(name)
   const attempts=(failures.get(name)||[]).filter(x=>x>t-60)
   check(attempts.length<8,'请求过于频繁，请等待一分钟再试。')
   failures.set(name,[...attempts,t])
   let backup
   if(b.op==='login'){
    const actual=derive(pass,a?.salt||id())
    if(!a||!crypto.timingSafeEqual(actual,a.hash))invalid({password:'账号或密码不匹配，请核对编号及密码，首次使用请先开通。'})
   }else{
    if(name==='admin'){
     if(b.op==='setup'&&a)invalid({pin:'排班员已开通，请直接登录。'})
     if(b.op==='restore'&&!a)invalid({pin:'排班员尚未开通，请先进行本机开通。'})
     if(!recover(pin))invalid({pin:'本机授权码无效或已使用，请核对本次启动生成的 .recovery 文件。'})
    }else if(b.op==='restore'){
     if(!a||a.backup!==digest(pin))invalid({pin:'恢复码与编号不匹配，请使用本人最近一次保存的恢复码。'})
    }else{
     const invitation=one('select 1 from invitations where code=? and hash=? and until>?',name,digest(pin),t)
     const old=one('select 1 from roles r join browsers b using(token) where r.code=? and r.token=? and r.issued>? and b.owner=?',name,pin,t-86400,legacy)
     if(a||(!invitation&&!old))invalid({pin:'编号与授权码不匹配、已开通或授权已过期。已开通请登录，否则向排班员领取新码。'})
    }
    if(name!=='admin'){backup=id();dropLegacy(name)}
    const salt=id()
    run('insert into accounts values(?,?,?,?) on conflict(code) do update set salt=excluded.salt,hash=excluded.hash,backup=excluded.backup',name,salt,derive(pass,salt),backup?digest(backup):null)
    run('delete from sessions where code=?',name)
   }
   failures.delete(name)
   run('delete from sessions where until<=?',t)
   const fresh=id()
   run('insert into sessions values(?,?,?)',digest(fresh),name,t+86400)
   setCookie(fresh)
   return {code:name,backup}
  }
  if(!session||b.actor!==code)throw Object.assign(new Error('登录已失效或账号发生变化，请重新登录。'),{expired:true})
  check(!b.token,'旧入口不能直接操作，请使用本人账号登录。')
  if(['invite','revoke'].includes(b.op)){
   check(code==='admin','仅排班员可以管理授权。')
   check(typeof b.code==='string'&&one('select 1 from staff where code=?',b.code),'请选择有效员工编号。')
   if(b.op==='invite'){
    check(!account(b.code),'此编号已经开通，请本人登录或使用个人恢复码。')
    const pin=crypto.randomBytes(10).toString('hex')
    dropLegacy(b.code)
    run('insert into invitations values(?,?,?)',b.code,digest(pin),t+86400)
    return {pin}
   }
   dropLegacy(b.code)
   run('delete from sessions where code=?',b.code)
   return {revoked:true}
  }
  return {principal:code,session:key}
 }
}
