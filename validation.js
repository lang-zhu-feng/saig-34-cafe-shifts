'use strict'
function credentials(mode,account,password,pin,repeat){
 const errors={}
 if(!/^(C(?:0[1-9]|1\d|20)|ADMIN)$/.test(account)||(mode==='register'&&account==='ADMIN')||(mode==='setup'&&account!=='ADMIN'))
  errors.account=mode==='register'?'员工编号应为 C01 至 C20，请核对授权编号。':'账号请填写 C01 至 C20 或 ADMIN。'
 if(mode!=='login'&&!/^(?:[a-f0-9]{20}|[a-f0-9]{36})$/.test(pin))errors.pin=mode==='restore'?'请粘贴完整恢复码，去掉多余空格。':'请粘贴完整授权码，勿填写员工编号。'
 if(!password.trim()||password.length<8||password.length>72)errors.password='密码请填写 8 至 72 个字符，不能全为空格。'
 if(mode!=='login'&&(!repeat||password!==repeat))errors.repeat='确认密码需与上方密码相同。'
 return errors
}
function scheduleErrors({start,end,rate,need}){
 const e={}
 const ok=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max
 if(!ok(start,0,480))e.from='开始分钟请填 0 至 480 的整数。'
 if(!ok(end,0,480))e.to='结束分钟请填 0 至 480 的整数。'
 else if(!e.from&&end<start)e.to='结束分钟不能早于开始，请填 '+start+' 至 480。'
 if(!ok(rate,1,100000))e.rate='时薪请填 0.01 至 1000 元，最多两位小数。'
 if(!ok(need,0,20))e.need='岗位数请填 0 至 20 的整数。'
 return e
}
if(typeof module!=='undefined')module.exports={credentials,scheduleErrors}
