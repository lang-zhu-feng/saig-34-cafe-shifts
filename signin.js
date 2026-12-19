'use strict'
let actor='',legacy=location.hash.match(/^#([a-f0-9]{36})$/)?.[1]||sessionStorage.getItem('employee')||''
if(location.hash)history.replaceState(null,'',location.pathname)
sessionStorage.removeItem('employee')
function clearIssue(id){
 const el=$(id)
 if(!el)return
 el.removeAttribute('aria-invalid')
 if($('err-'+id))$('err-'+id).textContent=''
 if(!document.querySelector('[aria-invalid=true]'))info()
}
function fieldIssues(fields){
 const ids=Object.keys(fields).filter(id=>$(id))
 if(!ids.length)return
 for(const id of ids){
  const el=$(id)
  let msg=$('err-'+id)
  if(!msg){
   msg=document.createElement('small');msg.id='err-'+id;msg.className='error'
   el.after(msg);el.setAttribute('aria-describedby',msg.id)
  }
  msg.textContent=fields[id];el.setAttribute('aria-invalid','true')
 }
 ids.sort((a,b)=>$(a).compareDocumentPosition($(b))&Node.DOCUMENT_POSITION_FOLLOWING?-1:1)
 info('请修正 '+ids.length+' 项。'+fields[ids[0]])
 jump(ids[0])
}
document.addEventListener('input',e=>{
 if(e.target.id)clearIssue(e.target.id)
 if(e.target.id==='password'&&$('repeat')?.value===e.target.value)clearIssue('repeat')
})
function problem(error){
 if(error.expired)return blocked(error)
 if(error.fields)return fieldIssues(error.fields)
 info(error.message||'操作失败，请刷新重试。')
}
function showCode(title,description,value){
 $('access').innerHTML=`<h2 id="accessTitle">${esc(title)}</h2><p>${esc(description)}</p>
 <label>私密凭据<input id="address" readonly type="password" autocomplete="off" value="${esc(value)}"></label>
 <button id="copy">复制</button> <button class="soft" id="showAddress">显示凭据</button><p id="copied" role="status"></p>`
 $('entry').showModal()
 $('copy').onclick=async()=>{
  try{await navigator.clipboard.writeText(value);$('copied').textContent='已复制，请妥善保管。'}
  catch{$('address').type='text';$('address').select();$('copied').textContent='请按 Ctrl+C 复制。'}
 }
 $('showAddress').onclick=()=>{
  const visible=$('address').type==='text'
  $('address').type=visible?'password':'text';$('showAddress').textContent=visible?'显示凭据':'隐藏凭据'
 }
}
async function invite(code){
 const {pin}=await api('invite',{code})
 showCode(code+' 的一次性授权码','请私下交给对应员工。员工在首页选「员工开通」，输入编号与授权码并设置密码。24 小时内有效，重新发放会使旧码失效。',pin)
}
function signIn(configured,mode=legacy?'register':configured?'login':'setup',prefill=''){
 const titles={login:'登录',register:'员工开通',setup:'排班员开通',restore:'重设密码'}
 const tips={
  login:'使用员工编号或 ADMIN 登录。首次使用请先开通账号。',
  register:'请向排班员领取本人的一次性授权码。每个员工编号只能开通一次。',
  setup:'限本机负责人。请打开数据库旁的 data.sqlite.recovery 文件，复制本次启动生成的授权码。设置密码后建立首期班表。',
  restore:'员工请使用开通时单独保存的个人恢复码。排班员使用本次启动生成的 .recovery 文件。重设后其他会话将退出。'
 }
 const setup=mode==='setup',login=mode==='login'
 info()
 main.innerHTML=`<div class="accessGrid">
 <div class="cover intro"><small>云上咖啡　 /　 远程工作台</small><h1>远程值班室</h1><p>查看班次，完成上岗培训，核对每一笔工时。</p>
 <div class="introsteps"><b>01　查班与请假</b><b>02　培训与上岗</b><b>03　下岗与核账</b></div>
 <small>仅使用分配的编号。无需姓名、手机号或位置。</small></div>
 <section><div class="row modes">${['login','register',...(!configured?['setup']:[])].map(k=>`<button type="button" class="${mode===k?'':'soft'}" id="mode-${k}" aria-pressed="${mode===k}">${titles[k]}</button>`).join('')}</div>
 <h2 id="formTitle" tabindex="-1">${titles[mode]}</h2><p id="tip">${tips[mode]}</p>
 <form id="loginForm" aria-labelledby="formTitle" novalidate>
 <label>${mode==='register'?'员工编号':'账号'}<input id="account" name="account" autocomplete="username" maxlength="20" autocapitalize="characters" placeholder="${mode==='register'?'C01 – C20':'C01 – C20 或 ADMIN'}" value="${setup?'ADMIN':esc(prefill)}" ${setup?'readonly':''}></label>
 ${login?'':`<label>${mode==='restore'?'恢复码':'授权码'}<input id="pin" type="password" autocomplete="off" maxlength="60"></label>`}
 <label>${login?'密码':'设置密码'}<input id="password" type="password" autocomplete="${login?'current-password':'new-password'}" placeholder="8 至 72 个字符"></label>
 ${login?'':'<label>确认密码<input type="password" id="repeat" autocomplete="new-password"></label>'}
 <button id="enter" type="submit">${login?'登录工作台':mode==='restore'?'重设密码并登录':'开通并登录'}</button>
 </form><button type="button" class="textButton" id="switchMode">${mode==='restore'?'返回登录':'忘记密码'}</button></section></div>`
 if(legacy&&mode==='register')$('pin').value=legacy
 const change=k=>{signIn(configured,k,setup?'':$('account').value.trim());jump('formTitle')}
 for(const k of Object.keys(titles))if($('mode-'+k))$('mode-'+k).onclick=()=>change(k)
 $('switchMode').onclick=()=>change(mode==='restore'?'login':'restore')
 $('loginForm').onsubmit=async e=>{
  e.preventDefault()
  if($('enter').disabled)return
  const account=$('account').value.trim().toUpperCase(),password=$('password').value,pin=$('pin')?.value.trim().toLowerCase()||'',repeat=$('repeat')?.value
  const fields=credentials(mode,account,password,pin,repeat)
  if(Object.keys(fields).length)return fieldIssues(fields)
  const buttons=[...main.querySelectorAll('button')]
  buttons.forEach(el=>el.disabled=true)
  info('正在核对登录信息…')
  try{
   const r=await api(mode,{account,password,pin,repeat})
   legacy='';actor=r.code
   try{await load()}catch{blocked(Error('账号已验证，工作台暂未加载。请重新打开。'));return}
   jump('main');info(actor==='admin'?'已登录，可调整排班或发放员工授权码。':'已登录，请核对本人班次。')
   if(r.backup)showCode('保存个人恢复码','仅显示这一次。忘记密码时需用它恢复账号，不能用排班员的授权码代替。请保存在本人可访问的安全位置。',r.backup)
  }catch(error){problem(error)}
  finally{buttons.forEach(el=>el.disabled=false)}
 }
}
async function boot(){
 try{
  const session=await api('status')
  if(!session.code)return signIn(session.configured)
  actor=session.code
  await load()
 }catch(e){blocked(e)}
}
