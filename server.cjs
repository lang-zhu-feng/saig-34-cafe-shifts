'use strict'
const http=require('node:http'),fs=require('node:fs'),crypto=require('node:crypto')
const id=()=>crypto.randomBytes(18).toString('hex'),check=(ok,msg='请检查输入内容')=>{if(!ok)throw new Error(msg)}
const {data,db,one,all,run}=require('./storage.cjs')()
const host=process.env.BIND||'127.0.0.1',port=Number(process.env.PORT||8634)
// Only the local operator with filesystem access can reclaim the scheduling console.
const recoveryFile=data+'.recovery'
let recovery
function recover(pin){
 if(!recovery||pin!==recovery)return false
 recovery=null
 fs.unlinkSync(recoveryFile)
 return true
}
const api=require('./business.cjs')({id,db,one,all,run,check})
const authorize=require('./identity.cjs')({id,db,one,run,check,recover})
const cookie='coffee34_'+port
const local=['127.0.0.1','::1','::ffff:127.0.0.1']
const types={'/signin.js':'text/javascript','/validation.js':'text/javascript','/':'text/html','/app.js':'text/javascript','/base.js':'text/javascript','/style.css':'text/css'}
const server=http.createServer(async(req,res)=>{
 const path=req.url.split('?')[0]
 res.setHeader('Cache-Control','no-store')
 res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'self'; base-uri 'none'; form-action 'none'; object-src 'none'")
 res.setHeader('Permissions-Policy','geolocation=(), camera=(), microphone=(self)')
 res.setHeader('Referrer-Policy','no-referrer')
 res.setHeader('X-Content-Type-Options','nosniff')
 try {
  check(local.includes(req.socket.remoteAddress),'仅供本机访问。')
  check(['127.0.0.1','localhost','[::1]'].includes(new URL('http://'+req.headers.host).hostname),'请使用本机地址。')
  if(Object.hasOwn(types,path)&&req.method==='GET'){
   res.setHeader('Content-Type',types[path]+';charset=utf-8')
   return res.end(fs.readFileSync(path==='/'?'index.html':path.slice(1)))
  }
  check(req.method==='POST'&&path==='/api'&&req.headers['content-type']==='application/json','仅限本站请求')
  if(req.headers.origin)check(new URL(req.headers.origin).host===req.headers.host,'请从本站发起')
  let size=0,chunks=[]
  for await (const c of req){size+=c.length;check(size<=620000,'内容过长');chunks.push(c)}
  let body=JSON.parse(Buffer.concat(chunks).toString('utf8'))
  check(body&&typeof body==='object'&&typeof body.op==='string','请刷新后重试。')
  const cookies=Object.fromEntries((req.headers.cookie||'').split(/; */).map(c=>c.split('=')))
  const sid=cookies[cookie]||''
  const setSession=value=>res.setHeader('Set-Cookie',cookie+'='+value+'; HttpOnly; Path=/; SameSite=Strict; Max-Age='+(value?86400:0))
  const auth=()=>authorize(body,sid,cookies.saig34||'',setSession)
  if(body.op==='voice'){
   const {principal}=auth()
   check(principal&&principal!=='admin','请先登录员工账号。')
   const result=await require('./asr.cjs')(body,check)
   res.setHeader('Content-Type','application/json;charset=utf-8')
   return res.end(JSON.stringify(result))
  }
  check(size<=65536,'内容过长')
  db.exec('begin immediate')
  try {
   const access=auth()
   const result=access.principal?api(body,access.session,access.principal):access
   db.exec('commit')
   res.setHeader('Content-Type','application/json;charset=utf-8')
   res.end(JSON.stringify(result))
  }catch(e){db.exec('rollback');throw e}
 }catch(e){res.writeHead(e.expired?401:400,{'Content-Type':'application/json;charset=utf-8'});res.end(JSON.stringify({error:e.constructor===Error && !e.code ? e.message:'请求失败，请检查输入后重试。',fields:e.fields}))}
})
server.listen(port,host,()=>{
 recovery=crypto.randomBytes(10).toString('hex')
 fs.writeFileSync(recoveryFile,recovery,{mode:0o600})
 console.log('READY http://127.0.0.1:'+port+'/')
 if(process.argv.includes('--open')&&process.platform==='win32'&&!process.env.SAIG_HEADLESS)
  require('node:child_process').execFile('rundll32.exe',['url.dll,FileProtocolHandler','http://127.0.0.1:'+port+'/'],{windowsHide:true})
})
